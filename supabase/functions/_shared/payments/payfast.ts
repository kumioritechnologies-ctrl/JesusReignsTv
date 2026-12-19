// PayFast implementation of PaymentProvider.
//
// Protocol (implemented from PayFast's documented integration; see docs/PAYMENTS.md §12 for what could not be
// verified against live docs from this environment):
//   * Hosted checkout: an HTML form POSTed to <host>/eng/process. Fields in the documented order; a `signature`
//     field = md5 of "key=urlencode(value)&..." over the non-empty fields in that order, plus "&passphrase=...".
//   * Recurring billing: subscription_type=1, recurring_amount, frequency (3 monthly, 6 annual), cycles (0 = until
//     cancelled). Every charge sends an ITN carrying the same m_payment_id, a new pf_payment_id and the `token`.
//   * ITN (Instant Transaction Notification): form-encoded POST to notify_url. Verify the signature over ALL
//     received fields except `signature`, in received order; check the source IP; confirm server-to-server by
//     POSTing the same parameter string to <host>/eng/query/validate and expecting "VALID".
//   * API (subscription cancel): PUT https://api.payfast.co.za/subscriptions/<token>/cancel with headers
//     merchant-id, version, timestamp, signature (md5 of all header+body variables plus passphrase, sorted by key).
import type { PayFastConfig } from './config.ts';
import { centsToDecimal, decimalToCents, md5Hex, phpUrlEncode, timingSafeEqualStr } from './encoding.ts';
import { storedPairs } from './stored.ts';
import type {
  AuthenticateResult,
  CheckoutInput,
  CheckoutRedirect,
  NotificationStatus,
  PaymentProvider,
  RawNotification,
  VerifiedNotification,
} from './provider.ts';

/** The order PayFast documents its checkout attributes in. The signature must follow this order. */
export const CHECKOUT_FIELD_ORDER = [
  'merchant_id', 'merchant_key', 'return_url', 'cancel_url', 'notify_url',
  'name_first', 'name_last', 'email_address', 'cell_number',
  'm_payment_id', 'amount', 'item_name', 'item_description',
  'custom_int1', 'custom_int2', 'custom_int3', 'custom_int4', 'custom_int5',
  'custom_str1', 'custom_str2', 'custom_str3', 'custom_str4', 'custom_str5',
  'email_confirmation', 'confirmation_address', 'payment_method',
  'subscription_type', 'billing_date', 'recurring_amount', 'frequency', 'cycles',
  'subscription_notify_email', 'subscription_notify_webhook', 'subscription_notify_buyer',
] as const;

export const PAYFAST_FREQUENCY = { monthly: '3', annual: '6' } as const;

const STATUS_MAP: Record<string, NotificationStatus> = {
  COMPLETE: 'paid',
  FAILED: 'failed',
  CANCELLED: 'cancelled',
  PENDING: 'pending',
};

function withPassphrase(paramString: string, passphrase: string): string {
  const p = passphrase.trim();
  return p ? `${paramString}&passphrase=${phpUrlEncode(p)}` : paramString;
}

/** Checkout parameter string: documented order, empty values omitted, values trimmed. */
export function checkoutParamString(fields: Record<string, string>): string {
  for (const key of Object.keys(fields)) {
    if (key !== 'signature' && !(CHECKOUT_FIELD_ORDER as readonly string[]).includes(key)) {
      throw new Error(`Unknown PayFast checkout field: ${key}`);
    }
  }
  const parts: string[] = [];
  for (const key of CHECKOUT_FIELD_ORDER) {
    const v = fields[key];
    if (v === undefined) continue;
    const t = v.trim();
    if (t === '') continue;
    parts.push(`${key}=${phpUrlEncode(t)}`);
  }
  return parts.join('&');
}

export function checkoutSignature(fields: Record<string, string>, passphrase: string): Promise<string> {
  return md5Hex(withPassphrase(checkoutParamString(fields), passphrase));
}

/** ITN parameter string: every received field except `signature`, in received order, empty values included. */
export function itnParamString(pairs: Array<[string, string]>): string {
  return pairs.filter(([k]) => k !== 'signature').map(([k, v]) => `${k}=${phpUrlEncode(v)}`).join('&');
}

export function itnSignature(pairs: Array<[string, string]>, passphrase: string): Promise<string> {
  return md5Hex(withPassphrase(itnParamString(pairs), passphrase));
}

