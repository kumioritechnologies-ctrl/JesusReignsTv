// deno test supabase/functions/_shared/payments/
// Signature vectors below were computed independently with PHP's urlencode() + md5() (PayFast's reference
// implementation language) and cross-checked with Python; they are not produced by the code under test.
import { assert, assertEquals, assertRejects } from 'jsr:@std/assert@1';
import type { PayFastConfig } from './config.ts';
import { FIELD_ORDER_KEY, redactedPayload, secretPayloadFields, storablePayload, storedPairs, withStoredSecrets } from './stored.ts';
import { centsToDecimal, decimalToCents, phpUrlEncode } from './encoding.ts';
import {
  apiSignature,
  buildPayFastFields,
  checkoutParamString,
  checkoutSignature,
  itnSignature,
  PayFastProvider,
  payfastTimestamp,
} from './payfast.ts';

const PASS = 'jt7NOE43FZPn';
const REF = '6f0c0c1e-4d1a-4f55-9a7a-1f7a6d6f7e21';

const CHECKOUT_VECTOR: Record<string, string> = {
  merchant_id: '10000100',
  merchant_key: '46f0cd694581a',
  return_url: `https://example.org/give/return?ref=${REF}`,
  cancel_url: `https://example.org/give/cancelled?ref=${REF}`,
  notify_url: 'https://proj.supabase.co/functions/v1/payfast-itn',
  name_first: 'Thandi',
  name_last: "O'Neil-Nkosi",
  email_address: 'thandi+test@example.com',
  m_payment_id: REF,
  amount: '250.00',
  item_name: 'Jesus Reigns TV - Media & Broadcast Partner',
  item_description: 'Monthly partnership',
  custom_str1: 'monthly',
  custom_str2: '0b7c6f1e-2a3d-4e5f-8a9b-0c1d2e3f4a5b',
  subscription_type: '1',
  recurring_amount: '250.00',
  frequency: '3',
  cycles: '0',
};

const ITN_VECTOR: Array<[string, string]> = [
  ['m_payment_id', REF], ['pf_payment_id', '1089250'], ['payment_status', 'COMPLETE'],
  ['item_name', 'Jesus Reigns TV - Media & Broadcast Partner'], ['item_description', 'Monthly partnership'],
  ['amount_gross', '250.00'], ['amount_fee', '-9.95'], ['amount_net', '240.05'],
  ['custom_str1', 'monthly'], ['custom_str2', ''], ['custom_str3', ''], ['custom_str4', ''], ['custom_str5', ''],
  ['custom_int1', ''], ['custom_int2', ''], ['custom_int3', ''], ['custom_int4', ''], ['custom_int5', ''],
  ['name_first', 'Thandi'], ['name_last', "O'Neil-Nkosi"], ['email_address', 'thandi+test@example.com'],
  ['merchant_id', '10000100'], ['token', 'dc0521d3-55fe-269b-fa00-b647310d760f'], ['billing_date', '2026-12-18'],
];
const ITN_SIGNATURE = 'c27a27bb9223945bc7df5254c160efd0';

const cfg: PayFastConfig = {
  mode: 'sandbox',
  merchantId: '10000100',
  merchantKey: '46f0cd694581a',
  passphrase: PASS,
  processUrl: 'https://sandbox.payfast.co.za/eng/process',
  validateUrl: 'https://sandbox.payfast.co.za/eng/query/validate',
  apiUrl: 'https://api.payfast.co.za',
  sourceHosts: ['sandbox.payfast.co.za'],
  allowedSourceIps: [],
  skipSourceCheck: false,
  validateTimeoutMs: 5_000,
};

function body(pairs: Array<[string, string]>) {
  return pairs.map(([k, v]) => `${k}=${phpUrlEncode(v)}`).join('&');
}

function provider(opts: { validate?: string; ips?: string[]; fetchLog?: Array<{ url: string; init?: RequestInit }> } = {}) {
  return new PayFastProvider(cfg, {
    fetch: (input, init) => {
      opts.fetchLog?.push({ url: String(input), init });
      return Promise.resolve(new Response(opts.validate ?? 'VALID'));
    },
    resolveIps: () => Promise.resolve(opts.ips ?? ['41.74.179.194']),
  });
}

Deno.test('phpUrlEncode matches PHP urlencode', () => {
  assertEquals(phpUrlEncode("a b~!*'()é&=+/"), 'a+b%7E%21%2A%27%28%29%C3%A9%26%3D%2B%2F');
  assertEquals(phpUrlEncode('A-z_0.9'), 'A-z_0.9');
});

