import { assertEquals } from 'jsr:@std/assert@1';
import { addBillingPeriod, type DonationState, planNotification, type PlanState, type SubscriptionState, todaySast } from './plan.ts';
import type { VerifiedNotification } from './provider.ts';

const REF = '11111111-1111-4111-8111-111111111111';
const SUB = '22222222-2222-4222-8222-222222222222';

function n(over: Partial<VerifiedNotification> = {}): VerifiedNotification {
  return {
    provider: 'payfast',
    eventId: 'pf:100:COMPLETE',
    eventType: 'payfast.complete',
    reference: REF,
    providerPaymentId: '100',
    status: 'paid',
    amountCents: 25000,
    feeCents: -995,
    netCents: 24005,
    currency: 'ZAR',
    subscriptionToken: null,
    providerStatus: 'COMPLETE',
    raw: {},
    ...over,
  };
}
function don(over: Partial<DonationState> = {}): DonationState {
  return {
    id: REF, status: 'pending', amount_cents: 25000, currency: 'ZAR', frequency: 'once', provider: 'payfast',
    provider_payment_id: null, subscription_id: null, ...over,
  };
}
function sub(over: Partial<SubscriptionState> = {}): SubscriptionState {
  return { id: SUB, status: 'pending', amount_cents: 25000, currency: 'ZAR', frequency: 'monthly', failure_count: 0, cancel_requested_at: null, ...over };
}
const st = (donation: DonationState | null, subscription: SubscriptionState | null = null, chargeRow: DonationState | null = null): PlanState => ({
  donation, subscription, chargeRow,
});

Deno.test('unknown reference is rejected', () => {
  assertEquals(planNotification(n(), st(null)).kind, 'reject');
});

Deno.test('once-off: COMPLETE marks pending paid', () => {
  const p = planNotification(n(), st(don()));
  assertEquals(p, { kind: 'update_donation', donationId: REF, from: 'pending', to: 'paid', recurringCharge: false, subscription: null });
});

Deno.test('once-off: FAILED marks pending failed; later COMPLETE (new pf id) may still pay it', () => {
  assertEquals(planNotification(n({ status: 'failed', providerStatus: 'FAILED' }), st(don())).kind, 'update_donation');
  const p = planNotification(n({ providerPaymentId: '101' }), st(don({ status: 'failed', provider_payment_id: '100' })));
  assertEquals(p.kind === 'update_donation' && p.from, 'failed');
});

Deno.test('amount mismatch is rejected (first charge, known charge and recurring charge)', () => {
  const p1 = planNotification(n({ amountCents: 250 }), st(don()));
  assertEquals(p1.kind === 'reject' && p1.reason.startsWith('amount_mismatch'), true);
  const p2 = planNotification(n({ amountCents: 250 }), st(don({ status: 'pending' }), null, don({ provider_payment_id: '100' })));
  assertEquals(p2.kind === 'reject' && p2.reason.startsWith('amount_mismatch'), true);
  const p3 = planNotification(
    n({ providerPaymentId: '200', amountCents: 99 }),
    st(don({ status: 'paid', provider_payment_id: '100', subscription_id: SUB, frequency: 'monthly' }), sub({ status: 'active' })),
  );
  assertEquals(p3.kind === 'reject' && p3.reason.startsWith('amount_mismatch'), true);
  assertEquals(planNotification(n({ amountCents: null }), st(don())).kind, 'reject');
});

Deno.test('currency / provider mismatch is rejected', () => {
  assertEquals(planNotification(n(), st(don({ currency: 'USD' }))).kind, 'reject');
  assertEquals(planNotification(n(), st(don({ provider: 'eft' }))).kind, 'reject');
});

Deno.test('replay / duplicate of an applied charge is a no-op, never a second payment', () => {
  const paid = don({ status: 'paid', provider_payment_id: '100' });
  assertEquals(planNotification(n(), st(paid, null, paid)).kind, 'noop');
  const refunded = don({ status: 'refunded', provider_payment_id: '100' });
  assertEquals(planNotification(n(), st(refunded, null, refunded)).kind, 'noop');
});

