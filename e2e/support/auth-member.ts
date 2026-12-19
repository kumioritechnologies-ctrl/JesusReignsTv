/**
 * Helpers for the membership / auth specs (e2e/auth-member*.spec.ts).
 *
 * - joinViaUi: fill the real /join form.
 * - authLink: wait for a GoTrue email (confirm, recovery, email change) and return its app link.
 * - seed helpers for announcements, member resources and partner rows, each returning ids for cleanup.
 * - restAs: call PostgREST as a signed-in user (RLS applies), to assert the database's answer
 *   independently of what the UI chooses to render.
 */
import { expect, type Page } from '@playwright/test';
import { ANON_KEY, APP_URL, SUPABASE_URL } from './env';
import { deleteWhere, query, queryOne, uniqueId } from './db';
import { findLink, waitForEmail, type Email } from './mail';

export const PASSWORD = 'Passw0rd!e2e';

export interface JoinFields {
  firstName: string;
  lastName: string;
  email: string;
  password?: string;
  country?: string;
  phone?: string;
  ministry?: boolean;
  events?: boolean;
  partner?: boolean;
  consent?: boolean;
}

/** Fill and submit the /join form. Does not wait for the result. */
export async function fillJoinForm(page: Page, f: JoinFields): Promise<void> {
  await page.goto('/join');
  await expect(page.getByRole('heading', { level: 1, name: 'Join the ministry' })).toBeVisible();
  await page.getByLabel('First name').fill(f.firstName);
  await page.getByLabel('Last name').fill(f.lastName);
  await page.getByLabel('Email address').fill(f.email);
  await page.getByLabel('Password', { exact: true }).fill(f.password ?? PASSWORD);
  await page.getByLabel('Country').selectOption(f.country ?? 'South Africa');
  if (f.phone !== undefined) await page.getByLabel(/^Phone number/).fill(f.phone);
  if (f.ministry) await page.getByLabel('Ministry news and new messages').check();
  if (f.events) await page.getByLabel('Upcoming events').check();
  if (f.partner) await page.getByLabel('Partnership news').check();
  if (f.consent ?? true) await page.getByLabel(/I have read and agree to the/).check();
  await page.getByRole('button', { name: 'Create my free account' }).click();
}

/** Join and wait for the "Check your email" screen. */
export async function joinViaUi(page: Page, f: JoinFields): Promise<void> {
  await fillJoinForm(page, f);
  await expect(page.getByRole('heading', { level: 1, name: 'Check your email' })).toBeVisible({ timeout: 15_000 });
}

/** A link in a GoTrue auth email that points at the app, matching `fragment`. */
export function appLink(m: Email, fragment: RegExp): string {
  const link = findLink(m, fragment);
  expect(link.startsWith(`${APP_URL}/`), `auth link ${link} must point at the app (${APP_URL})`).toBe(true);
  return link;
}

/**
 * Wait for an auth email for `to` whose app link matches `fragment` and that is not one of
 * `exclude` (message ids already seen), and return the message and the link.
 */
export async function authLink(
  to: string,
  fragment: RegExp,
  exclude: string[] = [],
  timeoutMs = 20_000,
): Promise<{ email: Email; link: string }> {
  const email = await waitForEmail(
    to,
    (m) => !exclude.includes(m.ID) && (() => {
      try {
        findLink(m, fragment);
        return true;
      } catch {
        return false;
      }
    })(),
    timeoutMs,
  );
  return { email, link: appLink(email, fragment) };
}

export const SIGNUP_LINK = /\/auth\/confirm\?.*type=signup.*token_hash=/;
export const RECOVERY_LINK = /\/reset-password\?.*type=recovery.*token_hash=/;
export const EMAIL_CHANGE_LINK = /\/auth\/confirm\?.*type=email_change.*token_hash=/;

// ─── Database state ──────────────────────────────────────────────────────────────────────
export interface ProfileRow {
  id: string;
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  country: string | null;
  phone: string | null;
  pref_ministry_updates: boolean;
  pref_event_updates: boolean;
  pref_partner_updates: boolean;
  privacy_consent_at: Date | null;
  privacy_policy_version: string | null;
  deletion_requested_at: Date | null;
  deletion_reason: string | null;
  welcomed_at: Date | null;
  [k: string]: unknown;
}

