/**
 * Helpers for the giving specs (e2e/giving*.spec.ts): our own partnership category, the payment edge functions
 * called from Node, the local mock gateway (docs/PAYMENTS.md §11), hand-built PayFast ITNs, reconcile, and
 * cleanup of every payment row a test created. Node side only (DB pool, gateway secrets).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ANON_KEY, CRON_SECRET, PROJECT_ROOT, SUPABASE_URL } from './env';
import { deleteOutboxFor, query, queryOne, uniqueId, type Cleanup } from './db';
import { purgeEmails } from './mail';

export const FUNCTIONS_URL = `${SUPABASE_URL}/functions/v1`;
export const MOCK_URL = `${FUNCTIONS_URL}/dev-mock-gateway`;
export const ITN_URL = `${FUNCTIONS_URL}/payfast-itn`;
/** Receipt numbers are assigned by the database: JRTV-<year>-<6 digits>. */
export const RECEIPT_RE = /^JRTV-(\d{4})-\d{6}$/;

/** The gateway secrets from dev/functions.env (to prove they never reach the frontend). Node only. */
export function paymentSecrets(): { merchantId: string; merchantKey: string; passphrase: string } {
  const text = readFileSync(path.join(PROJECT_ROOT, 'dev/functions.env'), 'utf8');
  const get = (k: string) => {
    const m = new RegExp(`^${k}=(.*)$`, 'm').exec(text);
    if (!m || !m[1]!.trim()) throw new Error(`dev/functions.env has no ${k}`);
    return m[1]!.trim().replace(/^(['"])(.*)\1$/, '$2');
  };
  return { merchantId: get('PAYFAST_MERCHANT_ID'), merchantKey: get('PAYFAST_MERCHANT_KEY'), passphrase: get('PAYFAST_PASSPHRASE') };
}

/** Format like the site's formatMoney (en-ZA rand). */
export function zar(cents: number): string {
  return new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR', minimumFractionDigits: cents % 100 === 0 ? 0 : 2 }).format(cents / 100);
}

// ------------------------------------------------------------------ reference data

export interface CategoryRow {
  id: string;
  slug: string;
  name: string;
}

/** An active partnership category of our own, so no test depends on seed rows. Deleted by `cleanup`. */
export async function insertCategory(cleanup: Cleanup): Promise<CategoryRow> {
  const id = uniqueId();
  const row = await queryOne<CategoryRow & Record<string, unknown>>(
    `insert into public.partnership_categories (slug, name, description, sort_order, is_active)
     values ($1, $2, 'E2E giving category', 999, true) returning id, slug, name`,
    [`e2e-giving-${id}`, `E2E Outreach ${id}`],
  );
  cleanup.add(() => query('delete from public.partnership_categories where id = $1', [row!.id]));
  return row!;
}

// ------------------------------------------------------------------ edge functions

export interface FnResult<T = Record<string, unknown>> {
  status: number;
  json: T;
}

/** POST a JSON body to an edge function as anon (or as a member with `token`). */
export async function callFunction<T = Record<string, unknown>>(name: string, body: unknown, token?: string): Promise<FnResult<T>> {
  const res = await fetch(`${FUNCTIONS_URL}/${name}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token ?? ANON_KEY}`, apikey: ANON_KEY, 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json: json as T };
}

export interface CheckoutRedirect {
  url: string;
  method: string;
  fields: Record<string, string>;
}
export interface CheckoutOk {
  reference: string;
  redirect: CheckoutRedirect;
}

export interface GiftInput {
  email: string;
  categoryId: string;
  amountCents?: number;
  frequency?: 'once' | 'monthly' | 'annual';
  firstName?: string;
  lastName?: string;
}

/** A valid create-checkout body. */
export function giftBody(g: GiftInput): Record<string, unknown> {
  return {
    amount_cents: g.amountCents ?? 25_000,
    currency: 'ZAR',
    frequency: g.frequency ?? 'once',
    category_id: g.categoryId,
    donor: { first_name: g.firstName ?? 'Thandi', last_name: g.lastName ?? 'Nkosi', email: g.email },
    display_publicly: false,
    receive_updates: false,
  };
}

/** create-checkout that must succeed. */
export async function startCheckout(g: GiftInput, token?: string): Promise<CheckoutOk> {
  const r = await callFunction<CheckoutOk>('create-checkout', giftBody(g), token);
  if (r.status !== 200 || !r.json.reference) throw new Error(`create-checkout: ${r.status} ${JSON.stringify(r.json)}`);
  return r.json;
}

/**
 * What a donor does on the hosted page, without a browser: post the signed form to the mock gateway, then press
 * Pay / Fail / Cancel. The mock sends the ITN server-to-server BEFORE it answers, like PayFast. Returns the URL the
 * browser would be sent to (return_url or cancel_url).
 */
export async function completeAtMock(redirect: CheckoutRedirect, outcome: 'pay' | 'fail' | 'cancel'): Promise<string> {
  const form = new URLSearchParams(Object.entries(redirect.fields)).toString();
  const page = await fetch(redirect.url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form });
  const html = await page.text();
  if (page.status !== 200) throw new Error(`mock /eng/process: ${page.status} ${html.slice(0, 300)}`);
  const session = /name="session" value="([^"]+)"/.exec(html)?.[1];
  if (!session) throw new Error('mock payment page has no session');
  const res = await fetch(`${MOCK_URL}/eng/complete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ session: session.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&'), outcome }).toString(),
    redirect: 'manual',
  });
  await res.body?.cancel();
  const location = res.headers.get('location');
  if (res.status !== 303 || !location) throw new Error(`mock /eng/complete: ${res.status}`);
  return location;
}

/** POST a JSON dev helper of the mock gateway (/dev/recurring, /dev/replay, /dev/itn, /dev/subscriptions…). */
export async function mockDev<T = Record<string, unknown>>(route: string, body: unknown = {}): Promise<FnResult<T>> {
  const res = await fetch(`${MOCK_URL}/dev/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, json: (await res.json()) as T };
}

