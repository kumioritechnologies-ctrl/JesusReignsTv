/**
 * Pure helpers shared by the operational admin screens. No React, no network:
 * everything here is unit-tested in logic.test.ts.
 */

// ───────────────────────────────────────────────────────────── pagination

export const PAGE_SIZE = 20;

/** Inclusive `from`/`to` row indexes for PostgREST `.range()` from a 1-based page. */
export function pageRange(page: number, pageSize = PAGE_SIZE): [number, number] {
  const p = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1;
  const from = (p - 1) * pageSize;
  return [from, from + pageSize - 1];
}

// ───────────────────────────────────────────────────────────── search

/** Escape the LIKE wildcards so a search for "100%" matches literally. */
export function escapeLike(term: string) {
  return term.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * Build a PostgREST `.or()` filter that matches `term` (case-insensitive, substring)
 * in any of `columns`. Values are double-quoted so commas, dots and brackets in the
 * search text cannot change the filter's meaning. Returns null for an empty term.
 */
export function ilikeAny(columns: string[], term: string): string | null {
  const t = term.trim().slice(0, 100);
  if (!t || columns.length === 0) return null;
  const pattern = `%${escapeLike(t)}%`.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return columns.map((c) => `${c}.ilike."${pattern}"`).join(',');
}

// ───────────────────────────────────────────────────────────── slugs

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const SLUG_MAX = 120;

export function isValidSlug(slug: string) {
  return slug.length > 0 && slug.length <= SLUG_MAX && SLUG_RE.test(slug);
}

/** `base`, or `base-2`, `base-3`… — the first that is not in `taken`. */
export function uniqueSlug(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const root = (base || 'item').slice(0, SLUG_MAX - 4).replace(/-+$/, '') || 'item';
  if (!used.has(root)) return root;
  for (let n = 2; n < 10_000; n++) {
    const candidate = `${root}-${n}`;
    if (!used.has(candidate)) return candidate;
  }
  return `${root}-${Date.now().toString(36)}`;
}

// ───────────────────────────────────────────────────────────── time zones

function partsIn(utcMs: number, timeZone: string) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const out: Record<string, number> = {};
  for (const p of dtf.formatToParts(new Date(utcMs))) if (p.type !== 'literal') out[p.type] = Number(p.value);
  return out as { year: number; month: number; day: number; hour: number; minute: number; second: number };
}

/** Milliseconds the zone is ahead of UTC at the given instant. */
function offsetMs(utcMs: number, timeZone: string) {
  const p = partsIn(utcMs, timeZone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(utcMs / 1000) * 1000;
}

export function isValidTimeZone(tz: string) {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/**
 * The UTC instant for a wall-clock date and time in `timeZone`.
 * `date` is YYYY-MM-DD, `time` is HH:MM. Returns null if the inputs are malformed.
 * Times that fall in a daylight-saving gap move forward, as a clock would.
 */
export function zonedToUtcIso(date: string, time: string, timeZone: string): string | null {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const tm = /^(\d{2}):(\d{2})$/.exec(time);
  if (!dm || !tm || !isValidTimeZone(timeZone)) return null;
  const [y, mo, d, h, mi] = [Number(dm[1]), Number(dm[2]), Number(dm[3]), Number(tm[1]), Number(tm[2])];
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  if (new Date(wall).getUTCDate() !== d) return null; // e.g. 31 February
  const first = wall - offsetMs(wall, timeZone);
  const second = wall - offsetMs(first, timeZone);
  return new Date(second).toISOString();
}

/** Wall-clock date (YYYY-MM-DD) and time (HH:MM) of an instant in `timeZone`. */
export function utcToZoned(iso: string, timeZone: string): { date: string; time: string } {
  const ms = new Date(iso).getTime();
  const tz = isValidTimeZone(timeZone) ? timeZone : 'UTC';
  const p = partsIn(ms, tz);
  const pad = (n: number) => String(n).padStart(2, '0');
  return { date: `${p.year}-${pad(p.month)}-${pad(p.day)}`, time: `${pad(p.hour)}:${pad(p.minute)}` };
}

/** The browser's own time zone (falls back to UTC). */
export function localTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/**
 * Inclusive day range (YYYY-MM-DD, either may be empty) → half-open ISO bounds
 * [gte, lt) in `timeZone`, so "to 31 Jan" includes the whole of 31 January.
 */
export function dayRangeToIso(from: string, to: string, timeZone: string): { gte?: string; lt?: string } {
  const out: { gte?: string; lt?: string } = {};
  if (from) out.gte = zonedToUtcIso(from, '00:00', timeZone) ?? undefined;
  if (to) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(to);
    if (m) {
      const next = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1));
      const nextDay = next.toISOString().slice(0, 10);
      out.lt = zonedToUtcIso(nextDay, '00:00', timeZone) ?? undefined;
    }
  }
  return out;
}

