/**
 * Helpers for the admin specs (e2e/admin-*.spec.ts): the admin route/role matrix as documented,
 * PostgREST calls as a given user, generic row seeding with cleanup, CSV downloads.
 * Node side only (uses the superuser DB pool; never pass anything from here into page.evaluate).
 */
import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { ANON_KEY, SUPABASE_URL } from './env';
import { query, queryOne, type Cleanup } from './db';
import { createUser, deleteUser, loginViaStorage, type AppRole, type TestUser } from './users';

export const ALL_ROLES: AppRole[] = ['super_admin', 'ministry_admin', 'media_manager', 'events_manager', 'prayer_team', 'finance_manager'];

/** A persona is one staff role, or 'member' (signed in, no role). */
export type Persona = AppRole | 'member';
export const PERSONAS: Persona[] = [...ALL_ROLES, 'member'];

export type Area =
  | 'overview'
  | 'content'
  | 'media'
  | 'events'
  | 'members'
  | 'prayer'
  | 'testimonies'
  | 'newsletter'
  | 'contact'
  | 'announcements'
  | 'partnership'
  | 'finance'
  | 'givingSettings'
  | 'roles';

/**
 * The capability matrix written out independently from the app (docs/SCHEMA.md §2 plus the
 * ministry_admin partnership/giving-settings change). The access spec also asserts it equals
 * ADMIN_AREAS in src/lib/auth/roles.ts, so the UI table cannot drift from it unnoticed.
 */
export const EXPECTED_AREAS: Record<Area, AppRole[]> = {
  overview: [...ALL_ROLES],
  content: ['super_admin', 'ministry_admin'],
  media: ['super_admin', 'ministry_admin', 'media_manager'],
  events: ['super_admin', 'ministry_admin', 'events_manager'],
  members: ['super_admin', 'ministry_admin'],
  prayer: ['super_admin', 'ministry_admin', 'prayer_team'],
  testimonies: ['super_admin', 'ministry_admin', 'prayer_team'],
  newsletter: ['super_admin', 'ministry_admin'],
  contact: ['super_admin', 'ministry_admin'],
  announcements: ['super_admin', 'ministry_admin'],
  partnership: ['super_admin', 'ministry_admin', 'finance_manager'],
  finance: ['super_admin', 'finance_manager'],
  givingSettings: ['super_admin', 'ministry_admin', 'finance_manager'],
  roles: ['super_admin'],
};

export interface AdminPage {
  path: string;
  /** The page's h1. */
  title: string;
  /** Sidebar link text. */
  nav: string;
  area: Area;
}

/** Every /admin route in src/app/routes.tsx, in sidebar order. */
export const ADMIN_PAGES: AdminPage[] = [
  { path: '/admin', title: 'Dashboard', nav: 'Dashboard', area: 'overview' },
  { path: '/admin/content', title: 'Website content', nav: 'Website content', area: 'content' },
  { path: '/admin/media', title: 'Media library', nav: 'Media library', area: 'media' },
  { path: '/admin/events', title: 'Events', nav: 'Events', area: 'events' },
  { path: '/admin/announcements', title: 'Announcements', nav: 'Announcements', area: 'announcements' },
  { path: '/admin/resources', title: 'Member resources', nav: 'Member resources', area: 'announcements' },
  { path: '/admin/members', title: 'Members', nav: 'Members', area: 'members' },
  { path: '/admin/prayer', title: 'Prayer requests', nav: 'Prayer requests', area: 'prayer' },
  { path: '/admin/testimonies', title: 'Testimonies', nav: 'Testimonies', area: 'testimonies' },
  { path: '/admin/newsletter', title: 'Newsletter subscribers', nav: 'Newsletter subscribers', area: 'newsletter' },
  { path: '/admin/updates', title: 'Ministry updates', nav: 'Ministry updates', area: 'newsletter' },
  { path: '/admin/contact', title: 'Contact messages', nav: 'Contact messages', area: 'contact' },
  { path: '/admin/partners', title: 'Partners', nav: 'Partners', area: 'partnership' },
  { path: '/admin/donations', title: 'Donations', nav: 'Donations', area: 'finance' },
  { path: '/admin/recurring', title: 'Recurring giving', nav: 'Recurring giving', area: 'finance' },
  { path: '/admin/refunds', title: 'Refunds', nav: 'Refunds', area: 'finance' },
  { path: '/admin/payment-events', title: 'Payment notifications', nav: 'Payment notifications', area: 'finance' },
  { path: '/admin/giving-settings', title: 'Giving settings', nav: 'Giving settings', area: 'givingSettings' },
  { path: '/admin/roles', title: 'Staff roles', nav: 'Staff roles', area: 'roles' },
];

export const NO_ACCESS_HEADING = 'You do not have access to this page';

export function allowed(area: Area, persona: Persona): boolean {
  return persona !== 'member' && EXPECTED_AREAS[area].includes(persona);
}

// ------------------------------------------------------------------ users