/** Make the validate postback fail ('error' = HTTP 503) or restore it ('off'). Global for the shared stack: keep it brief. */
export async function setValidateOutage(mode: 'error' | 'off'): Promise<void> {
  const r = await mockDev('validate-outage', { mode });
  if (r.status !== 200) throw new Error(`validate-outage ${mode}: ${r.status}`);
}

export function newPfPaymentId(): string {
  return `${Date.now()}${Math.floor(Math.random() * 1000)}`.slice(-12);
}

/** The ITN fields PayFast (and the mock) send for a checkout, in PayFast's order. */
export function itnFields(
  checkout: Record<string, string>,
  opts: { status: 'COMPLETE' | 'FAILED' | 'CANCELLED'; pfPaymentId?: string; amountGross?: string; reference?: string; token?: string },
): Array<[string, string]> {
  const cents = Math.round(Number(checkout.amount) * 100);
  const fee = Math.min(cents, Math.round(cents * 0.035) + 200);
  const dec = (c: number) => (c / 100).toFixed(2);
  const pairs: Array<[string, string]> = [
    ['m_payment_id', opts.reference ?? checkout.m_payment_id ?? ''],
    ['pf_payment_id', opts.pfPaymentId ?? newPfPaymentId()],
    ['payment_status', opts.status],
    ['item_name', checkout.item_name ?? ''],
    ['item_description', checkout.item_description ?? ''],
    ['amount_gross', opts.amountGross ?? dec(cents)],
    ['amount_fee', `-${dec(fee)}`],
    ['amount_net', dec(cents - fee)],
  ];
  for (let i = 1; i <= 5; i++) pairs.push([`custom_str${i}`, checkout[`custom_str${i}`] ?? '']);
  for (let i = 1; i <= 5; i++) pairs.push([`custom_int${i}`, checkout[`custom_int${i}`] ?? '']);
  pairs.push(
    ['name_first', checkout.name_first ?? ''],
    ['name_last', checkout.name_last ?? ''],
    ['email_address', checkout.email_address ?? ''],
    ['merchant_id', checkout.merchant_id ?? ''],
  );
  if (opts.token) pairs.push(['token', opts.token], ['billing_date', new Date().toISOString().slice(0, 10)]);
  return pairs;
}

/**
 * Have the mock gateway sign (with the real passphrase) and send an ITN to payfast-itn. `register: false` makes the
 * validate postback answer INVALID for it. Returns the HTTP status payfast-itn answered.
 */
export async function sendSignedItn(pairs: Array<[string, string]>, opts: { register?: boolean } = {}): Promise<number> {
  const r = await mockDev<{ notify_status: number }>('itn', { fields: pairs, register: opts.register ?? true });
  if (r.status !== 200) throw new Error(`mock /dev/itn: ${r.status} ${JSON.stringify(r.json)}`);
  return r.json.notify_status;
}

