// deno test supabase/functions/_shared/payments/reject.test.ts
// Audit finding sec-app-itn-unauth-write-flood: unauthenticated notifications must not write to payment_events.
import { assert, assertEquals, assertMatch } from 'jsr:@std/assert@1';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { recordRejected } from './process.ts';

type Call = { table: string; op: string; row: Record<string, unknown>; opts?: unknown };

function fakeDb() {
  const calls: Call[] = [];
  const db = {
    from(table: string) {
      const rec = (op: string) => (row: Record<string, unknown>, opts?: unknown) => {
        calls.push({ table, op, row, opts });
        return Promise.resolve({ data: null, error: null });
      };
      return { insert: rec('insert'), upsert: rec('upsert') };
    },
  };
  return { db: db as unknown as SupabaseClient, calls };
}

async function quietly<T>(fn: () => Promise<T>): Promise<T> {
  const warn = console.warn;
  console.warn = () => {};
  try {
    return await fn();
  } finally {
    console.warn = warn;
  }
}

Deno.test('recordRejected stores nothing for a body whose signature was not verified', async () => {
  const { db, calls } = fakeDb();
  const big = { auditsec: '1', a: 'x'.repeat(16_000), signature: '1' };
  for (const stage of ['signature', 'parse'] as const) {
    const r = await quietly(() => recordRejected(db, 'payfast', { stage, reason: 'Signature mismatch', raw: big, signatureVerified: false }));
    assertEquals(r.stored, false);
  }
  assertEquals(calls.length, 0, 'no database write for unverified notifications');
});

Deno.test('recordRejected keeps a signed rejection once, under a deterministic id', async () => {
  const { db, calls } = fakeDb();
  const raw = { m_payment_id: 'x', pf_payment_id: '1', merchant_id: 'other', signature: 'abc' };
  const rej = { stage: 'merchant', reason: 'merchant_id does not match', raw, signatureVerified: true };
  assertEquals((await recordRejected(db, 'payfast', rej)).stored, true);
  assertEquals((await recordRejected(db, 'payfast', rej)).stored, true);
  assertEquals(calls.length, 2);
  const [a, b] = calls as [Call, Call];
  assertEquals(a.op, 'upsert');
  assertEquals(a.table, 'payment_events');
  assertEquals((a.opts as { ignoreDuplicates?: boolean }).ignoreDuplicates, true);
  assertMatch(String(a.row.event_id), /^rejected:merchant:[0-9a-f]{64}$/);
  assertEquals(a.row.event_id, b.row.event_id, 'a replay of the same signed body maps to the same row');
  assertEquals(a.row.signature_verified, true);
  const other = await recordRejected(db, 'payfast', { ...rej, raw: { ...raw, pf_payment_id: '2' } });
  assert(other.stored);
  assert(calls[2]!.row.event_id !== a.row.event_id, 'a different body is a different row');
});