export async function profileOf(userId: string): Promise<ProfileRow | undefined> {
  return queryOne<ProfileRow>('select * from public.profiles where id = $1', [userId]);
}

export async function authUser(email: string) {
  return queryOne<{ id: string; email: string; email_confirmed_at: Date | null; new_email: string | null }>(
    'select id, email, email_confirmed_at, email_change as new_email from auth.users where lower(email) = lower($1)',
    [email],
  );
}

/** Password grant from Node: true if GoTrue accepts these credentials. */
export async function canSignIn(email: string, password: string): Promise<boolean> {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  await res.body?.cancel();
  return res.ok;
}

/** GET /rest/v1/<path> as the holder of `token` (RLS applies). */
export async function restAs<T = unknown>(token: string, path: string): Promise<T> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: { apikey: ANON_KEY, Authorization: `Bearer ${token}` } });
  const body = (await res.json()) as T;
  if (!res.ok) throw new Error(`restAs ${path}: ${res.status} ${JSON.stringify(body)}`);
  return body;
}

// ─── Seed content ────────────────────────────────────────────────────────────────────────
export type Audience = 'public' | 'members' | 'partners';

export interface AnnouncementSeed {
  title: string;
  audience: Audience;
  published?: boolean;
  /** SQL interval relative to now() for published_at, e.g. "-1 minute"; default "-1 minute". */
  publishedOffset?: string;
  /** SQL interval relative to now() for expires_at; omit for none. */
  expiresOffset?: string;
  pinned?: boolean;
  body?: string;
}

export async function insertAnnouncement(a: AnnouncementSeed): Promise<string> {
  const row = await queryOne<{ id: string }>(
    `insert into public.announcements (title, body, audience, is_published, published_at, expires_at, is_pinned)
     values ($1, $2, $3::public.content_audience, $4, now() + $5::interval,
             case when $6::text is null then null else now() + $6::interval end, $7)
     returning id`,
    [a.title, a.body ?? `Body of ${a.title}`, a.audience, a.published ?? true, a.publishedOffset ?? '-1 minute', a.expiresOffset ?? null, a.pinned ?? true],
  );
  return row!.id;
}

export interface ResourceSeed {
  title: string;
  audience: Audience;
  published?: boolean;
  url?: string;
}

export async function insertResource(r: ResourceSeed): Promise<string> {
  const row = await queryOne<{ id: string }>(
    `insert into public.member_resources (title, description, resource_type, url, audience, is_published, sort_order)
     values ($1, $2, 'link', $3, $4::public.content_audience, $5, -1000) returning id`,
    [r.title, `Description of ${r.title}`, r.url ?? `https://example.org/e2e/${uniqueId()}`, r.audience, r.published ?? true],
  );
  return row!.id;
}

/** Make `userId` an active (or other status) partner. Returns the partners row id. */
export async function insertPartner(userId: string, email: string, status = 'active'): Promise<string> {
  const row = await queryOne<{ id: string }>(
    `insert into public.partners (user_id, full_name, email, status) values ($1, 'E2E Partner', $2, $3::public.partner_status) returning id`,
    [userId, email, status],
  );
  return row!.id;
}

export async function deletePartners(ids: string[]): Promise<void> {
  await deleteWhere('partners', 'id', ids);
}

/** Rows a member owns that do not cascade when the auth user is deleted (user_id set null). */
export async function deleteMemberActivity(userId: string, ...emails: string[]): Promise<void> {
  const lower = emails.map((e) => e.toLowerCase());
  await query('delete from public.prayer_requests where user_id = $1 or lower(email) = any($2)', [userId, lower]);
  await query('delete from public.testimonies where user_id = $1 or lower(email) = any($2)', [userId, lower]);
  await query('delete from public.event_registrations where user_id = $1 or lower(email) = any($2)', [userId, lower]);
  await query('delete from public.partners where user_id = $1 or lower(email) = any($2)', [userId, lower]);
}
