// admin-invite-staff — a super administrator invites a person by email and, optionally, grants
// one staff role at the same time.
//
// Called by the admin panel (Staff roles screen) with the caller's JWT. The caller must hold the
// super_admin role: checked here against public.user_roles on every call, and again inside
// public.record_staff_invitation. The interface hiding the screen from other roles is not the check.
//
// What it does:
//   1. Asks the Auth service (admin API, service role key) to create the account and email the
//      invitation. The invited person opens the link and chooses their own password on
//      /invitation: nobody else ever knows it, and no password is set or sent from here.
//   2. Calls record_staff_invitation, which stores the invitation, grants the role (if one was
//      chosen) and writes the audit_log row naming the super administrator who did it.
//
// Refused on purpose:
//   * an address that already has a confirmed account (grant the role on the same screen instead);
//   * an address with an account its owner created but never confirmed. Someone else may have
//     registered it with a password they know; confirming it through an invitation would hand them
//     a staff account. The person confirms their own sign-up first, then gets the role.
// An address that was invited before and has not accepted yet is sent a fresh invitation.
//
// A role given with an invitation lapses if the address is not confirmed within 7 days of the last send
// (tg_staff_invitation_accepted, migration 20261220120002); sending again renews it.
import { handle, HttpError, json, readJson, requireEnv } from '../_shared/http.ts';
import { adminClient, requireRole } from '../_shared/auth.ts';
import { inviteFailure, inviteRedirectUrl, parseInviteInput, signupsAreAutoConfirmed } from './input.ts';

/**
 * Whether the Auth service confirms new sign-ups without an email. If the public settings cannot be read the
 * answer is "no" and the invitation goes ahead (the same service sends it a moment later); it is logged.
 */
async function autoConfirmIsOn(): Promise<boolean> {
  try {
    const anonKey = requireEnv('SUPABASE_ANON_KEY');
    const res = await fetch(`${requireEnv('SUPABASE_URL').replace(/\/+$/, '')}/auth/v1/settings`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return signupsAreAutoConfirmed(await res.json());
  } catch (err) {
    console.warn('[admin-invite-staff] Auth settings not read; continuing', err);
    return false;
  }
}

Deno.serve(
  handle(async (req) => {
    if (req.method !== 'POST') throw new HttpError(405, 'Use POST.');
    const caller = await requireRole(req, ['super_admin']);
    const input = parseInviteInput(await readJson(req, 2048));
    const db = adminClient();

    // An invited account exists, unconfirmed, until its owner opens the link. That is only safe while the
    // project confirms email addresses: with "Confirm email" off, a sign-up with the invited address would be
    // signed straight in to that account and its role. Ask the Auth service, and refuse if so.
    if (await autoConfirmIsOn()) {
      console.error('[admin-invite-staff] refused: the Auth service confirms sign-ups without an email');
      throw new HttpError(
        409,
        'Invitations are switched off because this website does not confirm email addresses on sign-up. Turn "Confirm email" on in the Auth settings, then try again.',
        'confirm_email_off',
      );
    }

    // profiles.email mirrors auth.users.email (kept in step by triggers), so this finds any existing account.
    const { data: profile, error: profileError } = await db.from('profiles').select('id').eq('email', input.email).maybeSingle();
    if (profileError) throw profileError;

    let resent = false;
    if (profile) {
      const { data: existing, error: existingError } = await db.auth.admin.getUserById(profile.id);
      if (existingError) throw existingError;
      const user = existing.user;
      if (user?.email_confirmed_at) {
        throw new HttpError(409, 'This address already has a confirmed account. Use "Grant a role" to give them access.', 'already_member');
      }
      if (user && !user.invited_at) {
        throw new HttpError(
          409,
          'This address has an account that its owner has not confirmed yet. Ask them to open the confirmation email (or sign in to get a new one), then use "Grant a role".',
          'unconfirmed_account',
        );
      }
      resent = !!user;
    }

    const metadata: Record<string, string> = {};
    if (input.firstName) metadata.first_name = input.firstName;
    if (input.lastName) metadata.last_name = input.lastName;

    const { data: invited, error: inviteError } = await db.auth.admin.inviteUserByEmail(input.email, {
      redirectTo: inviteRedirectUrl(requireEnv('SITE_URL')),
      data: metadata,
    });
    if (inviteError || !invited?.user) {
      const known = inviteError ? inviteFailure(inviteError as { status?: number; code?: string; message?: string }) : null;
      if (known) throw known;
      throw inviteError ?? new Error('invite returned no user');
    }

    const { data: invitation, error: recordError } = await db.rpc('record_staff_invitation', {
      p_actor: caller.id,
      p_email: input.email,
      p_user_id: invited.user.id,
      p_role: input.role,
    });
    if (recordError) {
      // The email has gone out but nothing was recorded and no role was granted. Sending the invitation
      // again from the admin screen repeats this step safely.
      console.error(`[admin-invite-staff] invitation to user ${invited.user.id} sent but not recorded`, recordError);
      throw new HttpError(
        500,
        'The invitation email was sent, but it could not be recorded and no role was granted. Send the invitation again to finish.',
        'not_recorded',
      );
    }

    console.log(`[admin-invite-staff] ${resent ? 're-invited' : 'invited'} user ${invited.user.id}${input.role ? ` as ${input.role}` : ''}, by ${caller.id}`);
    return json(req, {
      invited: true,
      resent,
      email: input.email,
      role: input.role,
      invitation_id: (invitation as { id?: string } | null)?.id ?? null,
    });
  }),
);
