// "Should this email still go out?" rules that need other outbox rows to decide. Pure functions,
// so they are unit-tested without a database; store.ts fetches the rows and calls these.
//
// 1. Per-recipient limits for mail that anyone can trigger without proving they own the address
//    (anonymous prayer requests, testimonies, newsletter sign-ups, event registrations). Without a
//    limit, the worker would relay any number of branded emails to any address. The limits are
//    generous for a real person and tiny for an abuser. Mail that needs a signed-in member or a
//    real payment (member_welcome, account_deletion_requested, receipts...) is not limited here.
// 2. account_deletion_requested goes out once per deletion request, and only while that request is
//    still pending (see deletionSkipReason).
//
// "Already used" counts rows sent inside the window, plus rows another worker (or this one, in the
// same batch) is sending right now that were created before this row and would themselves pass the
// limits. Ordering on (created_at, id) makes concurrent decisions agree: of two rows being sent at
// the same time, the later one counts the earlier one, never the other way round, so the limit
// holds even when several workers run at once. A row counted while in flight that then fails and
// goes back to `pending` was counted conservatively: at worst one acknowledgement is skipped,
// never one too many sent.

export interface PeerRow {
  id: string;
  template_key: string;
  status: string;
  created_at: string;
  sent_at: string | null;
  locked_at: string | null;
  payload?: unknown;
}

export interface Limit {
  max: number;
  windowHours: number;
}

/** Templates that can be triggered by someone who has not proven they own the recipient address. */
export const UNVERIFIED_TRIGGER_LIMITS: Readonly<Record<string, Limit>> = Object.freeze({
  prayer_request_received: { max: 2, windowHours: 24 },
  testimony_received: { max: 2, windowHours: 24 },
  // The confirmation link of the double opt-in: anyone can type any address into the form.
  newsletter_confirm: { max: 3, windowHours: 24 },
  newsletter_welcome: { max: 1, windowHours: 24 },
  event_registration_confirmation: { max: 5, windowHours: 24 },
});

/** All unverified-trigger templates together, per recipient. */
export const UNVERIFIED_TRIGGER_TOTAL: Readonly<Limit> = Object.freeze({ max: 6, windowHours: 24 });

const HOUR_MS = 3_600_000;

export function isRateLimited(templateKey: string): boolean {
  return Object.hasOwn(UNVERIFIED_TRIGGER_LIMITS, templateKey);
}

/** The longest window any limit looks back over: how far back store.ts must fetch peers. */
export function lookbackHours(): number {
  return Math.max(UNVERIFIED_TRIGGER_TOTAL.windowHours, ...Object.values(UNVERIFIED_TRIGGER_LIMITS).map((l) => l.windowHours));
}

function isBefore(a: Pick<PeerRow, 'created_at' | 'id'>, b: Pick<PeerRow, 'created_at' | 'id'>): boolean {
  const ta = Date.parse(a.created_at);
  const tb = Date.parse(b.created_at);
  if (ta !== tb) return ta < tb;
  return a.id < b.id;
}

/**
 * Null if `row` may be sent; otherwise why not. `peers` are the other outbox rows to the same
 * recipient (any template; rows that are not sent/sending, or outside the window, are ignored).
 *
 * Rows sent inside the window always count. Rows being sent right now are replayed in
 * (created_at, id) order with the same rules, and count only if they would themselves be allowed:
 * a burst of rows that all get cancelled does not use up the allowance of a later, different email.
 * Every worker replays the same order, so concurrent decisions agree.
 */