Deno.test('cents <-> decimal is exact', () => {
  assertEquals(centsToDecimal(25000), '250.00');
  assertEquals(centsToDecimal(5), '0.05');
  assertEquals(centsToDecimal(100001), '1000.01');
  assertEquals(decimalToCents('250.00'), 25000);
  assertEquals(decimalToCents('250.5'), 25050);
  assertEquals(decimalToCents('250'), 25000);
  assertEquals(decimalToCents('-9.95'), -995);
  assertEquals(decimalToCents('0.29'), 29); // 0.29 * 100 = 28.999… in floating point
  assertEquals(decimalToCents('1e3'), null);
  assertEquals(decimalToCents('250.001'), null);
  assertEquals(decimalToCents(''), null);
  assertEquals(decimalToCents(undefined), null);
});

Deno.test('checkout signature matches the PHP reference vector', async () => {
  assertEquals(await checkoutSignature(CHECKOUT_VECTOR, PASS), 'fa794404beb6324c766e0996aff0ad82');
  assertEquals(await checkoutSignature(CHECKOUT_VECTOR, ''), 'ff0c2c17959f8c9bc00bdc675779af52');
});

Deno.test('checkout param string: documented order, empties dropped, values trimmed, unknown keys refused', () => {
  const s = checkoutParamString({ amount: ' 10.00 ', merchant_id: '1', name_first: '', m_payment_id: 'x' });
  assertEquals(s, 'merchant_id=1&m_payment_id=x&amount=10.00');
  let threw = false;
  try {
    checkoutParamString({ evil: '1' });
  } catch {
    threw = true;
  }
  assert(threw);
});

Deno.test('buildPayFastFields reproduces the vector and posts exactly what it signs', async () => {
  const f = await buildPayFastFields(cfg, {
    reference: REF,
    subscriptionId: '0b7c6f1e-2a3d-4e5f-8a9b-0c1d2e3f4a5b',
    amountCents: 25000,
    currency: 'ZAR',
    frequency: 'monthly',
    itemName: 'Jesus Reigns TV - Media & Broadcast Partner',
    itemDescription: 'Monthly partnership',
    donor: { firstName: 'Thandi', lastName: "O'Neil-Nkosi", email: 'thandi+test@example.com' },
    returnUrl: CHECKOUT_VECTOR.return_url!,
    cancelUrl: CHECKOUT_VECTOR.cancel_url!,
    notifyUrl: CHECKOUT_VECTOR.notify_url!,
  });
  assertEquals(f.signature, 'fa794404beb6324c766e0996aff0ad82');
  const { signature: _s, ...rest } = f;
  assertEquals(rest, CHECKOUT_VECTOR);
  assertEquals(Object.keys(f).at(-1), 'signature');
});

Deno.test('once-off checkout has no subscription fields; annual uses frequency 6', async () => {
  const base = {
    reference: REF, subscriptionId: null, amountCents: 1000, currency: 'ZAR', itemName: 'x', itemDescription: 'y',
    donor: { firstName: 'A', lastName: 'B', email: 'a@b.co' }, returnUrl: 'https://r', cancelUrl: 'https://c', notifyUrl: 'https://n',
  };
  const once = await buildPayFastFields(cfg, { ...base, frequency: 'once' });
  assertEquals(once.subscription_type, undefined);
  assertEquals(once.amount, '10.00');
  const annual = await buildPayFastFields(cfg, { ...base, frequency: 'annual' });
  assertEquals(annual.frequency, '6');
  assertEquals(annual.recurring_amount, '10.00');
  assertEquals(annual.cycles, '0');
});

Deno.test('ITN signature matches the PHP reference vector (empty fields included)', async () => {
  assertEquals(await itnSignature(ITN_VECTOR, PASS), ITN_SIGNATURE);
});

Deno.test('API signature matches the reference vector', async () => {
  assertEquals(
    await apiSignature({ 'merchant-id': '10000100', version: 'v1', timestamp: '2026-12-18T16:05:09+02:00' }, PASS),
    '2fc0f42c69cebea5d1d8431c532eda65',
  );
  assertEquals(payfastTimestamp(new Date('2026-12-18T14:05:09Z')), '2026-12-18T16:05:09+02:00');
});

