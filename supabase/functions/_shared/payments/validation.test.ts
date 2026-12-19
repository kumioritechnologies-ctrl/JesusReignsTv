import { assertEquals, assertThrows } from 'jsr:@std/assert@1';
import { pastOrTodayDate, validateCheckoutRequest, ValidationError } from './validation.ts';

const limits = { minCents: 1000, maxCents: 50_000_000 };
const ok = {
  amount_cents: 25000,
  currency: 'ZAR',
  frequency: 'monthly',
  category_id: 'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA',
  donor: { first_name: ' Thandi ', last_name: 'Nkosi', email: ' Thandi@Example.com ', phone: '', country: 'South Africa' },
  display_publicly: false,
  receive_updates: true,
  user_id: 'ignored',
  status: 'paid',
};

Deno.test('valid checkout input is normalised and unknown keys dropped', () => {
  const r = validateCheckoutRequest(ok, limits);
  assertEquals(r, {
    amount_cents: 25000,
    currency: 'ZAR',
    frequency: 'monthly',
    category_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    project_id: null,
    donor: { first_name: 'Thandi', last_name: 'Nkosi', email: 'thandi@example.com', phone: null, country: 'South Africa' },
    display_publicly: false,
    receive_updates: true,
  });
});

Deno.test('amount must be an integer number of cents within limits', () => {
  for (const amount_cents of [250.5, '25000', 999, 50_000_001, -100, 0, NaN, Infinity, null, 2 ** 60]) {
    assertThrows(() => validateCheckoutRequest({ ...ok, amount_cents }, limits), ValidationError);
  }
  assertEquals(validateCheckoutRequest({ ...ok, amount_cents: 1000 }, limits).amount_cents, 1000);
  assertEquals(validateCheckoutRequest({ ...ok, amount_cents: 50_000_000 }, limits).amount_cents, 50_000_000);
});

Deno.test('currency, frequency, ids, donor and booleans are enforced', () => {
  assertThrows(() => validateCheckoutRequest({ ...ok, currency: 'USD' }, limits), ValidationError);
  assertThrows(() => validateCheckoutRequest({ ...ok, frequency: 'weekly' }, limits), ValidationError);
  assertThrows(() => validateCheckoutRequest({ ...ok, category_id: "1' or 1=1" }, limits), ValidationError);
  assertThrows(() => validateCheckoutRequest({ ...ok, project_id: 'nope' }, limits), ValidationError);
  assertThrows(() => validateCheckoutRequest({ ...ok, donor: { ...ok.donor, email: 'not-an-email' } }, limits), ValidationError);
  assertThrows(() => validateCheckoutRequest({ ...ok, donor: { ...ok.donor, first_name: '  ' } }, limits), ValidationError);
  assertThrows(() => validateCheckoutRequest({ ...ok, donor: { ...ok.donor, phone: 'call me' } }, limits), ValidationError);
  assertThrows(() => validateCheckoutRequest({ ...ok, donor: 'x' }, limits), ValidationError);
  assertThrows(() => validateCheckoutRequest({ ...ok, display_publicly: 'yes' }, limits), ValidationError);
  assertEquals(validateCheckoutRequest({ ...ok, currency: undefined }, limits).currency, 'ZAR');
});

Deno.test('pastOrTodayDate rejects future, impossible and malformed dates', () => {
  assertEquals(pastOrTodayDate('2026-12-18', 'd', '2026-12-18'), '2026-12-18');
  assertThrows(() => pastOrTodayDate('2026-12-19', 'd', '2026-12-18'), ValidationError);
  assertThrows(() => pastOrTodayDate('2026-02-30', 'd', '2026-12-18'), ValidationError);
  assertThrows(() => pastOrTodayDate('18/12/2026', 'd', '2026-12-18'), ValidationError);
});
