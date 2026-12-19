// Every finance WRITE goes through the admin-finance edge function (docs/PAYMENTS.md §5).
// The browser never writes donations, subscriptions or payment events itself.
import { FunctionsHttpError, FunctionsFetchError, FunctionsRelayError } from '@supabase/supabase-js';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { OPS } from '../shared/data';

export class FinanceApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message);
  }
}

export interface ManualDonationInput {
  action: 'record_manual_donation';
  provider: 'eft' | 'manual';
  amount_cents: number;
  currency: string;
  category_id: string;
  project_id?: string;
  donor: { first_name: string; last_name: string; email?: string; phone?: string; country?: string };
  display_publicly: boolean;
  receive_updates: boolean;
  received_on: string;
  bank_reference?: string;
  note?: string;
  send_receipt: boolean;
}

export interface MarkRefundedInput {
  action: 'mark_refunded';
  donation_id: string;
  amount_cents?: number;
  refund_request_id?: string;
  provider_refund_id?: string;
  note?: string;
}

export interface ResolveRefundInput {
  action: 'resolve_refund_request';
  refund_request_id: string;
  decision: 'approve' | 'reject';
  review_note?: string;
}

export interface CancelSubscriptionInput {
  action: 'cancel_subscription';
  subscription_id: string;
  reason?: string;
}

/** Retry one payment notification (docs/PAYMENTS.md §5.5). */
export interface ReprocessPaymentEventInput {
  action: 'reprocess_payment_events';
  event_row_id: string;
}

/** Record that finance dealt with a payment notification by hand (docs/PAYMENTS.md §5.6). */
export interface MarkPaymentEventHandledInput {
  action: 'mark_payment_event_handled';
  event_row_id: string;
  note: string;
}

export type FinanceAction =
  | ManualDonationInput
  | MarkRefundedInput
  | ResolveRefundInput
  | CancelSubscriptionInput
  | ReprocessPaymentEventInput
  | MarkPaymentEventHandledInput;

interface Results {
  record_manual_donation: { ok: true; donation_id: string; receipt_number: string };
  mark_refunded: { ok: true; donation_id: string; status: 'paid' | 'refunded'; refunded_amount_cents: number };
  resolve_refund_request: { ok: true; refund_request_id: string; status: 'approved' | 'rejected' };
  cancel_subscription: { ok: true; subscription_id: string; status: string };
  reprocess_payment_events: {
    ok: true;
    examined: number;
    processed: number;
    needs_attention: { event_row_id: string; event_id: string; error: string | null; received_at: string }[];
  };
  mark_payment_event_handled: { ok: true; event_row_id: string; handled_at: string };
}

/** Drop empty optional strings so the function sees "not given" rather than "". */
function compact<T>(value: T): T {
  if (Array.isArray(value) || value === null || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v === '' || v === undefined) continue;
    out[k] = typeof v === 'object' && v !== null ? compact(v) : v;
  }
  return out as T;
}

export async function callAdminFinance<A extends FinanceAction>(input: A): Promise<Results[A['action']]> {
  const { data, error } = await supabase.functions.invoke('admin-finance', { body: compact(input) as unknown as Record<string, unknown> });
  if (error) {
    if (error instanceof FunctionsHttpError) {
      const res = error.context as Response;
      let payload: { error?: string; code?: string; ref?: string } = {};
      try {
        payload = await res.json();
      } catch {
        /* not JSON */
      }
      const ref = payload.ref ? ` (reference ${payload.ref})` : '';
      throw new FinanceApiError((payload.error ?? 'The finance service could not complete this.') + ref, res.status, payload.code);
    }
    if (error instanceof FunctionsFetchError || error instanceof FunctionsRelayError) {
      throw new FinanceApiError('The finance service could not be reached. Check your connection and try again.', 0, 'network');
    }
    throw error;
  }
  return data as Results[A['action']];
}

/** Run a finance action and refresh every finance list afterwards. */
export function useFinanceAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: FinanceAction) => callAdminFinance(input),
    onSettled: () => qc.invalidateQueries({ queryKey: [OPS, 'finance'] }),
  });
}