Deno.test('verifyNotification accepts a correctly signed ITN from a PayFast IP', async () => {
  const r = await provider().verifyNotification({
    body: body([...ITN_VECTOR, ['signature', ITN_SIGNATURE]]),
    contentType: 'application/x-www-form-urlencoded',
    sourceIp: '41.74.179.194',
  });
  assert(r.ok);
  if (!r.ok) return;
  assertEquals(r.notification.eventId, 'pf:1089250:COMPLETE');
  assertEquals(r.notification.status, 'paid');
  assertEquals(r.notification.amountCents, 25000);
  assertEquals(r.notification.feeCents, -995);
  assertEquals(r.notification.netCents, 24005);
  assertEquals(r.notification.subscriptionToken, 'dc0521d3-55fe-269b-fa00-b647310d760f');
  assertEquals(r.notification.reference, REF);
});

Deno.test('verifyNotification rejects a wrong signature', async () => {
  const r = await provider().verifyNotification({
    body: body([...ITN_VECTOR, ['signature', ITN_SIGNATURE.replace(/^c/, 'd')]]),
    contentType: '',
    sourceIp: '41.74.179.194',
  });
  assertEquals(r.ok ? 'ok' : r.stage, 'signature');
});

Deno.test('verifyNotification rejects a tampered amount (signature no longer matches)', async () => {
  const tampered = ITN_VECTOR.map(([k, v]) => [k, k === 'amount_gross' ? '2.50' : v] as [string, string]);
  const r = await provider().verifyNotification({ body: body([...tampered, ['signature', ITN_SIGNATURE]]), contentType: '', sourceIp: '41.74.179.194' });
  assertEquals(r.ok ? 'ok' : r.stage, 'signature');
});

Deno.test('verifyNotification rejects a missing signature, a foreign source, and another merchant', async () => {
  const noSig = await provider().verifyNotification({ body: body(ITN_VECTOR), contentType: '', sourceIp: '41.74.179.194' });
  assertEquals(noSig.ok ? 'ok' : noSig.stage, 'signature');

  const foreign = await provider().verifyNotification({ body: body([...ITN_VECTOR, ['signature', ITN_SIGNATURE]]), contentType: '', sourceIp: '203.0.113.9' });
  assertEquals(foreign.ok ? 'ok' : foreign.stage, 'source');
  const unknownIp = await provider().verifyNotification({ body: body([...ITN_VECTOR, ['signature', ITN_SIGNATURE]]), contentType: '', sourceIp: null });
  assertEquals(unknownIp.ok ? 'ok' : unknownIp.stage, 'source');

  const other = ITN_VECTOR.map(([k, v]) => [k, k === 'merchant_id' ? '99999' : v] as [string, string]);
  const r = await provider().verifyNotification({
    body: body([...other, ['signature', await itnSignature(other, PASS)]]),
    contentType: '',
    sourceIp: '41.74.179.194',
  });
  assertEquals(r.ok ? 'ok' : r.stage, 'merchant');
});

Deno.test('confirmNotification posts the param string (without signature) and requires VALID', async () => {
  const log: Array<{ url: string; init?: RequestInit }> = [];
  const p = provider({ fetchLog: log });
  const r = await p.verifyNotification({ body: body([...ITN_VECTOR, ['signature', ITN_SIGNATURE]]), contentType: '', sourceIp: '41.74.179.194' });
  assert(r.ok);
  if (!r.ok) return;
  assertEquals(await p.confirmNotification(r.notification), { ok: true });
  assertEquals(log[0]!.url, cfg.validateUrl);
  assertEquals(String(log[0]!.init!.body), body(ITN_VECTOR));

  const bad = provider({ validate: 'INVALID' });
  assertEquals((await bad.confirmNotification(r.notification)).ok, false);
});

Deno.test('cancelSubscription sends signed headers to the API and surfaces failures', async () => {
  const log: Array<{ url: string; init?: RequestInit }> = [];
  const ok = new PayFastProvider(cfg, {
    fetch: (input, init) => {
      log.push({ url: String(input), init });
      return Promise.resolve(new Response(JSON.stringify({ code: 200, status: 'success', data: { response: true } })));
    },
    resolveIps: () => Promise.resolve([]),
  });
  await ok.cancelSubscription('dc0521d3-55fe-269b-fa00-b647310d760f');
  assertEquals(log[0]!.url, 'https://api.payfast.co.za/subscriptions/dc0521d3-55fe-269b-fa00-b647310d760f/cancel?testing=true');
  const h = log[0]!.init!.headers as Record<string, string>;
  assertEquals(h['merchant-id'], '10000100');
  assertEquals(h.signature, await apiSignature({ 'merchant-id': h['merchant-id']!, version: h.version!, timestamp: h.timestamp! }, PASS));

  const failing = new PayFastProvider(cfg, {
    fetch: () => Promise.resolve(new Response(JSON.stringify({ code: 400, status: 'failed', data: { message: 'nope' } }), { status: 400 })),
    resolveIps: () => Promise.resolve([]),
  });
  await assertRejects(() => failing.cancelSubscription('dc0521d3-55fe-269b-fa00-b647310d760f'));
  await assertRejects(() => failing.cancelSubscription('../../etc'));
});

