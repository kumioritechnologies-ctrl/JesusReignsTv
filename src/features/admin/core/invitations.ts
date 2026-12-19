/**
 * Staff invitations (Staff roles screen). Sending goes through the `admin-invite-staff` edge function, which
 * checks server-side that the caller is a super administrator; the list is read straight from
 * `staff_invitations`, which row-level security shows to super administrators only.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { supabase } from '@/lib/supabase';
import type { Database } from '@/integrations/supabase/types';
import type { AppRole } from '@/lib/auth';
import { ROLE_ORDER } from './roleCapabilities';

export type StaffInvitation = Pick<
  Database['public']['Tables']['staff_invitations']['Row'],
  'id' | 'email' | 'role' | 'created_at' | 'last_sent_at' | 'send_count' | 'accepted_at' | 'user_id'
>;

/** "none" = invite the person without a staff role (they become an ordinary member). */
export const NO_ROLE = 'none';

const optionalName = (label: string) => z.string().trim().max(100, `The ${label} must be 100 characters or fewer.`);

export const inviteSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Enter the email address to invite.')
    .max(254, 'That email address is too long.')
    .pipe(z.email('Enter a valid email address, like name@example.com.'))
    .transform((v) => v.toLowerCase()),
  first_name: optionalName('first name'),
  last_name: optionalName('last name'),
  role: z.enum([NO_ROLE, ...ROLE_ORDER] as [string, ...string[]], { message: 'Choose a role, or no role.' }),
});
export type InviteValues = z.input<typeof inviteSchema>;
export type InviteOutput = z.output<typeof inviteSchema>;

export interface InviteRequest {
  email: string;
  role: AppRole | null;
  first_name?: string;
  last_name?: string;
}

/** The body the edge function expects: no empty names, and "none" becomes no role. */
export function toInviteRequest(v: InviteOutput): InviteRequest {
  const body: InviteRequest = { email: v.email, role: v.role === NO_ROLE ? null : (v.role as AppRole) };
  if (v.first_name) body.first_name = v.first_name;
  if (v.last_name) body.last_name = v.last_name;
  return body;
}

/**
 * A role given with an invitation lapses when the invitation is not accepted within this many days of the last
 * time it was sent. The database enforces it (tg_staff_invitation_accepted, migration 20261220120002: keep the
 * two in step); here it only decides what the list says.
 */
export const INVITATION_VALID_DAYS = 7;

export type InvitationState = 'accepted' | 'pending' | 'lapsed' | 'account_removed';

/**
 * Accepted wins; an invitation whose account was deleted before it was accepted can only be sent again. A pending
 * invitation last sent more than INVITATION_VALID_DAYS ago has lapsed: sending it again renews it.
 */
export function invitationState(i: Pick<StaffInvitation, 'accepted_at' | 'user_id' | 'last_sent_at'>, now: Date = new Date()): InvitationState {
  if (i.accepted_at) return 'accepted';
  if (!i.user_id) return 'account_removed';
  const sent = new Date(i.last_sent_at).getTime();
  return now.getTime() - sent > INVITATION_VALID_DAYS * 86_400_000 ? 'lapsed' : 'pending';
}

/** An error from the invite function, with the function's own code (e.g. "already_member"). */
export class InviteError extends Error {
  constructor(
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

export interface InviteResult {
  invited: true;
  resent: boolean;
  email: string;
  role: AppRole | null;
}

export function useStaffInvitations() {
  return useQuery({
    queryKey: ['admin', 'staff-invitations'],
    queryFn: async (): Promise<StaffInvitation[]> => {
      const { data, error } = await supabase
        .from('staff_invitations')
        .select('id, email, role, created_at, last_sent_at, send_count, accepted_at, user_id')
        .order('last_sent_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      return data;
    },
  });
}

export function useInviteStaff() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: InviteRequest): Promise<InviteResult> => {
      const { data, error } = await supabase.functions.invoke('admin-invite-staff', { body: input });
      if (error) {
        // FunctionsHttpError carries the Response; surface the function's own message and code.
        const ctx = (error as { context?: Response }).context;
        if (ctx && typeof ctx.json === 'function') {
          const body = (await ctx.json().catch(() => null)) as { error?: string; code?: string } | null;
          if (body?.error) throw new InviteError(body.error, body.code);
        }
        throw error;
      }
      return data as InviteResult;
    },
    // Also after a failure: the function may have sent the email before the failing step.
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'staff-invitations'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'staff'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'activity'] });
    },
  });
}
