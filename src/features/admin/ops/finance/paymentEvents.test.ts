import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase', () => ({ supabase: {} }));

const { canMarkHandled, canRetry, eventFacts, explainProblem, paymentEventState } = await import('./paymentEvents');

const NOW = new Date('2026-12-20T12:00:00Z');
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString();

function ev(over: Partial<Parameters<typeof paymentEventState>[0]> = {}) {
  return { event_id: 'pf:100:COMPLETE', processed_at: null, processing_error: null, received_at: hoursAgo(1), handled_at: null, signature_verified: true, ...over };
}

describe('paymentEventState', () => {
  it('tells apart waiting, retrying, failed, rejected, warning, handled and processed', () => {
    expect(paymentEventState(ev(), NOW)).toBe('waiting');
    expect(paymentEventState(ev({ processing_error: 'not_confirmed: gateway did not confirm' }), NOW)).toBe('retrying');
    expect(paymentEventState(ev({ processing_error: 'processing_failed: timeout' }), NOW)).toBe('retrying');
    expect(paymentEventState(ev({ processing_error: 'amount_mismatch: expected 100 cents, gateway reported 10' }), NOW)).toBe('failed');
    expect(paymentEventState(ev({ event_id: 'rejected:source:abc', processing_error: 'source: not PayFast' }), NOW)).toBe('rejected');
    expect(paymentEventState(ev({ signature_verified: false }), NOW)).toBe('rejected');
    expect(paymentEventState(ev({ processed_at: hoursAgo(1), processing_error: 'paid after cancellation was requested; gateway cancel failed: 500' }), NOW)).toBe('warning');
    expect(paymentEventState(ev({ processed_at: hoursAgo(1) }), NOW)).toBe('processed');
    expect(paymentEventState(ev({ handled_at: hoursAgo(1), processing_error: 'amount_mismatch: x' }), NOW)).toBe('handled');
  });

  it('a transient failure becomes "needs attention" once automatic retries have stopped (7 days)', () => {
    expect(paymentEventState(ev({ processing_error: 'not_confirmed: x', received_at: hoursAgo(7 * 24 - 1) }), NOW)).toBe('retrying');
    expect(paymentEventState(ev({ processing_error: 'not_confirmed: x', received_at: hoursAgo(7 * 24 + 1) }), NOW)).toBe('failed');
    expect(paymentEventState(ev({ received_at: hoursAgo(8 * 24) }), NOW)).toBe('failed');
  });
});

describe('canRetry / canMarkHandled', () => {
  it('retry is offered for unprocessed, authenticated notifications only', () => {
    expect(canRetry(ev({ processing_error: 'amount_mismatch: x' }))).toBe(true);
    expect(canRetry(ev({ processing_error: 'not_confirmed: x', received_at: hoursAgo(30 * 24) }))).toBe(true);
    expect(canRetry(ev({ event_id: 'rejected:source:abc' }))).toBe(false);
    expect(canRetry(ev({ signature_verified: false }))).toBe(false);
    expect(canRetry(ev({ processed_at: hoursAgo(1), processing_error: 'paid after cancellation was requested' }))).toBe(false);
  });

  it('handled is offered for anything still listed, once', () => {
    expect(canMarkHandled(ev({ processing_error: 'amount_mismatch: x' }))).toBe(true);
    expect(canMarkHandled(ev({ event_id: 'rejected:source:abc' }))).toBe(true);
    expect(canMarkHandled(ev({ processed_at: hoursAgo(1), processing_error: 'warning' }))).toBe(true);
    expect(canMarkHandled(ev({ processed_at: hoursAgo(1) }))).toBe(false);
    expect(canMarkHandled(ev({ handled_at: hoursAgo(1) }))).toBe(false);
  });
});

describe('explainProblem', () => {
  it('explains known problems in plain words with a next step', () => {
    expect(explainProblem(ev({ processing_error: 'amount_mismatch: expected 100 cents, gateway reported 10' }), NOW).summary).toBe('The amount paid does not match the amount of the gift.');
    expect(explainProblem(ev({ processing_error: 'unknown_reference: no donation with this merchant reference' }), NOW).summary).toMatch(/No gift matches/);
    expect(explainProblem(ev({ processing_error: 'not_confirmed: x' }), NOW).advice).toMatch(/retried automatically for 7 days/);
    expect(explainProblem(ev({ event_id: 'rejected:source:abc', processing_error: 'source: 203.0.113.9 is not a PayFast address' }), NOW).summary).toMatch(/did not come from a known PayFast address/);
    expect(explainProblem(ev(), NOW).summary).toMatch(/just arrived/);
  });

  it('says when automatic retries have stopped, and never returns an empty explanation', () => {
    const old = explainProblem(ev({ processing_error: 'not_confirmed: x', received_at: hoursAgo(9 * 24) }), NOW);
    expect(old.summary).toMatch(/Automatic retries stopped after 7 days/);
    expect(old.advice).toMatch(/still retry/);
    const odd = explainProblem(ev({ processing_error: 'something_new: never seen before' }), NOW);
    expect(odd.summary).toBe('It could not be processed.');
    expect(odd.advice.length).toBeGreaterThan(10);
    expect(explainProblem(ev({ event_id: 'rejected:parse:abc', processing_error: 'parse: odd' }), NOW).summary).toBe('It was refused before processing.');
  });
});

describe('eventFacts', () => {
  it('picks the reference, gateway id, status and a well-formed amount; ignores everything else', () => {
    expect(eventFacts({ m_payment_id: ' abc ', pf_payment_id: '123', payment_status: 'COMPLETE', amount_gross: '250.00', email_address: 'x@example.test' })).toEqual({
      reference: 'abc',
      gatewayPaymentId: '123',
      gatewayStatus: 'COMPLETE',
      amountCents: 25000,
    });
    expect(eventFacts({ amount_gross: '=1+1', m_payment_id: 5 })).toEqual({ reference: null, gatewayPaymentId: null, gatewayStatus: null, amountCents: null });
    expect(eventFacts({ amount_gross: '10.5' }).amountCents).toBe(1050);
    expect(eventFacts({ amount_gross: '7' }).amountCents).toBe(700);
    expect(eventFacts(null).reference).toBeNull();
    expect(eventFacts(['x']).reference).toBeNull();
  });
});
