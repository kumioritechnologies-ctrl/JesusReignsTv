// Pure decision logic: given a verified notification and the current database state, decide what (if anything)
// changes. No I/O here, so every branch is unit tested (plan.test.ts). process.ts applies the plan.
//
// The donations_lifecycle trigger is the final guard on donation status transitions:
//   pending -> paid | failed | cancelled ; failed -> paid | cancelled ; paid -> refunded ;
//   cancelled -> paid only for a gift that was expired as abandoned (abandoned_at set)
// This planner never asks for anything outside those, so a stale / out-of-order / replayed notification becomes a
// recorded no-op or rejection instead of a trigger error.
import type { Frequency, VerifiedNotification } from './provider.ts';

export type DonationStatus = 'pending' | 'paid' | 'failed' | 'cancelled' | 'refunded';
export type SubscriptionStatus = 'pending' | 'active' | 'paused' | 'past_due' | 'cancelled';

export interface DonationState {
  id: string;
  status: DonationStatus;
  amount_cents: number;
  currency: string;
  frequency: Frequency;
  provider: string;
  provider_payment_id: string | null;
  subscription_id: string | null;
  /**
   * The gift was expired as an abandoned checkout (status cancelled + abandoned_at, docs/PAYMENTS.md §6.2). A late
   * successful payment may still complete it; nothing else may change it.
   */
  abandoned?: boolean;
}

export interface SubscriptionState {
  id: string;
  status: SubscriptionStatus;
  amount_cents: number;
  currency: string;
  frequency: 'monthly' | 'annual';
  failure_count: number;
  cancel_requested_at: string | null;
  /** Expired because its first payment never arrived (status cancelled + abandoned_at). Nobody asked to cancel it. */
  abandoned?: boolean;
}

export interface PlanState {
  /** The donation named by the notification's merchant reference. */
  donation: DonationState | null;
  subscription: SubscriptionState | null;
  /** A donation that already carries this notification's gateway payment id, if any. */
  chargeRow: DonationState | null;
}

export type SubscriptionEffect =
  | { kind: 'activate_or_renew'; firstPayment: boolean; storeToken: boolean; cancelAtGateway: boolean }
  | { kind: 'payment_failed'; firstPayment: boolean };

export type Plan =
  | { kind: 'reject'; reason: string }
  | {
    kind: 'noop';
    note: string;
    /**
     * Set when this exact charge already has the status the notification reports. That happens when an earlier
     * attempt at this same event changed the donation and then failed before its follow-up work (partner link,
     * subscription activation / failure count, receipt) finished, or while a concurrent delivery is still doing
     * it. The follow-up work is idempotent, so the processor re-runs it; it never changes the donation again.
     */
    alreadyApplied?: { donationId: string; to: 'paid' | 'failed'; recurringCharge: boolean; subscription: SubscriptionEffect | null };
  }
  | {
    kind: 'update_donation';
    donationId: string;
    from: DonationStatus;
    to: 'paid' | 'failed';
    recurringCharge: boolean;
    subscription: SubscriptionEffect | null;
  }
  | { kind: 'insert_charge'; to: 'paid' | 'failed'; amountCents: number; subscription: SubscriptionEffect }
  | { kind: 'cancel_subscription'; subscriptionId: string };

