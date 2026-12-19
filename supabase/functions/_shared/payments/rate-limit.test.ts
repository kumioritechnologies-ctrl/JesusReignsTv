// deno test supabase/functions/_shared/payments/rate-limit.test.ts
// Audit finding sec-app-checkout-no-rate-limit. The counting itself is tested in supabase/tests/sql/07_audit_app_fixes.sql.
import { assert, assertEquals, assertThrows } from 'jsr:@std/assert@1';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import {
  checkoutBuckets,
  checkoutRateLimits,
  DEFAULT_CHECKOUT_LIMITS,
  LOCAL_MOCK_CHECKOUT_LIMITS,
  takeCheckoutSlot,
} from './rate-limit.ts';

const env = (vars: Record<string, string>) => (name: string) => vars[name];

Deno.test('checkoutRateLimits: production defaults, local-mock defaults and overrides', () => {
  assertEquals(checkoutRateLimits(env({ PAYFAST_MODE: 'live', SUPABASE_URL: 'https://p.supabase.co' })), DEFAULT_CHECKOUT_LIMITS);
  assertEquals(checkoutRateLimits(env({ PAYFAST_MODE: 'mock', SUPABASE_URL: 'https://p.supabase.co' })), DEFAULT_CHECKOUT_LIMITS,
    'mock mode against a hosted project gets the strict defaults');
  assertEquals(checkoutRateLimits(env({ PAYFAST_MODE: 'mock', SUPABASE_URL: 'http://127.0.0.1:54321' })), LOCAL_MOCK_CHECKOUT_LIMITS);
  assertEquals(
    checkoutRateLimits(env({ PAYFAST_MODE: 'live', SUPABASE_URL: 'https://p.supabase.co', CHECKOUT_LIMIT_PER_IP: '3', CHECKOUT_LIMIT_PER_EMAIL: '2' })),
    { perIp: 3, perEmail: 2, windowSeconds: 600 },
  );
  assertThrows(() => checkoutRateLimits(env({ CHECKOUT_LIMIT_PER_IP: '0' })));
  assertThrows(() => checkoutRateLimits(env({ CHECKOUT_LIMIT_WINDOW_SECONDS: 'x' })));
});

Deno.test('checkoutBuckets hashes the email (case-insensitive) and the IP; no IP means no IP bucket', async () => {
  const a = await checkoutBuckets('203.0.113.9', 'Audit+X@Example.test ', DEFAULT_CHECKOUT_LIMITS);
  const b = await checkoutBuckets('203.0.113.9', 'audit+x@example.test', DEFAULT_CHECKOUT_LIMITS);
  assertEquals(a, b);
  assertEquals(a.limits, [5, 10]);
  assert(a.buckets[0]!.startsWith('email:') && a.buckets[1]!.startsWith('ip:'));
  assert(!a.buckets.join().includes('example') && !a.buckets.join().includes('203.0'), 'no clear-text personal data');
  const noIp = await checkoutBuckets(null, 'audit+x@example.test', DEFAULT_CHECKOUT_LIMITS);
  assertEquals(noIp.buckets, [a.buckets[0]!]);
});

Deno.test('takeCheckoutSlot passes buckets to the RPC and maps its answer', async () => {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  let answer = true;
  const db = {
    rpc(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args });
      return Promise.resolve({ data: answer, error: null });
    },
  } as unknown as SupabaseClient;
  assertEquals(await takeCheckoutSlot(db, '203.0.113.9', 'a@example.test', DEFAULT_CHECKOUT_LIMITS), true);
  answer = false;
  assertEquals(await takeCheckoutSlot(db, '203.0.113.9', 'a@example.test', DEFAULT_CHECKOUT_LIMITS), false);
  assertEquals(calls[0]!.fn, 'take_checkout_slot');
  assertEquals(calls[0]!.args.p_window_seconds, 600);
  assertEquals((calls[0]!.args.p_limits as number[]), [5, 10]);
});