Deno.test('a stored notification round-trips: same order, same signature, same event; tampering is refused', async () => {
  const p = provider();
  const pairs: Array<[string, string]> = [...ITN_VECTOR, ['signature', ITN_SIGNATURE]];
  const r = await p.verifyNotification({ body: body(pairs), contentType: '', sourceIp: '41.74.179.194' });
  assert(r.ok);
  if (!r.ok) return;
  // jsonb does not keep key order: simulate it by sorting the keys.
  const stored = storablePayload(r.notification.raw);
  const shuffled = Object.fromEntries(Object.entries(stored).sort(([a], [b]) => a.localeCompare(b)));
  assertEquals(storedPairs(shuffled), pairs);
  const again = await p.notificationFromStored(shuffled);
  assertEquals(again?.eventId, r.notification.eventId);
  assertEquals(again?.amountCents, r.notification.amountCents);

  assertEquals(await p.notificationFromStored({ ...shuffled, amount_gross: '1.00' }), null);
  assertEquals(await p.notificationFromStored(r.notification.raw), null); // no recorded order
  assertEquals(await p.notificationFromStored({ ...shuffled, [FIELD_ORDER_KEY]: 'm_payment_id,../x' }), null);
});

Deno.test('stored secrets: the finance-readable payload has no token or signature; re-verification merges them back', async () => {
  const p = provider();
  const pairs: Array<[string, string]> = [...ITN_VECTOR, ['signature', ITN_SIGNATURE]];
  const r = await p.verifyNotification({ body: body(pairs), contentType: '', sourceIp: '41.74.179.194' });
  assert(r.ok);
  if (!r.ok) return;
  const stored = storablePayload(r.notification.raw);
  // What the database keeps (trigger payment_events_redact): payload without secrets + payment_event_secrets.fields.
  const readable = redactedPayload(stored);
  const secrets = JSON.parse(JSON.stringify(secretPayloadFields(stored)));
  assertEquals(Object.keys(secrets).sort(), ['signature', 'token']);
  assertEquals('token' in readable || 'signature' in readable, false);
  assertEquals(JSON.stringify(readable).includes('dc0521d3-55fe-269b-fa00-b647310d760f'), false);
  assertEquals(readable[FIELD_ORDER_KEY], stored[FIELD_ORDER_KEY]);
  // Without the secrets the event cannot be re-verified; with them it round-trips exactly.
  assertEquals(await p.notificationFromStored(readable), null);
  const again = await p.notificationFromStored(withStoredSecrets(readable, secrets));
  assertEquals(again?.eventId, r.notification.eventId);
  assertEquals(again?.subscriptionToken, 'dc0521d3-55fe-269b-fa00-b647310d760f');
  // Only the secret keys are merged: a secrets row cannot override other fields.
  const merged = withStoredSecrets(readable, { ...secrets, amount_gross: '1.00' });
  assertEquals(merged.amount_gross, readable.amount_gross);
  assertEquals(withStoredSecrets(readable, null), readable);
});

Deno.test('confirmNotification: a timeout or network error is "not confirmed", never an exception', async () => {
  const r = await provider().verifyNotification({ body: body([...ITN_VECTOR, ['signature', ITN_SIGNATURE]]), contentType: '', sourceIp: '41.74.179.194' });
  assert(r.ok);
  if (!r.ok) return;
  const slow = new PayFastProvider({ ...cfg, validateTimeoutMs: 1_000 }, {
    fetch: (_i, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('The signal has been aborted', 'TimeoutError')));
      }),
    resolveIps: () => Promise.resolve([]),
  });
  const started = Date.now();
  const res = await slow.confirmNotification(r.notification);
  assertEquals(res.ok, false);
  assert(Date.now() - started < 3_000, 'validate timeout must be the configured one');
  const down = new PayFastProvider(cfg, { fetch: () => Promise.reject(new TypeError('connection refused')), resolveIps: () => Promise.resolve([]) });
  assertEquals((await down.confirmNotification(r.notification)).ok, false);
  const http500 = new PayFastProvider(cfg, { fetch: () => Promise.resolve(new Response('oops', { status: 500 })), resolveIps: () => Promise.resolve([]) });
  assertEquals((await http500.confirmNotification(r.notification)).ok, false);
});
