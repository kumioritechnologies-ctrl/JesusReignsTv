// Calls to the payment edge functions (contract: docs/PAYMENTS.md). The browser never writes payment records.
import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import type { DonationStatus, Frequency } from './money';

export class PaymentApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message);
  }
}

/** Invoke an edge function and unwrap its `{ error, code }` body into a readable PaymentApiError. */
export async function invokeFunction<T>(name: string, body: unknown): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>(name, {
    body: body as Record<string, unknown>,
  });
  if (error) {
    if (error instanceof FunctionsHttpError) {
      const res = error.context as Response;
      let payload: { error?: string; code?: string } = {};
      try {
        payload = await res.json();
      } catch {
        /* not JSON */
      }
      throw new PaymentApiError(payload.error ?? 'Something went wrong on our side. Please try again.', res.status, payload.code);
    }
    throw new PaymentApiError('We could not reach the server. Check your connection and try again.', 0, 'network');
  }
  return data as T;
}

export interface CheckoutRedirect {
  url: string;
  method: 'POST' | 'GET';
  fields: Record<string, string>;
}

export interface CheckoutResponse {
  reference: string;
  redirect: CheckoutRedirect;
}

export interface PaymentStatus {
  status: DonationStatus;
  amount_cents: number;
  currency: string;
  frequency: Frequency;
  receipt_number?: string;
}

export const createCheckout = (body: unknown) => invokeFunction<CheckoutResponse>('create-checkout', body);
export const getPaymentStatus = (reference: string) => invokeFunction<PaymentStatus>('payment-status', { reference });
export const cancelRecurringGift = (subscriptionId: string, reason?: string) =>
  invokeFunction<{ status: string }>('manage-subscription', {
    subscription_id: subscriptionId,
    action: 'cancel',
    ...(reason ? { reason } : {}),
  });

/**
 * Send the browser to the hosted checkout. The fields are signed by the server, so they are posted exactly as
 * received, in order. Built with DOM APIs (no innerHTML), so no value can inject markup.
 */
export function submitHostedCheckout(redirect: CheckoutRedirect, doc: Document = document): HTMLFormElement {
  const form = doc.createElement('form');
  form.method = redirect.method;
  form.action = redirect.url;
  form.style.display = 'none';
  for (const [name, value] of Object.entries(redirect.fields)) {
    const input = doc.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = value;
    form.appendChild(input);
  }
  doc.body.appendChild(form);
  form.submit();
  return form;
}

/** What the guest link shows about a regular gift: only what the receipt email already says, plus its status. */
export interface GuestRegularGift {
  status: 'pending' | 'active' | 'paused' | 'past_due' | 'cancelled';
  amount_cents: number;
  currency: string;
  frequency: Frequency;
  can_cancel: boolean;
}

/**
 * A giver without an account views or stops their regular gift with the signed link from their receipt email
 * (docs/PAYMENTS.md §4.1). The token is the only credential; it is sent in the request body, never in a URL.
 */
export const guestRegularGift = (token: string, action: 'view' | 'cancel') => invokeFunction<GuestRegularGift>('guest-subscription', { token, action });
