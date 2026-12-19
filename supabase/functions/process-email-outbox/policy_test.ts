// Unit tests for the "is this email still wanted?" rules in policy.ts. Run: see docs/EMAILS.md "Tests".
import { assert, assertEquals, assertMatch } from 'jsr:@std/assert@1';
import { deletionSkipReason, type PeerRow, rateLimitSkipReason, toMicros, UNVERIFIED_TRIGGER_LIMITS, UNVERIFIED_TRIGGER_TOTAL } from './policy.ts';

const NOW = Date.parse('2026-12-18T12:00:00Z');
const hoursAgo = (h: number) => new Date(NOW - h * 3_600_000).toISOString();

let seq = 0;
function peer(template_key: string, status: string, extra: Partial<PeerRow> = {}): PeerRow {
  seq++;
  return {
    id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
    template_key,
    status,
    created_at: hoursAgo(2),
    sent_at: status === 'sent' ? hoursAgo(1) : null,
    locked_at: status === 'sending' ? hoursAgo(0) : null,
    ...extra,
  };
}
const me = (template_key: string, created_at = hoursAgo(0)) => ({ id: 'ffffffff-0000-4000-8000-000000000000', template_key, created_at });

Deno.test('rate limit: allows up to the per-template limit, then cancels', () => {
  const max = UNVERIFIED_TRIGGER_LIMITS.prayer_request_received!.max;
  const sent = Array.from({ length: max - 1 }, () => peer('prayer_request_received', 'sent'));
  assertEquals(rateLimitSkipReason(me('prayer_request_received'), sent, NOW), null);
  const full = [...sent, peer('prayer_request_received', 'sent')];
  assertMatch(rateLimitSkipReason(me('prayer_request_received'), full, NOW)!, /recipient limit/);
});

Deno.test('rate limit: old, failed, cancelled and pending rows do not count', () => {
  const peers = [
    peer('prayer_request_received', 'sent', { sent_at: hoursAgo(25) }),
    peer('prayer_request_received', 'sent', { sent_at: hoursAgo(30) }),
    peer('prayer_request_received', 'failed'),
    peer('prayer_request_received', 'cancelled'),
    peer('prayer_request_received', 'pending'),
  ];
  assertEquals(rateLimitSkipReason(me('prayer_request_received'), peers, NOW), null);
});

Deno.test('rate limit: concurrent rows agree, so the limit holds within one batch', () => {
  // Six rows to one address, all claimed at once (status sending). Each decides independently.
  const rows = Array.from({ length: 6 }, (_, i) =>
    peer('prayer_request_received', 'sending', { created_at: new Date(NOW - 60_000 + i * 1000).toISOString() }));
  const allowed = rows.filter((r) => rateLimitSkipReason(r, rows, NOW) === null);
  assertEquals(allowed.length, UNVERIFIED_TRIGGER_LIMITS.prayer_request_received!.max);
  assertEquals(allowed.map((r) => r.id), rows.slice(0, allowed.length).map((r) => r.id), 'the earliest rows win');
  // Same created_at: the id breaks the tie.
  const tied = Array.from({ length: 3 }, () => peer('newsletter_welcome', 'sending', { created_at: hoursAgo(0) }));
  assertEquals(tied.filter((r) => rateLimitSkipReason(r, tied, NOW) === null).length, 1);
});

Deno.test('rate limit: a total cap across all anonymously-triggered templates', () => {
  const mix = [
    peer('prayer_request_received', 'sent'),
    peer('prayer_request_received', 'sent'),
    peer('testimony_received', 'sent'),
    peer('testimony_received', 'sent'),
    peer('newsletter_welcome', 'sent'),
    peer('member_welcome', 'sent'), // not anonymously triggered: not counted
  ];
  assertEquals(UNVERIFIED_TRIGGER_TOTAL.max, 6);
  assertEquals(rateLimitSkipReason(me('event_registration_confirmation'), mix, NOW), null);
  const over = [...mix, peer('event_registration_confirmation', 'sent')];
  assertMatch(rateLimitSkipReason(me('event_registration_confirmation'), over, NOW)!, /acknowledgement emails/);
});

Deno.test('rate limit: does not apply to member, deletion or payment mail', () => {
  const lots = Array.from({ length: 20 }, () => peer('donation_receipt', 'sent'));
  for (const key of ['member_welcome', 'account_deletion_requested', 'donation_receipt', 'constructor']) {
    assertEquals(rateLimitSkipReason(me(key), lots, NOW), null, key);
  }
});

