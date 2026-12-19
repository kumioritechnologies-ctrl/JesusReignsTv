// Pure giving helpers (unit tested in money.test.ts). Money is always integer cents.
import { formatMoney } from '@/lib/utils';

export type Frequency = 'once' | 'monthly' | 'annual';
export type DonationStatus = 'pending' | 'paid' | 'failed' | 'cancelled' | 'refunded';

/** Keep in step with GIVING_MIN_CENTS / GIVING_MAX_CENTS on the server (docs/PAYMENTS.md §8). The server decides. */
export const MIN_GIFT_CENTS = 1_000;
export const MAX_GIFT_CENTS = 50_000_000;

export const FREQUENCIES: Frequency[] = ['once', 'monthly', 'annual'];

export const FREQUENCY_LABEL: Record<Frequency, string> = {
  once: 'Once',
  monthly: 'Monthly',
  annual: 'Annually',
};

/** "R250 once", "R250 a month", "R250 a year". */
export function describeGift(amountCents: number, currency: string, frequency: Frequency): string {
  const amount = formatMoney(amountCents, currency);
  if (frequency === 'monthly') return `${amount} a month`;
  if (frequency === 'annual') return `${amount} a year`;
  return `${amount} once`;
}

export function isFrequency(v: unknown): v is Frequency {
  return v === 'once' || v === 'monthly' || v === 'annual';
}

export interface GivingOption {
  id: string;
  label: string | null;
  amount_cents: number;
  currency: string;
  frequency: Frequency | null;
  sort_order: number;
  is_default: boolean;
}

/** Suggested amounts for one frequency: options for that frequency, plus those offered for every frequency. */
export function optionsFor(options: GivingOption[], frequency: Frequency, currency = 'ZAR'): GivingOption[] {
  const seen = new Set<number>();
  return options
    .filter((o) => o.currency === currency && (o.frequency === null || o.frequency === frequency))
    .sort((a, b) => a.sort_order - b.sort_order || a.amount_cents - b.amount_cents)
    .filter((o) => (seen.has(o.amount_cents) ? false : (seen.add(o.amount_cents), true)));
}

export function defaultOption(options: GivingOption[]): GivingOption | undefined {
  return options.find((o) => o.is_default) ?? options[0];
}

/** Label shown on a suggested-amount button. Uses the admin's label when set. */
export function optionLabel(o: GivingOption): string {
  return o.label?.trim() || formatMoney(o.amount_cents, o.currency);
}

/** Validate a cents amount against the online limits. Returns an error sentence or null. */
export function amountError(cents: number | null): string | null {
  if (cents === null) return 'Enter an amount in rand, for example 250 or 250.50.';
  if (cents < MIN_GIFT_CENTS) return `The minimum online gift is ${formatMoney(MIN_GIFT_CENTS)}.`;
  if (cents > MAX_GIFT_CENTS) return `The maximum online gift is ${formatMoney(MAX_GIFT_CENTS)}. Please contact us about larger gifts.`;
  return null;
}

export const STATUS_LABEL: Record<DonationStatus, string> = {
  pending: 'Awaiting confirmation',
  paid: 'Received',
  failed: 'Not completed',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
};

export const STATUS_TONE: Record<DonationStatus, 'neutral' | 'success' | 'warning' | 'danger'> = {
  pending: 'neutral',
  paid: 'success',
  failed: 'danger',
  cancelled: 'neutral',
  refunded: 'warning',
};

export const SUBSCRIPTION_LABEL: Record<SubscriptionStatus, string> = {
  pending: 'Waiting for first payment',
  active: 'Active',
  paused: 'Paused',
  past_due: 'Payment failed',
  cancelled: 'Cancelled',
};

export const SUBSCRIPTION_TONE: Record<SubscriptionStatus, 'neutral' | 'success' | 'warning' | 'danger'> = {
  pending: 'neutral',
  active: 'success',
  paused: 'warning',
  past_due: 'danger',
  cancelled: 'neutral',
};

/**
 * What the return page should show while polling payment-status.
 * "confirming" until the gateway's notification arrives; after `timeoutMs` without it, "delayed" — never "paid".
 */
export type ReturnPhase = 'confirming' | 'paid' | 'failed' | 'delayed' | 'other';

export function returnPhase(status: DonationStatus | undefined, elapsedMs: number, timeoutMs: number): ReturnPhase {
  if (status === 'paid') return 'paid';
  if (status === 'failed') return 'failed';
  if (status === 'cancelled' || status === 'refunded') return 'other';
  return elapsedMs >= timeoutMs ? 'delayed' : 'confirming';
}