/** POST a raw form body straight to payfast-itn, as any anonymous caller could. */
export async function postItnRaw(pairs: Array<[string, string]>): Promise<{ status: number; text: string }> {
  const body = pairs.map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%20/g, '+')}`).join('&');
  const res = await fetch(ITN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  return { status: res.status, text: await res.text() };
}

/** The scheduler's reconcile call (docs/PAYMENTS.md §6.1). */
export async function reconcile(minAgeMs = 0): Promise<{ ok: boolean; examined: number; processed: number }> {
  if (!CRON_SECRET) throw new Error('CRON_SECRET is not set in dev/functions.env');
  const res = await fetch(`${ITN_URL}/reconcile`, {
    method: 'POST',
    headers: { 'x-cron-secret': CRON_SECRET, 'Content-Type': 'application/json' },
    body: JSON.stringify({ min_age_ms: minAgeMs }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`reconcile: ${res.status} ${text}`);
  return JSON.parse(text);
}

// ------------------------------------------------------------------ database readers

export interface DonationDb {
  id: string;
  status: string;
  amount_cents: string;
  currency: string;
  frequency: string;
  receipt_number: string | null;
  user_id: string | null;
  subscription_id: string | null;
  partner_id: string | null;
  provider: string;
  provider_payment_id: string | null;
  donor_email: string | null;
  donor_name: string | null;
  paid_at: Date | null;
  refunded_amount_cents: string;
  metadata: Record<string, unknown>;
  created_at: Date;
}

export async function donation(id: string): Promise<DonationDb | undefined> {
  return queryOne<DonationDb & Record<string, unknown>>('select * from public.donations where id = $1', [id]);
}

/** Every donation for a donor email, oldest first. */
export async function donationsFor(email: string): Promise<DonationDb[]> {
  return query<DonationDb & Record<string, unknown>>('select * from public.donations where lower(donor_email) = lower($1) order by created_at, id', [email]);
}

export interface SubscriptionDb {
  id: string;
  status: string;
  user_id: string | null;
  amount_cents: string;
  frequency: string;
  failure_count: number;
  started_at: Date | null;
  last_payment_at: Date | null;
  next_billing_date: Date | null;
  cancel_requested_at: Date | null;
  cancelled_at: Date | null;
  cancellation_reason: string | null;
}

export async function subscriptionsFor(email: string): Promise<SubscriptionDb[]> {
  return query<SubscriptionDb & Record<string, unknown>>('select * from public.subscriptions where lower(donor_email) = lower($1) order by created_at', [email]);
}

export async function subscriptionToken(subscriptionId: string): Promise<string> {
  const r = await queryOne<{ token: string }>('select token from public.subscription_provider_tokens where subscription_id = $1', [subscriptionId]);
  if (!r) throw new Error(`no provider token for subscription ${subscriptionId}`);
  return r.token;
}

export interface PaymentEventDb {
  id: string;
  event_id: string;
  donation_id: string | null;
  subscription_id: string | null;
  payload: Record<string, unknown>;
  signature_verified: boolean;
  processed_at: Date | null;
  processing_error: string | null;
}

/** payment_events for a merchant reference (by link or by the m_payment_id in the payload). */
export async function paymentEventsFor(reference: string): Promise<PaymentEventDb[]> {
  return query<PaymentEventDb & Record<string, unknown>>(
    `select * from public.payment_events where donation_id::text = $1 or payload->>'m_payment_id' = $1 order by received_at, id`,
    [reference],
  );
}

// ------------------------------------------------------------------ cleanup

/**
 * Delete every giving row for these donor emails (and extra merchant references used in hand-made ITNs):
 * payment events, refund requests, donations, subscriptions (+ tokens), partners, offers, outbox rows, Mailpit mail.
 */
export async function deleteGivingData(emails: string[], extraRefs: string[] = []): Promise<void> {
  const lower = emails.map((e) => e.toLowerCase());
  const dons = await query<{ id: string }>('select id from public.donations where lower(donor_email) = any($1)', [lower]);
  const subs = await query<{ id: string }>('select id from public.subscriptions where lower(donor_email) = any($1)', [lower]);
  const donIds = dons.map((d) => d.id);
  const subIds = subs.map((s) => s.id);
  const refs = [...donIds, ...extraRefs];
  await query(
    `delete from public.payment_events
      where donation_id = any($1::uuid[]) or subscription_id = any($2::uuid[]) or payload->>'m_payment_id' = any($3::text[])`,
    [donIds, subIds, refs],
  );
  await query('delete from public.refund_requests where donation_id = any($1::uuid[])', [donIds]);
  await query('delete from public.donations where id = any($1::uuid[]) or subscription_id = any($2::uuid[])', [donIds, subIds]);
  await query('delete from public.subscriptions where id = any($1::uuid[])', [subIds]);
  await query('delete from public.partners where lower(email) = any($1)', [lower]);
  await query('delete from public.partnership_offers where lower(email) = any($1)', [lower]);
  await deleteOutboxFor(...emails);
  for (const e of emails) await purgeEmails(e);
}