// ───────────────────────────────────────────────────────────── money

export interface MoneyRow {
  amount_cents: number;
  currency: string;
  refunded_amount_cents?: number | null;
}

export interface CurrencyTotal {
  currency: string;
  gross_cents: number;
  refunded_cents: number;
  net_cents: number;
  count: number;
}

/** Totals per currency (never add rand to dollars). Sorted with ZAR first, then by code. */
export function sumByCurrency(rows: MoneyRow[]): CurrencyTotal[] {
  const map = new Map<string, CurrencyTotal>();
  for (const r of rows) {
    const t = map.get(r.currency) ?? { currency: r.currency, gross_cents: 0, refunded_cents: 0, net_cents: 0, count: 0 };
    t.gross_cents += r.amount_cents;
    t.refunded_cents += r.refunded_amount_cents ?? 0;
    t.net_cents = t.gross_cents - t.refunded_cents;
    t.count += 1;
    map.set(r.currency, t);
  }
  return [...map.values()].sort((a, b) => (a.currency === 'ZAR' ? -1 : b.currency === 'ZAR' ? 1 : a.currency.localeCompare(b.currency)));
}

// ───────────────────────────────────────────────────────────── labels

/** "prayer_meeting" → "Prayer meeting". */
export function humanize(value: string | null | undefined) {
  if (!value) return '';
  const s = value.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Name as the public will see it, given the author's chosen display preference (mirrors public_testimonies). */
export function publicDisplayName(fullName: string, pref: 'full_name' | 'first_name_only' | 'anonymous') {
  if (pref === 'anonymous') return 'Anonymous';
  if (pref === 'first_name_only') return fullName.trim().split(' ')[0] ?? '';
  return fullName.trim();
}

/** Move the item at `index` one place up (-1) or down (+1). Returns a new array. */
export function moveItem<T>(list: readonly T[], index: number, direction: -1 | 1): T[] {
  const target = index + direction;
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) return [...list];
  const copy = [...list];
  const [item] = copy.splice(index, 1);
  copy.splice(target, 0, item as T);
  return copy;
}

/** YYYY-MM-DD for a file name, in local time. */
export function todayStamp(d = new Date()) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// ───────────────────────────────────────────────────────────── event places

/** Statuses that hold a place at an event (mirrors get_event_registration_counts). */
const HOLDS_PLACE = ['registered', 'attended'];

/**
 * How many places an event would be over capacity if this registration moved to
 * `next`, or 0 if it fits. Staff may still overbook on purpose; this lets the
 * screen warn first. `taken` counts places already held by registered/attended rows.
 */
export function placesOverCapacity(
  counts: { registered_attendees: number; capacity: number | null } | null | undefined,
  reg: { status: string; attendees_count: number },
  next: string,
): number {
  if (!counts || counts.capacity === null) return 0;
  if (!HOLDS_PLACE.includes(next) || HOLDS_PLACE.includes(reg.status)) return 0;
  return Math.max(0, Number(counts.registered_attendees) + reg.attendees_count - counts.capacity);
}

// ───────────────────────────────────────────────────────────── role-aware sections

type Role = 'super_admin' | 'ministry_admin' | 'media_manager' | 'events_manager' | 'prayer_team' | 'finance_manager';

// These mirror the database's can_manage_finance(), can_manage_content() and
// can_manage_partnership_offers() (docs/SCHEMA.md). RLS is the real guard; these only
// decide which sections a screen offers, so nobody is shown a section that would fail.
const isFinance = (roles: readonly string[]) => roles.includes('super_admin') || roles.includes('finance_manager');
const isContent = (roles: readonly string[]) => roles.includes('super_admin') || roles.includes('ministry_admin');

export type PartnersSection = 'partners' | 'offers';
export type GivingSettingsSection = 'categories' | 'projects' | 'amounts' | 'eft';

/** Partners (financial: finance only) and offers of support (finance and ministry admins). */
export function partnersSectionsFor(roles: readonly Role[] | readonly string[]): PartnersSection[] {
  const out: PartnersSection[] = [];
  if (isFinance(roles)) out.push('partners');
  if (isFinance(roles) || roles.includes('ministry_admin')) out.push('offers');
  return out;
}

/**
 * Categories: finance or content managers. Projects and suggested amounts: finance.
 * Bank details: shown to both, editable by content managers only (canEditEft).
 */
export function givingSettingsSectionsFor(roles: readonly Role[] | readonly string[]): GivingSettingsSection[] {
  const out: GivingSettingsSection[] = [];
  if (isFinance(roles) || isContent(roles)) out.push('categories');
  if (isFinance(roles)) out.push('projects', 'amounts');
  if (isFinance(roles) || isContent(roles)) out.push('eft');
  return out;
}

export function canEditEft(roles: readonly Role[] | readonly string[]) {
  return isContent(roles);
}