/** API signature: all header + body variables and the passphrase, sorted by key, URL-encoded. */
export function apiSignature(vars: Record<string, string>, passphrase: string): Promise<string> {
  const all: Record<string, string> = { ...vars };
  if (passphrase.trim()) all.passphrase = passphrase.trim();
  const s = Object.keys(all)
    .sort()
    .map((k) => `${k}=${phpUrlEncode(all[k]!.trim())}`)
    .join('&');
  return md5Hex(s);
}

/** "2026-12-18T16:05:09+02:00" — PayFast API timestamps, in South African time. */
export function payfastTimestamp(now = new Date()): string {
  const sast = new Date(now.getTime() + 2 * 3600_000);
  return sast.toISOString().slice(0, 19) + '+02:00';
}

/** Parse a form-encoded body into ordered pairs. */
export function parseFormPairs(body: string): Array<[string, string]> {
  return [...new URLSearchParams(body).entries()];
}

/** Build the ordered, signed hosted-checkout field set. Pure (apart from hashing); unit tested. */
export async function buildPayFastFields(cfg: Pick<PayFastConfig, 'merchantId' | 'merchantKey' | 'passphrase'>, input: CheckoutInput) {
  const clip = (s: string, n: number) => s.trim().slice(0, n);
  const f: Record<string, string> = {
    merchant_id: cfg.merchantId,
    merchant_key: cfg.merchantKey,
    return_url: input.returnUrl,
    cancel_url: input.cancelUrl,
    notify_url: input.notifyUrl,
    name_first: clip(input.donor.firstName, 100),
    name_last: clip(input.donor.lastName, 100),
    email_address: clip(input.donor.email, 100),
    m_payment_id: input.reference,
    amount: centsToDecimal(input.amountCents),
    item_name: clip(input.itemName, 100),
    item_description: clip(input.itemDescription, 255),
    custom_str1: input.frequency,
  };
  if (input.subscriptionId) f.custom_str2 = input.subscriptionId;
  if (input.frequency !== 'once') {
    f.subscription_type = '1';
    f.recurring_amount = centsToDecimal(input.amountCents);
    f.frequency = PAYFAST_FREQUENCY[input.frequency];
    f.cycles = '0';
  }
  // Re-order to the documented order and drop empties, so what we post is exactly what we signed.
  const ordered: Record<string, string> = {};
  for (const key of CHECKOUT_FIELD_ORDER) {
    const v = f[key];
    if (v !== undefined && v.trim() !== '') ordered[key] = v.trim();
  }
  ordered.signature = await checkoutSignature(ordered, cfg.passphrase);
  return ordered;
}

export interface PayFastDeps {
  fetch: typeof fetch;
  resolveIps: (host: string) => Promise<string[]>;
}

const defaultDeps: PayFastDeps = {
  fetch: (...a) => fetch(...a),
  resolveIps: async (host) => {
    const out: string[] = [];
    for (const type of ['A', 'AAAA'] as const) {
      try {
        out.push(...(await Deno.resolveDns(host, type)));
      } catch { /* no records of this type */ }
    }
    return out;
  },
};

function toNotification(raw: Record<string, string>): VerifiedNotification | { error: string } {
  const pfId = (raw.pf_payment_id ?? '').trim();
  const ref = (raw.m_payment_id ?? '').trim();
  const statusRaw = (raw.payment_status ?? '').trim().toUpperCase();
  const status = STATUS_MAP[statusRaw];
  if (!pfId || !/^[A-Za-z0-9_-]{1,64}$/.test(pfId)) return { error: 'Missing or malformed pf_payment_id' };
  if (!ref) return { error: 'Missing m_payment_id' };
  if (!status) return { error: `Unknown payment_status ${statusRaw}` };
  return {
    provider: 'payfast',
    eventId: `pf:${pfId}:${statusRaw}`,
    eventType: `payfast.${statusRaw.toLowerCase()}`,
    reference: ref,
    providerPaymentId: pfId,
    status,
    amountCents: decimalToCents(raw.amount_gross),
    feeCents: decimalToCents(raw.amount_fee),
    netCents: decimalToCents(raw.amount_net),
    currency: 'ZAR', // PayFast settles in ZAR only and sends no currency field
    subscriptionToken: raw.token?.trim() || null,
    providerStatus: statusRaw,
    raw,
  };
}

export class PayFastProvider implements PaymentProvider {
  readonly id = 'payfast' as const;
  private sourceCache: { at: number; ips: Set<string> } | null = null;

  constructor(private cfg: PayFastConfig, private deps: PayFastDeps = defaultDeps) {}