export function planNotification(n: VerifiedNotification, s: PlanState): Plan {
  const d = s.donation;
  if (!d) return { kind: 'reject', reason: 'unknown_reference: no donation with this merchant reference' };
  if (d.provider !== n.provider) return { kind: 'reject', reason: `provider_mismatch: donation was created for ${d.provider}` };
  if (d.currency !== n.currency) return { kind: 'reject', reason: `currency_mismatch: expected ${d.currency}, got ${n.currency}` };

  const sub = d.subscription_id && s.subscription && s.subscription.id === d.subscription_id ? s.subscription : null;
  if (d.subscription_id && !sub) return { kind: 'reject', reason: 'subscription_missing: donation references a subscription that was not found' };

  if (n.status === 'pending') return { kind: 'noop', note: 'gateway reports pending; nothing to change' };

  if (n.status === 'cancelled') {
    if (!sub) return { kind: 'reject', reason: 'cancel_for_non_subscription: CANCELLED received for a once-off gift' };
    if (sub.status === 'cancelled') return { kind: 'noop', note: 'subscription already cancelled' };
    return { kind: 'cancel_subscription', subscriptionId: sub.id };
  }

  const to = n.status; // 'paid' | 'failed'
  if (n.amountCents === null) return { kind: 'reject', reason: 'missing_amount: amount_gross absent or malformed' };

  const paidEffect = (firstPayment: boolean): SubscriptionEffect | null =>
    sub
      ? {
        kind: 'activate_or_renew',
        firstPayment,
        storeToken: !!n.subscriptionToken,
        // An abandoned subscription was expired by the system, not cancelled by anyone: a late first payment
        // revives it instead of being stopped at the gateway.
        cancelAtGateway: !!n.subscriptionToken && ((sub.status === 'cancelled' && !sub.abandoned) || sub.cancel_requested_at !== null),
      }
      : null;
  const failedEffect = (firstPayment: boolean): SubscriptionEffect | null => (sub ? { kind: 'payment_failed', firstPayment } : null);

  // 1. This gateway payment id is already on one of our rows: a status change for a known charge.
  if (s.chargeRow) {
    const c = s.chargeRow;
    const sameAgreement = c.id === d.id || (c.subscription_id !== null && c.subscription_id === d.subscription_id);
    if (!sameAgreement) return { kind: 'reject', reason: 'payment_id_conflict: this gateway payment belongs to another donation' };
    if (n.amountCents !== c.amount_cents) {
      return { kind: 'reject', reason: `amount_mismatch: expected ${c.amount_cents} cents, gateway reported ${n.amountCents}` };
    }
    const first = c.id === d.id;
    if (c.status === to) {
      return {
        kind: 'noop',
        note: `charge already ${c.status}`,
        alreadyApplied: { donationId: c.id, to, recurringCharge: !first, subscription: to === 'paid' ? paidEffect(first) : failedEffect(first) },
      };
    }
    if (to === 'paid' && c.status === 'refunded') return { kind: 'noop', note: `charge already ${c.status}` };
    const allowed = (to === 'paid' && (c.status === 'pending' || c.status === 'failed')) || (to === 'failed' && c.status === 'pending');
    if (!allowed) return { kind: 'reject', reason: `stale_or_out_of_order: ${n.providerStatus} received for a charge that is ${c.status}` };
    return {
      kind: 'update_donation',
      donationId: c.id,
      from: c.status,
      to,
      recurringCharge: !first,
      subscription: to === 'paid' ? paidEffect(first) : failedEffect(first),
    };
  }

  // 2. The first (or only) charge for this reference. An abandoned gift (expired, never paid) is still waiting for
  //    its first charge: a late success completes it, a late failure changes nothing.
  const expired = d.status === 'cancelled' && d.abandoned === true;
  if (d.status === 'pending' || d.status === 'failed' || expired) {
    if (n.amountCents !== d.amount_cents) {
      return { kind: 'reject', reason: `amount_mismatch: expected ${d.amount_cents} cents, gateway reported ${n.amountCents}` };
    }
    if (to === 'failed' && d.status === 'failed') return { kind: 'noop', note: 'first charge already failed' };
    if (to === 'failed' && expired) return { kind: 'noop', note: 'gift had already expired unpaid; nothing to change' };
    return {
      kind: 'update_donation',
      donationId: d.id,
      from: d.status,
      to,
      recurringCharge: false,
      subscription: to === 'paid' ? paidEffect(true) : failedEffect(true),
    };
  }

  // 3. A follow-up charge on a recurring agreement whose first charge is already settled.
  if ((d.status === 'paid' || d.status === 'refunded') && sub) {
    if (n.amountCents !== sub.amount_cents) {
      return { kind: 'reject', reason: `amount_mismatch: expected ${sub.amount_cents} cents, gateway reported ${n.amountCents}` };
    }
    if (sub.currency !== n.currency) return { kind: 'reject', reason: 'currency_mismatch on subscription' };
    const effect = to === 'paid' ? paidEffect(false) : failedEffect(false);
    return { kind: 'insert_charge', to, amountCents: sub.amount_cents, subscription: effect! };
  }

  // 4. Anything else (a second payment against a once-off reference, a payment for a cancelled donation) is
  //    money we cannot place automatically: record it for finance, change nothing.
  return { kind: 'reject', reason: `unexpected_payment: ${n.providerStatus} for a ${d.frequency} donation that is ${d.status}` };
}

/** Add one billing period to a YYYY-MM-DD date, clamping to the end of shorter months. */
export function addBillingPeriod(isoDate: string, frequency: 'monthly' | 'annual'): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) throw new Error(`Invalid date ${isoDate}`);
  let y = Number(m[1]);
  let mo = Number(m[2]);
  const day = Number(m[3]);
  if (frequency === 'monthly') {
    mo += 1;
    if (mo > 12) {
      mo = 1;
      y += 1;
    }
  } else {
    y += 1;
  }
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const dd = Math.min(day, last);
  return `${y}-${String(mo).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

/** Today's date in South Africa (the ministry's and PayFast's timezone), YYYY-MM-DD. */
export function todaySast(now = new Date()): string {
  return new Date(now.getTime() + 2 * 3600_000).toISOString().slice(0, 10);
}
