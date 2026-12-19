/**
 * Pure helpers for the admin core screens. No React, no network — unit-tested in lib.test.ts.
 */
import type { ContentBlock, ContentField } from '@/lib/content/registry';

// ─────────────────────────────────────────────────────────────── pagination / search

export const PAGE_SIZE = 25;

/** Inclusive PostgREST range for a 1-based page. */
export function pageRange(page: number, pageSize = PAGE_SIZE): [number, number] {
  const p = Math.max(1, Math.floor(page) || 1);
  const from = (p - 1) * pageSize;
  return [from, from + pageSize - 1];
}

/**
 * Turn what a person typed into a safe value for a PostgREST `ilike` inside `.or()`.
 * Characters that are syntax in the `or` filter grammar (, ( ) " \ :) or wildcards (% *) are dropped,
 * whitespace is collapsed. Returns '' when nothing searchable remains.
 */
export function cleanSearch(input: string): string {
  return input
    .replace(/[,()"\\:%*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
}

/**
 * Expression for `.or()`: every word typed must appear (case-insensitive) in at least one of
 * `columns`, so "jane doe" finds a member whose first name is Jane and last name Doe.
 * Returns null when there is nothing to search for.
 */
export function searchFilter(columns: string[], term: string): string | null {
  const words = cleanSearch(term).split(' ').filter(Boolean).slice(0, 5);
  if (words.length === 0) return null;
  const groups = words.map((w) => `or(${columns.map((c) => `${c}.ilike."*${w}*"`).join(',')})`);
  return `and(${groups.join(',')})`;
}

// ─────────────────────────────────────────────────────────────── errors

interface DbErrorLike {
  code?: string;
  message?: string;
  status?: number;
}

/** A sentence a staff member can act on, for any error from supabase-js. */
export function adminErrorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (!err || typeof err !== 'object') return fallback;
  const e = err as DbErrorLike;
  if (e.code === '42501' || e.status === 403) {
    return 'Your role does not allow this action. Ask a super administrator if you need access.';
  }
  if (e.code === 'PGRST301' || e.status === 401) return 'Your session has expired. Please sign in again.';
  if (e.code === '23505') return 'That already exists.';
  if (e.code === 'P0001' && e.message) return e.message;
  if (e.code === '23514') return 'One of the values is not allowed. Check the form and try again.';
  if (typeof e.message === 'string' && e.message) return e.message;
  return fallback;
}

// ─────────────────────────────────────────────────────────────── periods

export type PeriodId = '7d' | '30d' | '90d' | 'month' | 'year';

export const PERIODS: { id: PeriodId; label: string }[] = [
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
  { id: '90d', label: 'Last 90 days' },
  { id: 'month', label: 'This month' },
  { id: 'year', label: 'This year' },
];

export function isPeriodId(v: string | null | undefined): v is PeriodId {
  return !!v && PERIODS.some((p) => p.id === v);
}

/** Start of the period (local time) ending at `now`. */
export function periodStart(id: PeriodId, now: Date = new Date()): Date {
  const d = new Date(now);
  switch (id) {
    case '7d':
      return new Date(d.getTime() - 7 * 86_400_000);
    case '30d':
      return new Date(d.getTime() - 30 * 86_400_000);
    case '90d':
      return new Date(d.getTime() - 90 * 86_400_000);
    case 'month':
      return new Date(d.getFullYear(), d.getMonth(), 1);
    case 'year':
      return new Date(d.getFullYear(), 0, 1);
  }
}

// ─────────────────────────────────────────────────────────────── charts

/** Width (0–100) of each bar relative to the largest value; at least 1% for any non-zero value. */
export function barWidths(values: number[]): number[] {
  const max = Math.max(0, ...values);
  if (max <= 0) return values.map(() => 0);
  return values.map((v) => (v <= 0 ? 0 : Math.max(1, Math.round((v / max) * 100))));
}

// ─────────────────────────────────────────────────────────────── dates

/** ISO timestamp → value for <input type="datetime-local"> in the browser's time zone. */
export function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** <input type="datetime-local"> value (browser time zone) → ISO timestamp, or null. */
export function fromLocalInput(value: string | null | undefined): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'your local time zone';
  } catch {
    return 'your local time zone';
  }
}

// ─────────────────────────────────────────────────────────────── publishing state

export type PublishState = 'draft' | 'scheduled' | 'live' | 'expired';

export function publishState(
  row: { is_published: boolean; published_at: string | null; expires_at?: string | null },
  now: Date = new Date(),
): PublishState {
  if (!row.is_published) return 'draft';
  if (row.published_at && new Date(row.published_at) > now) return 'scheduled';
  if (row.expires_at && new Date(row.expires_at) <= now) return 'expired';
  return 'live';
}