  async buildCheckout(input: CheckoutInput): Promise<CheckoutRedirect> {
    if (input.currency !== 'ZAR') throw new Error('PayFast only accepts ZAR');
    return { url: this.cfg.processUrl, method: 'POST', fields: await buildPayFastFields(this.cfg, input) };
  }

  async verifyNotification(rawN: RawNotification): Promise<AuthenticateResult> {
    let pairs: Array<[string, string]>;
    try {
      pairs = parseFormPairs(rawN.body);
    } catch {
      return { ok: false, stage: 'parse', reason: 'Body is not form-encoded', raw: {}, signatureVerified: false };
    }
    const raw = Object.fromEntries(pairs);
    const given = (raw.signature ?? '').toLowerCase();
    if (!given) return { ok: false, stage: 'signature', reason: 'Missing signature', raw, signatureVerified: false };
    const expected = await itnSignature(pairs, this.cfg.passphrase);
    if (!timingSafeEqualStr(given, expected)) return { ok: false, stage: 'signature', reason: 'Signature mismatch', raw, signatureVerified: false };

    if (!(await this.isValidSource(rawN.sourceIp))) {
      return { ok: false, stage: 'source', reason: `Source ${rawN.sourceIp ?? 'unknown'} is not a PayFast host`, raw, signatureVerified: true };
    }
    if (raw.merchant_id !== this.cfg.merchantId) {
      return { ok: false, stage: 'merchant', reason: 'merchant_id does not match', raw, signatureVerified: true };
    }

    const built = toNotification(raw);
    if ('error' in built) return { ok: false, stage: 'parse', reason: built.error, raw, signatureVerified: true };
    return { ok: true, notification: built };
  }

  async notificationFromStored(payload: Record<string, unknown>): Promise<VerifiedNotification | null> {
    const pairs = storedPairs(payload);
    if (!pairs) return null;
    const raw = Object.fromEntries(pairs);
    const given = (raw.signature ?? '').toLowerCase();
    if (!given || !timingSafeEqualStr(given, await itnSignature(pairs, this.cfg.passphrase))) return null;
    if (raw.merchant_id !== this.cfg.merchantId) return null;
    const built = toNotification(raw);
    return 'error' in built ? null : built;
  }

  async confirmNotification(n: VerifiedNotification): Promise<{ ok: boolean; reason?: string }> {
    const body = itnParamString(Object.entries(n.raw));
    try {
      const res = await this.deps.fetch(this.cfg.validateUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
        signal: AbortSignal.timeout(this.cfg.validateTimeoutMs),
      });
      const text = (await res.text()).trim();
      if (res.ok && text === 'VALID') return { ok: true };
      return { ok: false, reason: `validate postback answered ${res.status} ${text.slice(0, 40)}` };
    } catch (e) {
      return { ok: false, reason: `validate postback failed: ${e instanceof Error ? e.message : String(e)}` };
    }
  }

  async cancelSubscription(token: string): Promise<void> {
    if (!/^[A-Za-z0-9-]{8,64}$/.test(token)) throw new Error('Malformed subscription token');
    const headers: Record<string, string> = {
      'merchant-id': this.cfg.merchantId,
      version: 'v1',
      timestamp: payfastTimestamp(),
    };
    headers.signature = await apiSignature(headers, this.cfg.passphrase);
    const qs = this.cfg.mode === 'sandbox' ? '?testing=true' : '';
    const res = await this.deps.fetch(`${this.cfg.apiUrl}/subscriptions/${encodeURIComponent(token)}/cancel${qs}`, {
      method: 'PUT',
      headers,
      signal: AbortSignal.timeout(15_000),
    });
    const text = await res.text();
    let body: { code?: number; status?: string; data?: { response?: unknown; message?: string } } = {};
    try {
      body = JSON.parse(text);
    } catch { /* non-JSON */ }
    if (!res.ok || (body.status && body.status !== 'success')) {
      throw new Error(`PayFast cancel failed: ${res.status} ${(body.data?.message ?? text).slice(0, 200)}`);
    }
  }

  private async isValidSource(ip: string | null): Promise<boolean> {
    if (this.cfg.skipSourceCheck) return true;
    if (!ip) return false;
    if (this.cfg.allowedSourceIps.includes(ip)) return true;
    if (!this.sourceCache || Date.now() - this.sourceCache.at > 10 * 60_000) {
      const ips = new Set<string>();
      for (const host of this.cfg.sourceHosts) for (const a of await this.deps.resolveIps(host)) ips.add(a);
      this.sourceCache = { at: Date.now(), ips };
    }
    return this.sourceCache.ips.has(ip);
  }
}