Deno.test('out-of-order FAILED after COMPLETE for the same charge is rejected (paid never goes back)', () => {
  const paid = don({ status: 'paid', provider_payment_id: '100' });
  const p = planNotification(n({ status: 'failed', providerStatus: 'FAILED', eventId: 'pf:100:FAILED' }), st(paid, null, paid));
  assertEquals(p.kind === 'reject' && p.reason.startsWith('stale_or_out_of_order'), true);
});

Deno.test('a second payment against a once-off reference is not booked automatically', () => {
  const p = planNotification(n({ providerPaymentId: '999' }), st(don({ status: 'paid', provider_payment_id: '100' })));
  assertEquals(p.kind === 'reject' && p.reason.startsWith('unexpected_payment'), true);
});

Deno.test('payment id belonging to an unrelated donation is rejected', () => {
  const other = don({ id: '33333333-3333-4333-8333-333333333333', status: 'paid', provider_payment_id: '100' });
  assertEquals(planNotification(n(), st(don(), null, other)).kind, 'reject');
});

Deno.test('subscription: first COMPLETE activates and stores token', () => {
  const p = planNotification(
    n({ subscriptionToken: 'tok-1234-5678' }),
    st(don({ subscription_id: SUB, frequency: 'monthly' }), sub()),
  );
  assertEquals(p, {
    kind: 'update_donation', donationId: REF, from: 'pending', to: 'paid', recurringCharge: false,
    subscription: { kind: 'activate_or_renew', firstPayment: true, storeToken: true, cancelAtGateway: false },
  });
});

Deno.test('subscription: follow-up COMPLETE inserts a new charge row', () => {
  const p = planNotification(
    n({ providerPaymentId: '200', eventId: 'pf:200:COMPLETE', subscriptionToken: 'tok-1234-5678' }),
    st(don({ status: 'paid', provider_payment_id: '100', subscription_id: SUB, frequency: 'monthly' }), sub({ status: 'active' })),
  );
  assertEquals(p, {
    kind: 'insert_charge', to: 'paid', amountCents: 25000,
    subscription: { kind: 'activate_or_renew', firstPayment: false, storeToken: true, cancelAtGateway: false },
  });
});

Deno.test('subscription: follow-up FAILED inserts a failed charge; its later COMPLETE pays that row', () => {
  const first = don({ status: 'paid', provider_payment_id: '100', subscription_id: SUB, frequency: 'monthly' });
  const p = planNotification(n({ providerPaymentId: '300', status: 'failed', providerStatus: 'FAILED' }), st(first, sub({ status: 'active' })));
  assertEquals(p, { kind: 'insert_charge', to: 'failed', amountCents: 25000, subscription: { kind: 'payment_failed', firstPayment: false } });
  const failedRow = don({ id: '44444444-4444-4444-8444-444444444444', status: 'failed', provider_payment_id: '300', subscription_id: SUB, frequency: 'monthly' });
  const p2 = planNotification(n({ providerPaymentId: '300' }), st(first, sub({ status: 'past_due' }), failedRow));
  assertEquals(p2.kind === 'update_donation' && p2.recurringCharge && p2.from === 'failed', true);
});

Deno.test('subscription: recurring charge uses the subscription amount, not the first donation', () => {
  const p = planNotification(
    n({ providerPaymentId: '201', amountCents: 30000 }),
    st(don({ status: 'paid', provider_payment_id: '100', subscription_id: SUB, frequency: 'monthly' }), sub({ status: 'active', amount_cents: 30000 })),
  );
  assertEquals(p.kind, 'insert_charge');
});