// ─────────────────────────────────────────────────────────────── site content

export type ContentFormValues = Record<string, string>;

/** Registry fields of a block as [name, field] pairs, in declaration order. */
export function blockFields(block: ContentBlock): [string, ContentField][] {
  return Object.entries(block.fields);
}

/** Values for the edit form: what is saved (strings only), '' where nothing is saved (the default then applies). */
export function toFormValues(block: ContentBlock, saved: unknown): ContentFormValues {
  const src = saved && typeof saved === 'object' && !Array.isArray(saved) ? (saved as Record<string, unknown>) : {};
  const out: ContentFormValues = {};
  for (const [name] of blockFields(block)) {
    const v = src[name];
    out[name] = typeof v === 'string' ? v : '';
  }
  return out;
}

/**
 * The jsonb to store: keeps any keys already saved that the registry does not know about
 * (other parts of the platform may read them), and replaces the registry fields with the
 * trimmed form values.
 */
export function mergeForSave(existing: unknown, values: ContentFormValues): Record<string, unknown> {
  const base = existing && typeof existing === 'object' && !Array.isArray(existing) ? { ...(existing as Record<string, unknown>) } : {};
  for (const [k, v] of Object.entries(values)) base[k] = v.trim();
  return base;
}

/** True while any field would still show placeholder copy on the site. */
export function blockIsPlaceholder(block: ContentBlock, values: ContentFormValues): boolean {
  return blockFields(block).some(([name, f]) => {
    const effective = (values[name] ?? '').trim() || f.default;
    return effective.startsWith('[Placeholder]');
  });
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True for a well-formed UUID (row ids); guards ids that come from the URL before they reach PostgREST. */
export function isUuid(v: string | null | undefined): v is string {
  return typeof v === 'string' && UUID_RE.test(v);
}

/** "1 refund request", "3 refund requests" — with en-GB digit grouping. */
export function countLabel(count: number, one: string, many: string): string {
  return `${count.toLocaleString('en-GB')} ${count === 1 ? one : many}`;
}

/** The finance attention sentence on the overview, naming only the non-zero counts; null when both are zero. */
export function financeAttention(pastDue: number | null | undefined, openRefunds: number | null | undefined): string | null {
  const parts: string[] = [];
  const due = pastDue ?? 0;
  const refunds = openRefunds ?? 0;
  if (due > 0) parts.push(`${countLabel(due, 'recurring gift is', 'recurring gifts are')} past due`);
  if (refunds > 0) parts.push(`${countLabel(refunds, 'refund request is', 'refund requests are')} open`);
  if (parts.length === 0) return null;
  const sentence = parts.join(' and ');
  return `${sentence}.`;
}

/**
 * A mailto: link for an address someone else typed (contact forms are anonymous), or null
 * when the address is not safe to put in a link. The database accepts `?`, `&`, `=`, `%`,
 * `#`, `,` and `;` in the local part, and in a mailto URL those would add or redirect
 * recipients (e.g. `nobody?cc=attacker@evil.example`). Such addresses are shown as plain
 * text instead; the rest are percent-encoded with only the `@` left as is.
 */
export function mailtoHref(email: string | null | undefined, subject?: string): string | null {
  const addr = (email ?? '').trim();
  if (!/^[^\s@?&=#%,;:<>"'\\/()[\]]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(addr)) return null;
  const encoded = encodeURIComponent(addr).replace(/%40/g, '@');
  return subject ? `mailto:${encoded}?subject=${encodeURIComponent(subject)}` : `mailto:${encoded}`;
}

/** Longest default shown in full as the grey placeholder; longer ones are cut with "…". */
export const PLACEHOLDER_PREVIEW_CHARS = 280;

/**
 * Placeholder for an empty content field. Long defaults (policies, stories) are cut short:
 * a wall of grey text cannot be selected or edited, so the editor offers a button that
 * copies the full default into the field instead.
 */
export function fieldPlaceholder(field: Pick<ContentField, 'default'>): string {
  const d = field.default.trim();
  if (!d) return 'Not set';
  if (d.length <= PLACEHOLDER_PREVIEW_CHARS) return d;
  const cut = d.slice(0, PLACEHOLDER_PREVIEW_CHARS);
  const space = cut.lastIndexOf(' ');
  return `${(space > PLACEHOLDER_PREVIEW_CHARS * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** Defaults at least this long get a "copy into the field" button even in one-line fields. */
export const COPY_DEFAULT_MIN_CHARS = 80;

/**
 * True when the editor should offer to copy the default into an empty field: long-text
 * fields with a default, and one-line fields whose default is too long to retype comfortably.
 */
export function canStartFromDefault(field: Pick<ContentField, 'default' | 'type'>, value: string | undefined): boolean {
  if (field.type === 'image' || (value ?? '').trim() !== '') return false;
  const d = field.default.trim();
  return field.type === 'longtext' ? d !== '' : d.length >= COPY_DEFAULT_MIN_CHARS;
}

/** Visible rows for a long-text field, growing with its content (6 to 24). */
export function textareaRows(text: string | undefined, charsPerLine = 90): number {
  const lines = (text ?? '').split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / charsPerLine)), 0);
  return Math.min(24, Math.max(6, lines + 1));
}

export function isDirty(a: ContentFormValues, b: ContentFormValues): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) if ((a[k] ?? '') !== (b[k] ?? '')) return true;
  return false;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^\+?[0-9][0-9 ().-]{4,30}$/;

/** A link the public site can safely render: https, or a same-site path. */
export function isSafeLink(v: string): boolean {
  if (v.startsWith('/')) return !v.startsWith('//') && !v.includes('\\');
  try {
    const u = new URL(v);
    return u.protocol === 'https:' && !!u.hostname;
  } catch {
    return false;
  }
}

/**
 * Validate one content field. Returns an error sentence or null.
 * `storageBase` is this project's public storage URL prefix: uploaded images are allowed even
 * when it is plain http (local development).
 */
export function validateContentField(field: ContentField, raw: string, storageBase = ''): string | null {
  const v = raw.trim();
  const max = field.type === 'longtext' ? 20000 : field.type === 'text' ? 1000 : 2048;
  if (v.length > max) return `Keep this under ${max.toLocaleString('en-GB')} characters.`;
  if (!v) return null;
  switch (field.type) {
    case 'email':
      return EMAIL_RE.test(v) ? null : 'Enter an email address like name@example.org.';
    case 'tel':
      return PHONE_RE.test(v) ? null : 'Enter a phone number using digits, spaces and an optional leading +.';
    case 'url':
      return isSafeLink(v) ? null : 'Enter a full https:// address, or a page path starting with /.';
    case 'image':
      if (storageBase && v.startsWith(storageBase)) return null;
      return isSafeLink(v) && !v.startsWith('/') ? null : 'Upload an image, or enter a full https:// address.';
    default:
      return null;
  }
}

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif', 'image/svg+xml'];
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_RESOURCE_BYTES = 50 * 1024 * 1024;

/** Safe object name for an upload: lower-case, no path tricks, keeps the extension. */
export function safeFileName(name: string): string {
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) : '';
  const stem = (dot > 0 ? name.slice(0, dot) : name)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${stem || 'file'}${ext ? `.${ext}` : ''}`;
}

// ─────────────────────────────────────────────────────────────── people

export function fullName(p: { first_name?: string | null; last_name?: string | null } | null | undefined): string {
  if (!p) return '';
  return [p.first_name, p.last_name].map((s) => (s ?? '').trim()).filter(Boolean).join(' ');
}

const TABLE_LABELS: Record<string, string> = {
  announcements: 'Announcement',
  member_resources: 'Member resource',
  site_content: 'Website content',
  staff_invitations: 'Staff invitation',
  profiles: 'Member profile',
  newsletter_subscribers: 'Newsletter subscriber',
  ministry_updates: 'Ministry update',
  contact_submissions: 'Contact message',
  videos: 'Video',
  video_categories: 'Video category',
  events: 'Event',
  event_registrations: 'Event registration',
  prayer_requests: 'Prayer request',
  prayer_request_notes: 'Prayer note',
  testimonies: 'Testimony',
  partners: 'Partner',
  donations: 'Donation',
  subscriptions: 'Recurring gift',
  refund_requests: 'Refund request',
  giving_options: 'Giving option',
  projects: 'Project',
  partnership_categories: 'Partnership category',
  partnership_offers: 'Partnership offer',
  user_roles: 'Staff role',
};

const ACTION_LABELS: Record<string, string> = { insert: 'added', update: 'updated', delete: 'removed' };

/** "Announcement updated" style label for an audit_log row. */
export function activityLabel(row: { table_name: string; action: string }): string {
  const thing = TABLE_LABELS[row.table_name] ?? row.table_name.replace(/_/g, ' ');
  return `${thing} ${ACTION_LABELS[row.action] ?? row.action}`;
}

/** Who did it, without exposing ids. */
export function actorLabel(
  row: { actor_id: string | null; actor_role: string | null },
  me: string | null,
  names: Map<string, string>,
): string {
  if (row.actor_id && row.actor_id === me) return 'You';
  if (row.actor_id) return names.get(row.actor_id) || 'A signed-in user';
  if (row.actor_role === 'anon') return 'A website visitor';
  return 'The system';
}
