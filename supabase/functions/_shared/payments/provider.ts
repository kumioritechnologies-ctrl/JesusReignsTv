// Provider abstraction. Every card gateway (PayFast today; Yoco / Peach / PayPal later — see docs/PAYMENTS.md §9)
// implements PaymentProvider. Database work is provider-agnostic and lives in process.ts.

export type Frequency = 'once' | 'monthly' | 'annual';
export type ProviderId = 'payfast' | 'yoco' | 'peach_payments' | 'paypal';

export interface CheckoutInput {
  /** donations.id — the merchant reference echoed back in every notification. */
  reference: string;
  /** subscriptions.id for recurring gifts. */
  subscriptionId: string | null;
  amountCents: number;
  currency: string;
  frequency: Frequency;
  itemName: string;
  itemDescription: string;
  donor: { firstName: string; lastName: string; email: string };
  returnUrl: string;
  cancelUrl: string;
  notifyUrl: string;
}

export interface CheckoutRedirect {
  url: string;
  method: 'POST' | 'GET';
  /** Ordered: insertion order is the order the browser must post them in. */
  fields: Record<string, string>;
}

export interface RawNotification {
  /** The raw request body, exactly as received. */
  body: string;
  contentType: string;
  /** Best-known caller IP, or null when the platform does not tell us. */
  sourceIp: string | null;
}

export type NotificationStatus = 'paid' | 'failed' | 'cancelled' | 'pending';

/** A notification whose signature, source and merchant have been checked. */
export interface VerifiedNotification {
  provider: ProviderId;
  /** Idempotency key, unique per (provider, event). */
  eventId: string;
  eventType: string;
  /** Our merchant reference (donations.id of the first / only donation). */
  reference: string;
  /** Gateway transaction id for this particular charge. */
  providerPaymentId: string;
  status: NotificationStatus;
  /** Gross amount the gateway reports, integer cents. */
  amountCents: number | null;
  feeCents: number | null;
  netCents: number | null;
  currency: string;
  /** Recurring billing token (PayFast `token`), if any. Never returned to clients. */
  subscriptionToken: string | null;
  /** The raw gateway status string, for reconciliation. */
  providerStatus: string;
  /**
   * Raw fields, in received order. Stored in payment_events.payload (contains no card data); the database moves the
   * billing `token` and the `signature` into payment_event_secrets (service_role only), see stored.ts.
   */
  raw: Record<string, string>;
}

export type AuthenticateResult =
  | { ok: true; notification: VerifiedNotification }
  | {
      ok: false;
      stage: 'parse' | 'signature' | 'source' | 'merchant';
      reason: string;
      raw: Record<string, string>;
      /**
       * True only if the signature (made with our passphrase) matched, i.e. the body really came from the gateway (or a
       * replay of something it sent). Unverified bodies are attacker-controlled and are never stored (recordRejected).
       */
      signatureVerified: boolean;
    };

export interface PaymentProvider {
  readonly id: ProviderId;
  /** Build the hosted-checkout redirect for a pending donation. No network calls for PayFast. */
  buildCheckout(input: CheckoutInput): Promise<CheckoutRedirect>;
  /** Local checks: parse, signature, source, merchant. Cheap; run before anything is stored. */
  verifyNotification(raw: RawNotification): Promise<AuthenticateResult>;
  /**
   * Server-to-server confirmation with the gateway (PayFast: /eng/query/validate). Never throws: a timeout or
   * network error is `{ ok: false }`, which the caller treats as "try again later", never as a rejection.
   */
  confirmNotification(n: VerifiedNotification): Promise<{ ok: boolean; reason?: string }>;
  /**
   * Rebuild a notification from a `payment_events.payload` this system stored after authenticating it (signature,
   * source and merchant were checked before the row was written; only service_role can write that table). Used to
   * re-process events whose processing failed. Re-checks the signature and merchant; returns null if the payload
   * can no longer be turned into a notification.
   */
  notificationFromStored(payload: Record<string, unknown>): Promise<VerifiedNotification | null>;
  /** Stop future charges for a recurring agreement. Throws on failure. */
  cancelSubscription(token: string): Promise<void>;
}
