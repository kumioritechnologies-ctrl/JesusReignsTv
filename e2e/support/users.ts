/// <reference lib="dom" />
/**
 * Test users: create through the GoTrue admin API (service role), grant roles
 * with a direct insert into public.user_roles, sign in through the real UI or
 * by seeding the supabase-js session into localStorage.
 */
import { expect, type BrowserContext, type Page } from '@playwright/test';
import { ANON_KEY, AUTH_STORAGE_KEY, SERVICE_ROLE_KEY, SUPABASE_URL } from './env';
import { deleteOutboxFor, pool, uniqueEmail } from './db';

/** Values of public.app_role. */
export type AppRole =
  | 'super_admin'
  | 'ministry_admin'
  | 'media_manager'
  | 'events_manager'
  | 'prayer_team'
  | 'finance_manager';

export interface CreateUserOptions {
  /** Defaults to uniqueEmail(area). */
  email?: string;
  /** Used for uniqueEmail() when email is not given. Default 'user'. */
  area?: string;
  /** Default 'Passw0rd!e2e'. */
  password?: string;
  /** One role or several. Omit for a plain member. */
  role?: AppRole | AppRole[];
  /** true (default): email already confirmed, can sign in at once. false: unconfirmed (sign-in is refused). */
  confirmed?: boolean;
  /** Profile fields, passed as user_metadata exactly like the /join form does (handle_new_user copies them). */
  firstName?: string;
  lastName?: string;
  country?: string;
  phone?: string;
  prefMinistryUpdates?: boolean;
  prefEventUpdates?: boolean;
  prefPartnerUpdates?: boolean;
  /** Default true: sets profiles.privacy_consent_at. */
  privacyConsent?: boolean;
  /** Extra raw user_metadata keys. */
  metadata?: Record<string, unknown>;
}

export interface TestUser {
  id: string;
  email: string;
  password: string;
  roles: AppRole[];
}

const adminHeaders = {
  apikey: SERVICE_ROLE_KEY,
  Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
  'Content-Type': 'application/json',
};

/**
 * Create a user (and its profile, via the on_auth_user_created trigger) and grant roles.
 * A confirmed user also gets a `member_welcome` row in email_outbox (the trigger enqueues it);
 * deleteUser() removes it again.
 */
export async function createUser(opts: CreateUserOptions = {}): Promise<TestUser> {
  const email = (opts.email ?? uniqueEmail(opts.area ?? 'user')).toLowerCase();
  const password = opts.password ?? 'Passw0rd!e2e';
  const roles = opts.role === undefined ? [] : Array.isArray(opts.role) ? opts.role : [opts.role];
  const user_metadata: Record<string, unknown> = {
    ...(opts.firstName !== undefined && { first_name: opts.firstName }),
    ...(opts.lastName !== undefined && { last_name: opts.lastName }),
    ...(opts.country !== undefined && { country: opts.country }),
    ...(opts.phone !== undefined && { phone: opts.phone }),
    pref_ministry_updates: opts.prefMinistryUpdates ?? false,
    pref_event_updates: opts.prefEventUpdates ?? false,
    pref_partner_updates: opts.prefPartnerUpdates ?? false,
    privacy_consent: opts.privacyConsent ?? true,
    ...opts.metadata,
  };
  const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ email, password, email_confirm: opts.confirmed ?? true, user_metadata }),
  });
  const body = (await res.json()) as { id?: string; msg?: string; message?: string };
  if (!res.ok || !body.id) throw new Error(`createUser(${email}): GoTrue ${res.status} ${JSON.stringify(body)}`);
  for (const role of roles) {
    await pool.query('insert into public.user_roles (user_id, role) values ($1, $2::public.app_role) on conflict do nothing', [
      body.id,
      role,
    ]);
  }
  return { id: body.id, email, password, roles };
}

/**
 * Delete a user created by createUser(): its roles, its email_outbox rows and the auth user
 * (profiles and other user-owned rows cascade; donations etc. keep the row with user_id null).
 * Safe to call twice. Pass `keepOutbox: true` to keep outbox rows (e.g. to inspect after).
 */
export async function deleteUser(user: Pick<TestUser, 'id' | 'email'>, opts: { keepOutbox?: boolean } = {}): Promise<void> {
  await pool.query('delete from public.user_roles where user_id = $1', [user.id]);
  if (!opts.keepOutbox) await deleteOutboxFor(user.email);
  const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${user.id}`, { method: 'DELETE', headers: adminHeaders });
  if (!res.ok && res.status !== 404) throw new Error(`deleteUser(${user.email}): GoTrue ${res.status} ${await res.text()}`);
}

/** Look up an auth user id by email (case-insensitive), or undefined. */
export async function findUserId(email: string): Promise<string | undefined> {
  const r = await pool.query<{ id: string }>('select id from auth.users where lower(email) = lower($1)', [email]);
  return r.rows[0]?.id;
}

/**
 * Sign in through the real /login form and wait until the app has navigated away from /login.
 * `next` is passed as ?next= (default: the app's own default, /member).
 */
export async function loginViaUi(page: Page, email: string, password: string, next?: string): Promise<void> {
  await page.goto(next ? `/login?next=${encodeURIComponent(next)}` : '/login');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).not.toHaveURL(/\/login(\?|$)/, { timeout: 15_000 });
}

/** Password grant against GoTrue; returns the session JSON exactly as supabase-js stores it. */
export async function getSession(email: string, password: string): Promise<Record<string, unknown> & { access_token: string }> {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const body = (await res.json()) as Record<string, unknown> & { access_token: string };
  if (!res.ok || !body.access_token) throw new Error(`getSession(${email}): GoTrue ${res.status} ${JSON.stringify(body)}`);
  if (typeof body.expires_at !== 'number' && typeof body.expires_in === 'number') {
    body.expires_at = Math.floor(Date.now() / 1000) + body.expires_in;
  }
  return body;
}

/**
 * Fast sign-in: fetch a session over HTTP and seed it into localStorage before any page
 * script runs (context.addInitScript), so the next page.goto() starts signed in.
 * Applies to every page (tab) of the context opened afterwards, once per tab: a later sign-out
 * in that tab sticks. Call it before the first page.goto().
 */
export async function loginViaStorage(target: Page | BrowserContext, email: string, password: string): Promise<void> {
  const session = await getSession(email, password);
  const context = 'context' in target ? target.context() : target;
  await context.addInitScript(
    ([key, value]) => {
      // Seed once per tab, so a sign-out (or a refreshed session) is not overwritten on the next navigation.
      try {
        if (window.sessionStorage.getItem('e2e-session-seeded') === key) return;
        window.sessionStorage.setItem('e2e-session-seeded', key);
        window.localStorage.setItem(key, value);
      } catch {
        /* about:blank and other opaque origins have no storage */
      }
    },
    [AUTH_STORAGE_KEY, JSON.stringify(session)] as const,
  );
}

/** An access token for calling REST / edge functions as this user from Node. */
export async function accessToken(email: string, password: string): Promise<string> {
  return (await getSession(email, password)).access_token;
}