export function rateLimitSkipReason(
  row: Pick<PeerRow, 'id' | 'template_key' | 'created_at'>,
  peers: readonly PeerRow[],
  nowMs: number,
): string | null {
  if (!isRateLimited(row.template_key)) return null;

  const since = (key: string) => nowMs - UNVERIFIED_TRIGGER_LIMITS[key]!.windowHours * HOUR_MS;
  const totalSince = nowMs - UNVERIFIED_TRIGGER_TOTAL.windowHours * HOUR_MS;
  const perTemplate = new Map<string, number>();
  let total = 0;

  const relevant = peers.filter((p) => p.id !== row.id && isRateLimited(p.template_key));
  for (const p of relevant) {
    if (p.status !== 'sent' || p.sent_at === null) continue;
    const at = Date.parse(p.sent_at);
    if (at >= since(p.template_key)) perTemplate.set(p.template_key, (perTemplate.get(p.template_key) ?? 0) + 1);
    if (at >= totalSince) total++;
  }

  const decide = (key: string): string | null => {
    const limit = UNVERIFIED_TRIGGER_LIMITS[key]!;
    const used = perTemplate.get(key) ?? 0;
    if (used >= limit.max) {
      return `recipient limit: ${used} ${key} email(s) already sent or being sent to this address in the last ${limit.windowHours} hours (max ${limit.max})`;
    }
    if (total >= UNVERIFIED_TRIGGER_TOTAL.max) {
      return `recipient limit: ${total} acknowledgement emails already sent or being sent to this address in the last ${UNVERIFIED_TRIGGER_TOTAL.windowHours} hours (max ${UNVERIFIED_TRIGGER_TOTAL.max})`;
    }
    return null;
  };

  const inFlightAhead = relevant
    .filter((p) => p.status === 'sending' && p.locked_at !== null && Date.parse(p.locked_at) >= totalSince && isBefore(p, row))
    .sort((a, b) => (isBefore(a, b) ? -1 : isBefore(b, a) ? 1 : 0));
  for (const p of inFlightAhead) {
    if (decide(p.template_key) !== null) continue; // that row will be cancelled: it uses nothing
    perTemplate.set(p.template_key, (perTemplate.get(p.template_key) ?? 0) + 1);
    total++;
  }
  return decide(row.template_key);
}

/**
 * Parse a Postgres/ISO timestamp to microseconds since the epoch. Date.parse keeps only
 * milliseconds, and two deletion requests can be microseconds apart, so the fraction is read
 * separately. Returns null for anything unparseable.
 */
export function toMicros(value: unknown): bigint | null {
  if (typeof value !== 'string') return null;
  const m = /^(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}(?::?\d{2})?)?$/i.exec(value.trim());
  if (!m) return null;
  let zone = m[3] ?? 'Z';
  if (/^[+-]\d{2}$/.test(zone)) zone += ':00';
  else if (/^[+-]\d{4}$/.test(zone)) zone = `${zone.slice(0, 3)}:${zone.slice(3)}`;
  const seconds = Date.parse(`${m[1]!.replace(' ', 'T')}${zone.toUpperCase()}`);
  if (Number.isNaN(seconds)) return null;
  const micros = BigInt((m[2] ?? '').padEnd(6, '0').slice(0, 6) || '0');
  return BigInt(seconds) * 1000n + micros;
}

function requestedAt(payload: unknown): bigint | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  return toMicros((payload as Record<string, unknown>).requested_at);
}

/**
 * account_deletion_requested: send only if the profile still has a pending deletion request, it
 * is the request this email describes, and no other email for that same request was sent (or is
 * being sent ahead of this one). request_account_deletion() enqueues a new row every time it is
 * called, even when a request is already pending, and cancel_account_deletion() leaves the queued
 * row in place, so both checks are needed.
 *
 * @param profile   null if the profile no longer exists
 * @param siblings  other account_deletion_requested rows for the same profile
 */
export function deletionSkipReason(
  row: Pick<PeerRow, 'id' | 'created_at' | 'payload'>,
  profile: { deletion_requested_at: string | null } | null,
  siblings: readonly PeerRow[],
): string | null {
  if (!profile) return 'the account no longer exists';
  if (profile.deletion_requested_at === null) return 'the deletion request was cancelled before the email was sent';
  const mine = requestedAt(row.payload);
  const current = toMicros(profile.deletion_requested_at);
  if (mine === null || current === null || mine !== current) {
    return 'a newer deletion request replaced the one this email describes';
  }
  const duplicate = siblings.some(
    (s) =>
      s.id !== row.id && requestedAt(s.payload) === mine &&
      (s.status === 'sent' || (s.status === 'sending' && isBefore(s, row))),
  );
  if (duplicate) return 'an email for this deletion request was already sent';
  return null;
}
