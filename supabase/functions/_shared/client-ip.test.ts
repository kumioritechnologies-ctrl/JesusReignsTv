// deno test supabase/functions/_shared/client-ip.test.ts
import { assertEquals } from 'jsr:@std/assert@1';
import { clientIp, normaliseIp } from './client-ip.ts';

const PAYFAST_IP = '41.74.179.194';
const ATTACKER = '203.0.113.9';
const h = (init: Record<string, string>) => new Headers(init);

Deno.test('clientIp ignores a spoofed left-most x-forwarded-for entry (audit sec-app-itn-xff-spoofable)', () => {
  // The attacker sends x-forwarded-for: <PayFast IP>; the platform proxy appends the real peer.
  const headers = h({ 'x-forwarded-for': `${PAYFAST_IP}, ${ATTACKER}` });
  assertEquals(clientIp(headers, { trustedHops: 0 }), ATTACKER);
});

Deno.test('clientIp skips the configured number of trusted proxy hops from the right', () => {
  const headers = h({ 'x-forwarded-for': `${PAYFAST_IP}, ${ATTACKER}, 10.0.0.5` });
  assertEquals(clientIp(headers, { trustedHops: 1 }), ATTACKER);
  assertEquals(clientIp(h({ 'x-forwarded-for': ATTACKER }), { trustedHops: 1 }), null, 'too few entries fails closed');
});

Deno.test('clientIp uses only the configured platform header when set', () => {
  const headers = h({ 'x-forwarded-for': PAYFAST_IP, 'cf-connecting-ip': ATTACKER });
  assertEquals(clientIp(headers, { header: 'cf-connecting-ip' }), ATTACKER);
  assertEquals(clientIp(h({ 'x-forwarded-for': PAYFAST_IP }), { header: 'cf-connecting-ip' }), null);
});

Deno.test('clientIp falls back to x-real-ip only when there is no x-forwarded-for', () => {
  assertEquals(clientIp(h({ 'x-real-ip': '172.18.0.1' }), {}), '172.18.0.1');
  assertEquals(clientIp(h({}), {}), null);
});

Deno.test('normaliseIp strips ports and rejects non-addresses', () => {
  assertEquals(normaliseIp('41.74.179.194:443'), PAYFAST_IP);
  assertEquals(normaliseIp('[2001:DB8::1]:443'), '2001:db8::1');
  assertEquals(normaliseIp('unknown'), null);
  assertEquals(normaliseIp('evil.example'), null);
  assertEquals(normaliseIp(''), null);
});
