// Payment notifications that need attention (docs/PAYMENTS.md §6.3): what the finance screen lists and how each
// problem is explained. Reads go through row-level security (finance roles only); the two actions (retry, mark
// as handled) go through the admin-finance edge function, which checks the role again on every call.
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { Database } from '@/integrations/supabase/types';
import { pageRange } from '../shared/logic';
import { FIN } from './queries';

export type PaymentEvent = Database['public']['Tables']['payment_events']['Row'];

/** How long the reconcile job keeps retrying a notification on its own (docs/PAYMENTS.md §6.1). */
export const AUTO_RETRY_DAYS = 7;

export type PaymentEventState =
  /** Nothing has processed it yet and nothing has failed: usually seconds old. */
  | 'waiting'
  /** Failed for a reason that may pass; the reconcile job is still retrying it. */
  | 'retrying'
  /** Failed, and nothing will retry it any more. A person must look. */
  | 'failed'
  /** Signed correctly but refused before processing (wrong source address or merchant). Cannot be retried. */
  | 'rejected'
  /** Processed, but something about it needs a person (for example the gateway refused a cancellation). */
  | 'warning'
  /** Finance marked it as dealt with. */
  | 'handled'
  /** Processed normally. Never listed. */
  | 'processed';

type EventLike = Pick<PaymentEvent, 'event_id' | 'processed_at' | 'processing_error' | 'received_at' | 'handled_at' | 'signature_verified'>;

const isTransient = (error: string | null) => error === null || error.startsWith('not_confirmed:') || error.startsWith('processing_failed:');

export function paymentEventState(e: EventLike, now: Date = new Date()): PaymentEventState {
  if (e.handled_at) return 'handled';
  if (e.processed_at) return e.processing_error ? 'warning' : 'processed';
  if (e.event_id.startsWith('rejected:') || !e.signature_verified) return 'rejected';
  if (!isTransient(e.processing_error)) return 'failed';
  const ageMs = now.getTime() - new Date(e.received_at).getTime();
  if (ageMs > AUTO_RETRY_DAYS * 24 * 3600_000) return 'failed';
  return e.processing_error ? 'retrying' : 'waiting';
}

/** Retry re-runs the stored notification. Possible for anything unprocessed that passed authentication. */
export function canRetry(e: EventLike): boolean {
  return !e.processed_at && e.signature_verified && !e.event_id.startsWith('rejected:');
}

/** "Mark as handled" is for anything still on the list. */
export function canMarkHandled(e: EventLike): boolean {
  return !e.handled_at && (!e.processed_at || !!e.processing_error);
}

export const EVENT_STATE_LABEL: Record<PaymentEventState, string> = {
  waiting: 'Waiting to be processed',
  retrying: 'Retrying automatically',
  failed: 'Needs attention',
  rejected: 'Rejected',
  warning: 'Processed with a warning',
  handled: 'Handled',
  processed: 'Processed',
};

export const EVENT_STATE_TONE = {
  waiting: 'neutral',
  retrying: 'warning',
  failed: 'danger',
  rejected: 'danger',
  warning: 'warning',
  handled: 'neutral',
  processed: 'success',
} as const;

export interface ProblemExplanation {
  /** One sentence saying what went wrong. */
  summary: string;
  /** What finance can do about it. */
  advice: string;
}

const RETRY_ADVICE = `It is retried automatically for ${AUTO_RETRY_DAYS} days. You can also retry it now.`;
const CHECK_GATEWAY = 'Check the payment in the PayFast dashboard. If money was received, record or refund it, then mark this as handled.';

const PROBLEMS: Array<[prefix: string, explanation: ProblemExplanation]> = [
  ['not_confirmed:', { summary: 'The payment provider has not confirmed this notification yet.', advice: RETRY_ADVICE }],
  ['processing_failed:', { summary: 'A temporary error stopped this notification being processed.', advice: RETRY_ADVICE }],
  ['amount_mismatch:', { summary: 'The amount paid does not match the amount of the gift.', advice: CHECK_GATEWAY }],
  ['currency_mismatch', { summary: 'The currency paid does not match the currency of the gift.', advice: CHECK_GATEWAY }],
  ['unknown_reference:', { summary: 'No gift matches the payment reference in this notification.', advice: CHECK_GATEWAY }],
  ['unexpected_payment:', { summary: 'A payment arrived for a gift that was not expecting one (already paid, or cancelled).', advice: CHECK_GATEWAY }],
  ['payment_id_conflict:', { summary: 'This payment is already recorded against a different gift.', advice: CHECK_GATEWAY }],
  ['stale_or_out_of_order:', { summary: 'This notification arrived after a later one for the same payment, so it changed nothing.', advice: 'Usually nothing is needed. Check the gift, then mark this as handled.' }],
  ['subscription_missing:', { summary: 'The regular gift this payment belongs to could not be found.', advice: CHECK_GATEWAY }],
  ['provider_mismatch:', { summary: 'The gift was started with a different payment provider.', advice: CHECK_GATEWAY }],
  ['cancel_for_non_subscription:', { summary: 'A cancellation arrived for a once-off gift.', advice: 'Usually nothing is needed. Mark this as handled.' }],
  ['missing_amount:', { summary: 'The notification did not contain a usable amount.', advice: CHECK_GATEWAY }],
  ['reprocess_unavailable:', { summary: 'The stored notification could not be checked again, so it cannot be retried.', advice: CHECK_GATEWAY }],
  ['paid after cancellation', { summary: 'A payment arrived after the giver asked to cancel, and stopping the regular gift at the payment provider failed.', advice: 'Cancel the regular gift on the Recurring giving page (or in the PayFast dashboard), consider a refund, then mark this as handled.' }],
  ['source:', { summary: 'It was signed correctly but did not come from a known PayFast address.', advice: 'If several appear, the server address settings may be wrong: tell the site administrator. Check the payment in the PayFast dashboard.' }],
  ['merchant:', { summary: 'It was signed correctly but was for a different merchant account.', advice: 'Check the merchant settings with the site administrator.' }],
];

