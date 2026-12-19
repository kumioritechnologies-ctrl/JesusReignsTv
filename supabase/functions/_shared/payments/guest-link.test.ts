import { assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { guestCancelLink, guestLinkSecret, signGuestCancelToken, verifyGuestCancelToken } from './guest-link.ts';

const SECRET = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const SUB = '22222222-2222-4222-8222-222222222222';
const NOW = new Date('2026-12-20T10:00:00Z');
const LATER = new Date('2027-01-20T10:00:00Z');

Deno.test('a signed token verifies and names only the subscription and its expiry', async () => {
  const t = await signGuestCancelToken(SUB, LATER, SECRET);
  assertEquals(t.split('.').slice(0, 3), ['v1', SUB, String(LATER.getTime() / 1000)]);
  assertEquals(await verifyGuestCancelToken(t, SECRET, NOW), { ok: true, subscriptionId: SUB, expiresAt: LATER });
  assertEquals(/@|amount|name|email/i.test(t), false);
});

Deno.test('a token signed with another secret is refused', async () => {
  const t = await signGuestCancelToken(SUB, LATER, OTHER);
  assertEquals(await verifyGuestCancelToken(t, SECRET, NOW), { ok: false, reason: 'bad_signature' });
});

Deno.test('changing the subscription, the expiry or the signature breaks the token', async () => {
  const t = await signGuestCancelToken(SUB, LATER, SECRET);
  const [v, id, exp, mac] = t.split('.') as [string, string, string, string];
  const otherSub = '33333333-3333-4333-8333-333333333333';
  assertEquals((await verifyGuestCancelToken([v, otherSub, exp, mac].join('.'), SECRET, NOW)).ok, false);
  assertEquals(await verifyGuestCancelToken([v, id, String(Number(exp) + 86400), mac].join('.'), SECRET, NOW), { ok: false, reason: 'bad_signature' });
  const flipped = mac.slice(0, -2) + (mac.endsWith('AA') ? 'BB' : 'AA');
  assertEquals((await verifyGuestCancelToken([v, id, exp, flipped].join('.'), SECRET, NOW)).ok, false);
});

Deno.test('an expired token is refused, and only a genuine one is ever called expired', async () => {
  const t = await signGuestCancelToken(SUB, NOW, SECRET);
  assertEquals(await verifyGuestCancelToken(t, SECRET, NOW), { ok: false, reason: 'expired' });
  assertEquals(await verifyGuestCancelToken(t, SECRET, new Date(NOW.getTime() - 1000)), { ok: true, subscriptionId: SUB, expiresAt: NOW });
  const forgedExpired = await signGuestCancelToken(SUB, NOW, OTHER);
  assertEquals(await verifyGuestCancelToken(forgedExpired, SECRET, LATER), { ok: false, reason: 'bad_signature' });
});

Deno.test('malformed tokens are refused without throwing', async () => {
  const good = await signGuestCancelToken(SUB, LATER, SECRET);
  const cases: unknown[] = [
    undefined, null, 42, {}, '', 'x', 'v1', 'v1...', `v2${good.slice(2)}`, `${good}.extra`, good.replace(SUB, 'not-a-uuid'),
    good.replace(/\.\d+\./, '.-5.'), good.replace(/\.\d+\./, '.1e9.'), `${good.slice(0, -4)}!!!!`, good.slice(0, -10), 'a'.repeat(5000),
    '__proto__.constructor.prototype.x',
  ];
  for (const c of cases) assertEquals(await verifyGuestCancelToken(c, SECRET, NOW), { ok: false, reason: 'malformed' });
});

Deno.test('signing refuses a short secret and a non-uuid id', async () => {
  await assertRejects(() => signGuestCancelToken(SUB, LATER, 'short'));
  await assertRejects(() => signGuestCancelToken('1 or 1=1', LATER, SECRET));
});

Deno.test('the secret must be configured and at least 32 characters', () => {
  assertEquals(guestLinkSecret(() => undefined), null);
  assertEquals(guestLinkSecret(() => 'too-short'), null);
  assertEquals(guestLinkSecret(() => ` ${SECRET} `), SECRET);
});

Deno.test('a link is offered only for a live gift without an account, and only when configured', async () => {
  const sub = { id: SUB, user_id: null, status: 'active' as const, frequency: 'monthly' as const };
  const link = await guestCancelLink(sub, 'https://jesusreigns.example/', { now: NOW, secret: SECRET });
  assertEquals(link!.url.startsWith('https://jesusreigns.example/give/manage#token=v1.'), true);
  // The token is in the fragment: nothing secret is in the part of the URL a browser sends to a server.
  const u = new URL(link!.url);
  assertEquals([u.pathname, u.search], ['/give/manage', '']);
  assertEquals(link!.expiresAt, new Date(NOW.getTime() + 46 * 86400_000).toISOString());
  const verified = await verifyGuestCancelToken(u.hash.replace('#token=', ''), SECRET, NOW);
  assertEquals(verified.ok && verified.subscriptionId, SUB);

  const annual = await guestCancelLink({ ...sub, frequency: 'annual' }, 'https://jesusreigns.example', { now: NOW, secret: SECRET });
  assertEquals(annual!.expiresAt, new Date(NOW.getTime() + 380 * 86400_000).toISOString());

  assertEquals(await guestCancelLink({ ...sub, user_id: '11111111-1111-4111-8111-111111111111' }, 'https://x.example', { now: NOW, secret: SECRET }), null);
  assertEquals(await guestCancelLink({ ...sub, status: 'cancelled' }, 'https://x.example', { now: NOW, secret: SECRET }), null);
  assertEquals(await guestCancelLink(sub, 'https://x.example', { now: NOW, secret: null }), null);
});