Deno.test('toMicros keeps microseconds and understands Postgres and ISO forms', () => {
  assertEquals(toMicros('2026-12-18T15:36:07.72181+00:00'), toMicros('2026-12-18 15:36:07.721810+00'));
  assertEquals(toMicros('2026-12-18T17:36:07.72181+02:00'), toMicros('2026-12-18T15:36:07.72181Z'));
  assert(toMicros('2026-12-18T15:36:07.721811+00:00')! > toMicros('2026-12-18T15:36:07.72181+00:00')!);
  assertEquals(toMicros('not a date'), null);
  assertEquals(toMicros(42), null);
});

Deno.test('deletion notice: sent only while the request it describes is pending, and only once', () => {
  const at = '2026-12-18T15:36:07.72181+00:00';
  const row = { id: 'ffffffff-0000-4000-8000-000000000000', created_at: hoursAgo(0), payload: { requested_at: at } };
  assertEquals(deletionSkipReason(row, { deletion_requested_at: at }, []), null);
  assertMatch(deletionSkipReason(row, { deletion_requested_at: null }, [])!, /cancelled/);
  assertMatch(deletionSkipReason(row, null, [])!, /no longer exists/);
  assertMatch(deletionSkipReason(row, { deletion_requested_at: '2026-12-18T15:40:00.1+00:00' }, [])!, /newer deletion request/);
  // Postgres text form of the same instant still matches.
  assertEquals(deletionSkipReason(row, { deletion_requested_at: '2026-12-18 15:36:07.72181+00' }, []), null);

  const sentTwin = peer('account_deletion_requested', 'sent', { payload: { requested_at: at } });
  assertMatch(deletionSkipReason(row, { deletion_requested_at: at }, [sentTwin])!, /already sent/);
  // An email for an earlier, cancelled request does not block this one.
  const oldRequest = peer('account_deletion_requested', 'sent', { payload: { requested_at: '2026-12-01T09:00:00Z' } });
  assertEquals(deletionSkipReason(row, { deletion_requested_at: at }, [oldRequest]), null);
  // Two twins being sent at once: only the earlier one goes.
  const a = { ...peer('account_deletion_requested', 'sending', { created_at: hoursAgo(0.2) }), payload: { requested_at: at } };
  const b = { ...peer('account_deletion_requested', 'sending', { created_at: hoursAgo(0.1) }), payload: { requested_at: at } };
  assertEquals(deletionSkipReason(a, { deletion_requested_at: at }, [a, b]), null);
  assertMatch(deletionSkipReason(b, { deletion_requested_at: at }, [a, b])!, /already sent/);
});

Deno.test('rate limit: in-flight rows that will be cancelled do not use up the allowance', () => {
  // A burst of 6 prayer acknowledgements (2 allowed, 4 cancelled) followed by a testimony to the
  // same address, all in one batch: the testimony acknowledgement still goes out.
  const burst = Array.from({ length: 6 }, (_, i) =>
    peer('prayer_request_received', 'sending', { created_at: new Date(NOW - 60_000 + i * 1000).toISOString() }));
  const testimony = peer('testimony_received', 'sending', { created_at: new Date(NOW - 10_000).toISOString() });
  const all = [...burst, testimony];
  assertEquals(rateLimitSkipReason(testimony, all, NOW), null);
  // ...but once the total cap is genuinely used by sent mail, it is not.
  const sent = [
    ...Array.from({ length: 2 }, () => peer('prayer_request_received', 'sent')),
    ...Array.from({ length: 2 }, () => peer('event_registration_confirmation', 'sent')),
    ...Array.from({ length: 2 }, () => peer('newsletter_welcome', 'sent', { sent_at: hoursAgo(23) })),
  ];
  assertMatch(rateLimitSkipReason(testimony, [...sent, ...all], NOW)!, /acknowledgement emails/);
});

Deno.test('rate limit: the double opt-in confirmation is limited per address, on its own count', () => {
  const max = UNVERIFIED_TRIGGER_LIMITS.newsletter_confirm!.max;
  assertEquals(max, 3);
  const sent = Array.from({ length: max }, () => peer('newsletter_confirm', 'sent'));
  assertEquals(rateLimitSkipReason(me('newsletter_confirm'), sent.slice(1), NOW), null);
  assertMatch(rateLimitSkipReason(me('newsletter_confirm'), sent, NOW)!, /recipient limit: 3 newsletter_confirm/);
  // Confirmations do not use up the welcome that follows a real confirmation.
  assertEquals(rateLimitSkipReason(me('newsletter_welcome'), sent, NOW), null);
  // Emails that need staff or an existing registration are not limited here.
  const flood = Array.from({ length: 50 }, () => peer('ministry_update', 'sent'));
  assertEquals(rateLimitSkipReason(me('ministry_update'), flood, NOW), null);
  assertEquals(rateLimitSkipReason(me('event_update'), flood, NOW), null);
});