export function explainProblem(e: EventLike, now: Date = new Date()): ProblemExplanation {
  const state = paymentEventState(e, now);
  const error = e.processing_error ?? '';
  const known = PROBLEMS.find(([prefix]) => error.startsWith(prefix))?.[1];
  if (state === 'waiting') return { summary: 'It has just arrived and has not been processed yet.', advice: 'It should clear within a few minutes. If it stays here, retry it.' };
  if (state === 'failed' && isTransient(e.processing_error)) {
    return {
      summary: `${known?.summary ?? 'It was never processed.'} Automatic retries stopped after ${AUTO_RETRY_DAYS} days.`,
      advice: `You can still retry it. ${CHECK_GATEWAY}`,
    };
  }
  if (known) return known;
  if (state === 'rejected') return { summary: 'It was refused before processing.', advice: CHECK_GATEWAY };
  return { summary: 'It could not be processed.', advice: CHECK_GATEWAY };
}

/** The few payload fields worth showing. Payloads never hold the gateway token or signature (kept server-side). */
export function eventFacts(payload: unknown): { reference: string | null; gatewayPaymentId: string | null; gatewayStatus: string | null; amountCents: number | null } {
  const p = payload && typeof payload === 'object' && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {};
  const text = (k: string) => (typeof p[k] === 'string' && (p[k] as string).trim() ? (p[k] as string).trim().slice(0, 120) : null);
  const gross = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(text('amount_gross') ?? '');
  return {
    reference: text('m_payment_id'),
    gatewayPaymentId: text('pf_payment_id'),
    gatewayStatus: text('payment_status'),
    amountCents: gross ? Number(gross[1]) * 100 + Number((gross[2] ?? '').padEnd(2, '0')) : null,
  };
}

// ───────────────────────────────────────────────────────────── queries

export type PaymentEventView = 'open' | 'handled' | 'all';

export interface PaymentEventFilters {
  view: PaymentEventView;
  page: number;
}

export const PAYMENT_EVENT_PAGE_SIZE = 20;

const COLUMNS =
  'id, provider, event_id, event_type, donation_id, subscription_id, payload, signature_verified, received_at, processed_at, processing_error, ' +
  'attention_notified_at, handled_at, handled_by, handled_note';

/** Everything that is not "processed normally": unprocessed, or processed with a warning. */
const PROBLEM_FILTER = 'processed_at.is.null,processing_error.not.is.null';

export function usePaymentEvents(f: PaymentEventFilters) {
  return useQuery({
    queryKey: [...FIN, 'payment-events', f],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const [from, to] = pageRange(f.page, PAYMENT_EVENT_PAGE_SIZE);
      let q = supabase.from('payment_events').select(COLUMNS, { count: 'exact' }).or(PROBLEM_FILTER);
      if (f.view === 'open') q = q.is('handled_at', null);
      else if (f.view === 'handled') q = q.not('handled_at', 'is', null);
      const { data, error, count } = await q.order('received_at', { ascending: false }).order('id').range(from, to);
      if (error) throw error;
      return { rows: (data ?? []) as unknown as PaymentEvent[], total: count ?? 0 };
    },
  });
}

/** How many notifications are waiting for a person, for the page header. */
export function useOpenPaymentEventCount() {
  return useQuery({
    queryKey: [...FIN, 'payment-events', 'open-count'],
    queryFn: async () => {
      const { count, error } = await supabase.from('payment_events').select('id', { count: 'exact', head: true }).or(PROBLEM_FILTER).is('handled_at', null);
      if (error) throw error;
      return count ?? 0;
    },
  });
}