Deno.test('subscription: payment after cancellation is booked and the gateway is told to stop', () => {
  const p = planNotification(
    n({ subscriptionToken: 'tok-1234-5678' }),
    st(don({ subscription_id: SUB, frequency: 'monthly' }), sub({ status: 'cancelled', cancel_requested_at: '2026-12-18T10:00:00Z' })),
  );
  assertEquals(p.kind === 'update_donation' && p.subscription?.kind === 'activate_or_renew' && p.subscription.cancelAtGateway, true);
});

Deno.test('CANCELLED notification cancels a subscription once; is rejected for once-off gifts', () => {
  const c = n({ status: 'cancelled', providerStatus: 'CANCELLED', eventId: 'pf:100:CANCELLED' });
  const first = don({ status: 'paid', provider_payment_id: '100', subscription_id: SUB, frequency: 'monthly' });
  assertEquals(planNotification(c, st(first, sub({ status: 'active' }))), { kind: 'cancel_subscription', subscriptionId: SUB });
  assertEquals(planNotification(c, st(first, sub({ status: 'cancelled' }))).kind, 'noop');
  assertEquals(planNotification(c, st(don())).kind, 'reject');
});

Deno.test('PENDING notification changes nothing', () => {
  assertEquals(planNotification(n({ status: 'pending', providerStatus: 'PENDING' }), st(don())).kind, 'noop');
});

Deno.test('subscription row missing is rejected rather than guessed', () => {
  assertEquals(planNotification(n(), st(don({ subscription_id: SUB }), null)).kind, 'reject');
});

Deno.test('addBillingPeriod clamps month ends and handles leap years', () => {
  assertEquals(addBillingPeriod('2026-12-18', 'monthly'), '2027-01-18');
  assertEquals(addBillingPeriod('2027-01-31', 'monthly'), '2027-02-28');
  assertEquals(addBillingPeriod('2028-01-31', 'monthly'), '2028-02-29');
  assertEquals(addBillingPeriod('2028-02-29', 'annual'), '2029-02-28');
  assertEquals(addBillingPeriod('2026-12-18', 'annual'), '2027-12-18');
});

Deno.test('todaySast uses UTC+2', () => {
  assertEquals(todaySast(new Date('2026-12-18T22:30:00Z')), '2026-12-19');
  assertEquals(todaySast(new Date('2026-12-18T21:59:00Z')), '2026-12-18');
});

Deno.test('retry after a partial failure: a charge already at the reported status re-runs only the follow-up work', () => {
  // Once-off: already paid by an earlier attempt of the same event -> noop that carries the follow-up (receipt, partner).
  const paid = don({ status: 'paid', provider_payment_id: '100' });
  assertEquals(planNotification(n(), st(paid, null, paid)), {
    kind: 'noop',
    note: 'charge already paid',
    alreadyApplied: { donationId: REF, to: 'paid', recurringCharge: false, subscription: null },
  });
  // First charge of a subscription: the activation must be re-run (the subscription may still be pending).
  const first = don({ status: 'paid', provider_payment_id: '100', subscription_id: SUB, frequency: 'monthly' });
  const p = planNotification(n({ subscriptionToken: 'tok-1234-5678' }), st(first, sub({ status: 'pending' }), first));
  assertEquals(p.kind === 'noop' && p.alreadyApplied, {
    donationId: REF, to: 'paid', recurringCharge: false,
    subscription: { kind: 'activate_or_renew', firstPayment: true, storeToken: true, cancelAtGateway: false },
  });
  // A recurring failed charge row already inserted: the failure bookkeeping is re-run (it is counted, not incremented).
  const failedRow = don({ id: '44444444-4444-4444-8444-444444444444', status: 'failed', provider_payment_id: '300', subscription_id: SUB, frequency: 'monthly' });
  const f = planNotification(n({ providerPaymentId: '300', status: 'failed', providerStatus: 'FAILED' }), st(first, sub({ status: 'past_due' }), failedRow));
  assertEquals(f.kind === 'noop' && f.alreadyApplied, {
    donationId: failedRow.id, to: 'failed', recurringCharge: true, subscription: { kind: 'payment_failed', firstPayment: false },
  });
  // A refunded charge is final: nothing is re-run.
  const refunded = don({ status: 'refunded', provider_payment_id: '100' });
  const r = planNotification(n(), st(refunded, null, refunded));
  assertEquals(r.kind === 'noop' && r.alreadyApplied, undefined);
});