/** Sentence case for an admin title saved in capitals ("PARTNER WITH THE VISION" -> "Partner with the vision"). */
export function calmTitle(title: string): string {
  const letters = title.replace(/[^A-Za-z]/g, '');
  if (letters.length < 4 || letters !== letters.toUpperCase()) return title;
  const lower = title.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/** True for seeded copy that still awaits the ministry ("[Placeholder] …"). */
export function isPlaceholder(text: string | null | undefined): boolean {
  return !!text && text.trim().startsWith('[Placeholder]');
}

/**
 * A checkout that has not been confirmed within this time was almost certainly left at the gateway. PayFast normally
 * confirms within seconds; a slower confirmation still arrives later, and the gift then reappears as paid.
 */
export const ABANDONED_AFTER_MS = 2 * 3600_000;

/**
 * True for a checkout that should not be shown as a gift: still unconfirmed, and either old or one the donor left
 * at the gateway in this browser (`leftAtGateway`, recorded by the cancelled page; it only ever hides, never decides
 * a status). As soon as the gateway confirms a payment the row is no longer pending and shows again.
 */
export function isAbandonedCheckout(
  d: { id: string; status: DonationStatus; created_at: string; abandoned_at?: string | null },
  now: number,
  leftAtGateway: ReadonlySet<string>,
): boolean {
  // The reconcile job closes a checkout nobody paid as cancelled with abandoned_at set (docs/PAYMENTS.md §6.2).
  if (d.status === 'cancelled' && d.abandoned_at) return true;
  if (d.status !== 'pending') return false;
  return leftAtGateway.has(d.id) || now - new Date(d.created_at).getTime() >= ABANDONED_AFTER_MS;
}

/** Gifts to list in a member's history: everything except checkouts that were abandoned (still pending, or closed unpaid). */
export function visibleHistory<T extends { id: string; status: DonationStatus; created_at: string; abandoned_at?: string | null }>(
  rows: T[],
  now = Date.now(),
  leftAtGateway: ReadonlySet<string> = new Set(),
): T[] {
  return rows.filter((r) => !isAbandonedCheckout(r, now, leftAtGateway));
}

export type SubscriptionStatus = 'pending' | 'active' | 'paused' | 'past_due' | 'cancelled';

/**
 * Split a member's recurring agreements into the ones to show as regular gifts and the ended ones.
 *
 * A `pending` subscription is only a checkout that was started: no payment has been taken and none will be unless
 * its first payment is confirmed. It is shown (as "Waiting for first payment") only while that first payment can
 * still plausibly arrive, i.e. while its first donation is a recent, unabandoned pending checkout. A pending agreement
 * whose first payment failed, was left at the gateway or never arrived is not a regular gift and is not listed.
 */
export function partitionSubscriptions<
  S extends { id: string; status: SubscriptionStatus; created_at: string; started_at: string | null },
  D extends { id: string; subscription_id: string | null; status: DonationStatus; created_at: string },
>(subs: S[], donations: D[], now = Date.now(), leftAtGateway: ReadonlySet<string> = new Set()): { current: S[]; ended: S[] } {
  const firstCharge = new Map<string, D>();
  for (const d of donations) {
    if (!d.subscription_id) continue;
    const seen = firstCharge.get(d.subscription_id);
    if (!seen || d.created_at < seen.created_at) firstCharge.set(d.subscription_id, d);
  }
  const current: S[] = [];
  const ended: S[] = [];
  for (const s of subs) {
    if (s.status === 'cancelled') {
      // started_at is set by the first confirmed payment. Cancelled before that, it was never a regular gift.
      if (s.started_at) ended.push(s);
      continue;
    }
    if (s.status === 'pending') {
      const first = firstCharge.get(s.id);
      if (!first || isAbandonedCheckout(first, now, leftAtGateway) || first.status !== 'pending') continue;
    }
    current.push(s);
  }
  return { current, ended };
}

const LEFT_KEY = 'jrtv.giving.leftAtGateway';
const LEFT_MAX = 50;

/** References of checkouts the donor left at the gateway in this browser (display only; never sent anywhere). */
export function readLeftAtGateway(storage: Pick<Storage, 'getItem'> | null = safeStorage()): Set<string> {
  try {
    const raw = storage?.getItem(LEFT_KEY);
    const list: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function rememberLeftAtGateway(reference: string, storage: Pick<Storage, 'getItem' | 'setItem'> | null = safeStorage()): void {
  if (!storage) return;
  const list = [...readLeftAtGateway(storage)].filter((r) => r !== reference);
  list.push(reference);
  try {
    storage.setItem(LEFT_KEY, JSON.stringify(list.slice(-LEFT_MAX)));
  } catch {
    /* storage full or blocked: only affects display */
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** Total received per currency (paid gifts, net of refunds). Integer cents only. */
export function totalsByCurrency(
  rows: Array<{
    status: DonationStatus;
    amount_cents: number;
    refunded_amount_cents: number;
    currency: string;
  }>,
) {
  const out = new Map<string, number>();
  for (const r of rows) {
    if (r.status !== 'paid' && r.status !== 'refunded') continue;
    out.set(r.currency, (out.get(r.currency) ?? 0) + r.amount_cents - r.refunded_amount_cents);
  }
  return out;
}
