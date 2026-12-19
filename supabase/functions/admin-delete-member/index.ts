// admin-delete-member — processes a member's own account-deletion request.
//
// Called by the admin panel (Members screen) with the caller's JWT. Only staff who may manage
// members (super_admin, ministry_admin — the can_manage_members() roles in docs/SCHEMA.md) can
// use it, and only for an account whose owner has asked for deletion (profiles.deletion_requested_at).
//
// Deleting the auth user cascades to the profile, favourites and roles; records that must be kept
// (donations, subscriptions, refunds, registrations, prayer requests, testimonies, contact
// messages) keep their row with user_id set to null, as defined by the foreign keys.
//
// Accounts that hold any staff role are refused: a super administrator must remove the roles first
// on the Staff roles screen. This also stops the "last super_admin" lock-out guard from being
// bypassed by deleting the account itself (the guard deliberately allows the cascade).
import { handle, HttpError, json, readJson } from '../_shared/http.ts';
import { adminClient, requireRole } from '../_shared/auth.ts';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(
  handle(async (req) => {
    if (req.method !== 'POST') throw new HttpError(405, 'Use POST.');
    const caller = await requireRole(req, ['super_admin', 'ministry_admin']);

    const body = await readJson<{ user_id?: unknown; confirm_email?: unknown }>(req, 2048);
    const userId = typeof body.user_id === 'string' ? body.user_id.trim() : '';
    const confirmEmail = typeof body.confirm_email === 'string' ? body.confirm_email.trim().toLowerCase() : '';
    if (!UUID_RE.test(userId)) throw new HttpError(400, 'A valid member id is required.', 'invalid_input');
    if (!confirmEmail || confirmEmail.length > 320) {
      throw new HttpError(400, "Type the member's email address to confirm.", 'invalid_input');
    }
    if (userId === caller.id) {
      throw new HttpError(400, 'You cannot delete your own account from the admin panel.', 'self_delete');
    }

    const db = adminClient();
    const { data: profile, error: profileError } = await db
      .from('profiles')
      .select('id, email, deletion_requested_at')
      .eq('id', userId)
      .maybeSingle();
    if (profileError) throw profileError;
    if (!profile) throw new HttpError(404, 'This member no longer exists. Their account may already have been deleted.', 'not_found');
    if (!profile.deletion_requested_at) {
      throw new HttpError(409, 'This member has not asked for their account to be deleted.', 'no_request');
    }
    if ((profile.email ?? '').toLowerCase() !== confirmEmail) {
      throw new HttpError(400, 'The email address you typed does not match this member.', 'confirm_mismatch');
    }

    const { data: roles, error: rolesError } = await db.from('user_roles').select('role').eq('user_id', userId);
    if (rolesError) throw rolesError;
    if ((roles ?? []).length > 0) {
      throw new HttpError(
        409,
        'This account holds staff roles. A super administrator must remove them on the Staff roles screen before it can be deleted.',
        'has_roles',
      );
    }

    const { error: deleteError } = await db.auth.admin.deleteUser(userId);
    if (deleteError) {
      // A user that vanished between the checks and the delete is already gone: report that plainly.
      if ((deleteError as { status?: number }).status === 404) {
        throw new HttpError(404, 'This member no longer exists. Their account may already have been deleted.', 'not_found');
      }
      throw deleteError;
    }

    // The profiles audit trigger records the delete (domain "members"); log the actor here as well.
    console.log(`[admin-delete-member] account ${userId} deleted at the request of its owner, processed by ${caller.id}`);
    return json(req, { deleted: true });
  }),
);