// ------------------------------------------------------------------ abandoned gifts (docs/PAYMENTS.md §6.2)

Deno.test('abandoned once-off gift: a late COMPLETE still marks it paid', () => {
  const p = planNotification(n(), st(don({ status: 'cancelled', abandoned: true })));
  assertEquals(p, { kind: 'update_donation', donationId: REF, from: 'cancelled', to: 'paid', recurringCharge: false, subscription: null });
});

Deno.test('a gift cancelled any other way is not revived by a payment', () => {
  const p = planNotification(n(), st(don({ status: 'cancelled' })));
  assertEquals(p.kind === 'reject' && p.reason.startsWith('unexpected_payment'), true);
  const q = planNotification(n(), st(don({ status: 'cancelled', abandoned: false })));
  assertEquals(q.kind, 'reject');
});

Deno.test('abandoned gift: a late FAILED changes nothing; a wrong amount is still rejected', () => {
  const p = planNotification(n({ status: 'failed', providerStatus: 'FAILED' }), st(don({ status: 'cancelled', abandoned: true })));
  assertEquals(p.kind, 'noop');
  assertEquals(p.kind === 'noop' && p.alreadyApplied, undefined);
  const q = planNotification(n({ amountCents: 100 }), st(don({ status: 'cancelled', abandoned: true })));
  assertEquals(q.kind === 'reject' && q.reason.startsWith('amount_mismatch'), true);
});

Deno.test('abandoned recurring gift: a late first payment revives the subscription and is not stopped at the gateway', () => {
  const p = planNotification(
    n({ subscriptionToken: 'tok-1' }),
    st(don({ status: 'cancelled', abandoned: true, frequency: 'monthly', subscription_id: SUB }), sub({ status: 'cancelled', abandoned: true })),
  );
  assertEquals(p, {
    kind: 'update_donation',
    donationId: REF,
    from: 'cancelled',
    to: 'paid',
    recurringCharge: false,
    subscription: { kind: 'activate_or_renew', firstPayment: true, storeToken: true, cancelAtGateway: false },
  });
});

Deno.test('a subscription a person cancelled is still stopped at the gateway when a payment arrives', () => {
  const byPerson = planNotification(
    n({ subscriptionToken: 'tok-1' }),
    st(don({ frequency: 'monthly', subscription_id: SUB }), sub({ status: 'cancelled' })),
  );
  assertEquals(byPerson.kind === 'update_donation' && byPerson.subscription?.kind === 'activate_or_renew' && byPerson.subscription.cancelAtGateway, true);
  // abandoned AND a cancellation was asked for: the request wins
  const both = planNotification(
    n({ subscriptionToken: 'tok-1' }),
    st(don({ status: 'cancelled', abandoned: true, frequency: 'monthly', subscription_id: SUB }), sub({ status: 'cancelled', abandoned: true, cancel_requested_at: '2026-12-01T00:00:00Z' })),
  );
  assertEquals(both.kind === 'update_donation' && both.subscription?.kind === 'activate_or_renew' && both.subscription.cancelAtGateway, true);
});

Deno.test('failed first charge whose subscription was expired: a late COMPLETE pays it and revives the subscription', () => {
  const p = planNotification(
    n({ providerPaymentId: '101', subscriptionToken: 'tok-1' }),
    st(don({ status: 'failed', provider_payment_id: '100', frequency: 'annual', subscription_id: SUB }), sub({ status: 'cancelled', abandoned: true, frequency: 'annual' })),
  );
  assertEquals(p.kind === 'update_donation' && p.from === 'failed' && p.subscription?.kind === 'activate_or_renew' && !p.subscription.cancelAtGateway, true);
});