/** Create a user for `persona` (no role for 'member'), deleted again by `cleanup`. */
export async function personaUser(cleanup: Cleanup, persona: Persona | AppRole[], extra: Parameters<typeof createUser>[0] = {}): Promise<TestUser> {
  const role = persona === 'member' ? undefined : persona;
  const area = `admin-${Array.isArray(persona) ? persona.join('-') : persona}`.replace(/_/g, '');
  const user = await createUser({ area, role, firstName: 'E2E', lastName: Array.isArray(persona) ? 'Staff' : persona, ...extra });
  cleanup.add(() => deleteUser(user));
  return user;
}

/** Create a user with these roles and seed their session into the page (call before page.goto). */
export async function signInAs(page: Page, cleanup: Cleanup, persona: Persona | AppRole[], extra: Parameters<typeof createUser>[0] = {}): Promise<TestUser> {
  const user = await personaUser(cleanup, persona, extra);
  await loginViaStorage(page, user.email, user.password);
  return user;
}

// ------------------------------------------------------------------ REST as a user

export interface RestResult<T = unknown> {
  status: number;
  body: T;
}

/** PostgREST `/rest/v1/<path>` as anon, or as the user whose access token is given. Never the service role. */
export async function rest<T = unknown>(
  path: string,
  opts: { token?: string; method?: string; body?: unknown; prefer?: string } = {},
): Promise<RestResult<T>> {
  const headers: Record<string, string> = {
    apikey: ANON_KEY,
    Authorization: `Bearer ${opts.token ?? ANON_KEY}`,
    'Content-Type': 'application/json',
  };
  if (opts.prefer) headers.Prefer = opts.prefer;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const text = await res.text();
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    /* keep text */
  }
  return { status: res.status, body: body as T };
}

/** Rows a GET returned, or null when the request itself was refused (4xx/5xx). */
export function rowsOf(r: RestResult): unknown[] | null {
  return r.status < 300 && Array.isArray(r.body) ? r.body : null;
}

/** True when a read/write was refused outright or affected/returned no row (RLS filtered it). */
export function deniedOrEmpty(r: RestResult): boolean {
  if (r.status >= 400) return true;
  return Array.isArray(r.body) && r.body.length === 0;
}

// ------------------------------------------------------------------ seeding

const IDENT = /^[a-z_][a-z0-9_]*$/;

/**
 * Insert one row into public.<table> as the superuser (RLS and "forced safe" triggers do not
 * rewrite superuser rows) and register its deletion with `cleanup`. Returns the whole row.
 */
export async function seed<T extends Record<string, unknown> = Record<string, unknown>>(
  cleanup: Cleanup | null,
  table: string,
  row: Record<string, unknown>,
  key = 'id',
): Promise<T & { id: string }> {
  const cols = Object.keys(row);
  if (!IDENT.test(table) || !IDENT.test(key) || !cols.every((c) => IDENT.test(c))) throw new Error(`seed: bad identifier in ${table}`);
  const values = cols.map((c) => {
    const v = row[c];
    return v !== null && typeof v === 'object' && !(v instanceof Date) ? JSON.stringify(v) : v;
  });
  const sql = `insert into public.${table} (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')}) returning *`;
  const inserted = (await queryOne<T & { id: string }>(sql, values))!;
  if (cleanup) cleanup.add(() => query(`delete from public.${table} where ${key} = $1`, [inserted[key as keyof typeof inserted]]));
  return inserted;
}

/** A paid donation (pending → paid, so the database assigns the receipt number). Deleted by `cleanup`. */
export async function seedPaidDonation(
  cleanup: Cleanup,
  fields: Record<string, unknown> & { donor_email: string; amount_cents: number },
): Promise<{ id: string; receipt_number: string; paid_at: string }> {
  const d = await seed(null, 'donations', { provider: 'manual', status: 'pending', ...fields });
  cleanup.add(async () => {
    await query('delete from public.refund_requests where donation_id = $1', [d.id]);
    await query('delete from public.payment_events where donation_id = $1', [d.id]);
    await query('delete from public.donations where id = $1', [d.id]);
  });
  const paid = await queryOne<{ id: string; receipt_number: string; paid_at: string }>(
    "update public.donations set status = 'paid' where id = $1 returning id, receipt_number, paid_at::text",
    [d.id],
  );
  return paid!;
}

/** Delete every audit_log row about these record ids (audit rows are written by triggers on our seeds). */
export async function deleteAuditFor(recordIds: string[]): Promise<void> {
  if (recordIds.length) await query('delete from public.audit_log where record_id = any($1)', [recordIds]);
}

// ------------------------------------------------------------------ downloads / CSV

/** Click something that downloads a file and return the file's text. */
export async function downloadText(page: Page, trigger: () => Promise<unknown>): Promise<{ name: string; text: string }> {
  const [download] = await Promise.all([page.waitForEvent('download'), trigger()]);
  const file = await download.path();
  return { name: download.suggestedFilename(), text: await readFile(file, 'utf8') };
}

/** Minimal RFC 4180 parser (quotes, doubled quotes, CRLF), dropping a leading BOM. */
export function parseCsv(text: string): string[][] {
  const s = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** CSV rows as objects keyed by the header row. */
export function csvObjects(text: string): Record<string, string>[] {
  const [header, ...rows] = parseCsv(text);
  if (!header) return [];
  return rows.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
}
