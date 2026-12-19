// Pure input checks for admin-invite-staff, kept apart from index.ts so they can be unit-tested.
import { HttpError } from '../_shared/http.ts';
import type { AppRole } from '../_shared/auth.ts';

export const STAFF_ROLES: readonly AppRole[] = [
  'super_admin',
  'ministry_admin',
  'media_manager',
  'events_manager',
  'prayer_team',
  'finance_manager',
];

/** Same rule as public.is_valid_email in the database. */
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export interface InviteInput {
  email: string;
  role: AppRole | null;
  firstName: string | null;
  lastName: string | null;
}

function optionalName(value: unknown, label: string): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') throw new HttpError(400, `The ${label} must be text.`, 'invalid_input');
  const text = value.trim();
  if (!text) return null;
  if (text.length > 100) throw new HttpError(400, `The ${label} must be 100 characters or fewer.`, 'invalid_input');
  return text;
}

/** Validates the request body. Throws HttpError(400) with a message the admin screen can show. */
export function parseInviteInput(body: Record<string, unknown>): InviteInput {
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (email.length < 3 || email.length > 254 || !EMAIL_RE.test(email)) {
    throw new HttpError(400, 'Enter a valid email address.', 'invalid_email');
  }
  let role: AppRole | null = null;
  if (body.role !== undefined && body.role !== null && body.role !== '') {
    // Array.includes on a fixed list: a role name can never reach the database unless it is one of ours.
    if (typeof body.role !== 'string' || !STAFF_ROLES.includes(body.role as AppRole)) {
      throw new HttpError(400, 'Choose a role from the list, or no role.', 'invalid_role');
    }
    role = body.role as AppRole;
  }
  return {
    email,
    role,
    firstName: optionalName(body.first_name, 'first name'),
    lastName: optionalName(body.last_name, 'last name'),
  };
}

/** The page the invitation email leads to when the Auth service builds the link itself (no custom template). */
export function inviteRedirectUrl(siteUrl: string): string {
  const url = new URL(siteUrl);
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    throw new Error('SITE_URL must be an https:// origin (http:// is allowed only for localhost)');
  }
  return `${url.origin}/invitation?flow=invite`;
}

/** What the Auth service said, turned into something a super administrator can act on. */
export function inviteFailure(error: { status?: number; code?: string; message?: string }): HttpError | null {
  const code = error.code ?? '';
  const message = (error.message ?? '').toLowerCase();
  if (code === 'email_exists' || code === 'user_already_exists' || message.includes('already been registered')) {
    return new HttpError(
      409,
      'This address already has a confirmed account. Use "Grant a role" to give them access.',
      'already_member',
    );
  }
  if (error.status === 429 || code.startsWith('over_') || message.includes('rate limit') || message.includes('security purposes')) {
    return new HttpError(429, 'An invitation was sent to this address a moment ago. Wait a minute, then try again.', 'rate_limited');
  }
  if (code === 'email_address_invalid' || code === 'validation_failed' || code === 'email_address_not_authorized') {
    return new HttpError(400, 'The email service did not accept this address. Check it and try again.', 'invalid_email');
  }
  return null;
}

/**
 * True when the Auth service says new sign-ups are confirmed without an email ("Confirm email" switched off).
 * `settings` is the body of GET /auth/v1/settings. With that setting off, anyone could "sign up" with an invited
 * address and be signed in as the invited account, role included, so the function refuses to invite at all.
 */
export function signupsAreAutoConfirmed(settings: unknown): boolean {
  if (!settings || typeof settings !== 'object') return false;
  return (settings as { mailer_autoconfirm?: unknown }).mailer_autoconfirm === true;
}
