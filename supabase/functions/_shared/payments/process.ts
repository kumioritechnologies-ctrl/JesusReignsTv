// Applies a verified gateway notification to the database. Provider-agnostic.
// Order of work (docs/PAYMENTS.md §6): record event (idempotency) -> confirm with gateway -> load state ->
// plan (pure, plan.ts) -> apply with compare-and-set updates -> mark event processed -> enqueue emails.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { addBillingPeriod, planNotification, todaySast, type DonationState, type Plan, type SubscriptionEffect } from './plan.ts';
import type { PaymentProvider, VerifiedNotification } from './provider.ts';
import {
  DONATION_COLUMNS,
  type DonationRow,
  emailDonationReceipt,
  emailPartnershipConfirmation,
  emailRecurringFailed,
  emailSubscriptionCancelled,
  ensurePartner,
  getDonation,
  getSubscription,
  isAbandoned,
  SUBSCRIPTION_COLUMNS,
  type SubscriptionRow,
} from './records.ts';
import { storablePayload, withStoredSecrets } from './stored.ts';
import { UUID_RE } from './validation.ts';

export type RecordResult =
  | { state: 'new' | 'retry'; eventRowId: string }
  | { state: 'replay'; eventRowId: string };

/** Store the (signature-verified) event. A processed duplicate is a replay; an unprocessed one is retried. */
export async function recordEvent(db: SupabaseClient, n: VerifiedNotification): Promise<RecordResult> {
  const { data, error } = await db
    .from('payment_events')
    .upsert(
      { provider: n.provider, event_id: n.eventId, event_type: n.eventType, payload: storablePayload(n.raw), signature_verified: true },
      { onConflict: 'provider,event_id', ignoreDuplicates: true },
    )
    .select('id');
  if (error) throw error;
  const inserted = (data as Array<{ id: string }> | null)?.[0];
  if (inserted) return { state: 'new', eventRowId: inserted.id };
  const { data: existing, error: e2 } = await db
    .from('payment_events')
    .select('id, processed_at, handled_at')
    .eq('provider', n.provider)
    .eq('event_id', n.eventId)
    .single();
  if (e2) throw e2;
  const ex = existing as { id: string; processed_at: string | null; handled_at: string | null };
  // Finance closed this exact notification by hand (docs/PAYMENTS.md §5.6): a resend of it is not applied either,
  // or money they refunded or recorded another way would be counted again. A different notification still is.
  return { state: ex.processed_at || ex.handled_at ? 'replay' : 'retry', eventRowId: ex.id };
}

/** What the webhook knows about a notification that failed authentication (AuthenticateResult when ok is false). */
export interface RejectedNotification {
  stage: string;
  reason: string;
  raw: Record<string, string>;
  signatureVerified: boolean;
}

export interface RejectedContext {
  /** Caller address as resolved by clientIp() (may be null). Logged, not stored. */
  sourceIp?: string | null;
  /** Size of the received body in bytes/characters. Logged, not stored. */
  bodyLength?: number;
}

async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * A notification that failed authentication (audit finding sec-app-itn-unauth-write-flood).
 *
 * - Signature NOT verified (stage `parse` before the signature, or `signature`): the body is whatever an anonymous
 *   caller sent, so nothing is written to the database (otherwise anyone could fill payment_events, which finance
 *   reads, with 16 KB rows at no cost). Only a short console.warn summary is logged: stage, reason, source, size,
 *   field count and a SHA-256 of the fields — never the field values.
 * - Signature verified (bad source, foreign merchant, unusable fields): the body was made with our passphrase, so it
 *   came from the gateway (or is a replay of something it sent). It is kept for finance under a DETERMINISTIC id
 *   `rejected:<stage>:<sha256>`, so replaying the same notification adds no new rows; it can still never occupy the
 *   event id of a real event (`pf:…`).
 *
 * Returns whether a row was written (inserted or already present).
 */
export async function recordRejected(
  db: SupabaseClient,
  provider: string,
  rejection: RejectedNotification,
  ctx: RejectedContext = {},
): Promise<{ stored: boolean }> {
  const { stage, reason, raw, signatureVerified } = rejection;
  const digest = await sha256Hex(JSON.stringify(Object.entries(raw)));
  if (!signatureVerified) {
    console.warn(
      `[payments] ${provider} notification rejected (${stage}: ${reason.slice(0, 200)}); not stored. ` +
        `source=${(ctx.sourceIp ?? 'unknown').slice(0, 64)} bytes=${ctx.bodyLength ?? '?'} fields=${Object.keys(raw).length} sha256=${digest}`,
    );
    return { stored: false };
  }
  const { error } = await db.from('payment_events').upsert(
    {
      provider,
      event_id: `rejected:${stage}:${digest}`,
      event_type: `${provider}.rejected`,
      payload: raw,
      signature_verified: true,
      processing_error: `${stage}: ${reason}`.slice(0, 1000),
    },
    { onConflict: 'provider,event_id', ignoreDuplicates: true },
  );
  if (error) {
    console.error('[payments] could not record rejected notification', error);
    return { stored: false };
  }
  return { stored: true };
}

async function finishEvent(
  db: SupabaseClient,
  eventRowId: string,
  patch: { processed: boolean; error?: string | null; donationId?: string | null; subscriptionId?: string | null },
) {
  const row: Record<string, unknown> = { processing_error: patch.error ? patch.error.slice(0, 1000) : null };
  if (patch.processed) row.processed_at = new Date().toISOString();
  if (patch.donationId) row.donation_id = patch.donationId;
  if (patch.subscriptionId) row.subscription_id = patch.subscriptionId;
  const { error } = await db.from('payment_events').update(row).eq('id', eventRowId);
  if (error) console.error('[payments] could not update payment_events', eventRowId, error);
}

export interface ProcessOutcome {
  plan: Plan['kind'] | 'unconfirmed';
  detail?: string;
  /**
   * The event is left unprocessed for a reason that may go away (the gateway could not confirm it yet, a timeout, a
   * database error). The webhook must then answer non-2xx so the gateway resends it, and the reconcile job
   * (reprocessUnprocessedEvents) picks it up as well. False for final outcomes, including deterministic rejections
   * (unknown reference, amount mismatch), which are kept for finance and would fail the same way again.
   */
  retryable: boolean;
}

export async function processEvent(
  db: SupabaseClient,
  provider: PaymentProvider,
  eventRowId: string,
  n: VerifiedNotification,
): Promise<ProcessOutcome> {
  let donationId: string | null = null;
  let subscriptionId: string | null = null;
  try {
    const confirmed = await provider.confirmNotification(n);
    if (!confirmed.ok) {
      await finishEvent(db, eventRowId, { processed: false, error: `not_confirmed: ${confirmed.reason ?? 'gateway did not confirm'}` });
      return { plan: 'unconfirmed', detail: confirmed.reason, retryable: true };
    }

    const donation = UUID_RE.test(n.reference) ? await getDonation(db, n.reference.toLowerCase()) : null;
    const subscription = donation?.subscription_id ? await getSubscription(db, donation.subscription_id) : null;
    const { data: chargeData, error: cerr } = await db
      .from('donations')
      .select(DONATION_COLUMNS)
      .eq('provider', n.provider)
      .eq('provider_payment_id', n.providerPaymentId)
      .maybeSingle();
    if (cerr) throw cerr;
    const chargeRow = chargeData as unknown as DonationRow | null;
    donationId = chargeRow?.id ?? donation?.id ?? null;
    subscriptionId = subscription?.id ?? null;

    const plan = planNotification(n, {
      donation: donation ? ({ ...donation, abandoned: isAbandoned(donation) } as DonationState) : null,
      subscription: subscription ? { ...subscription, abandoned: isAbandoned(subscription) } : null,
      chargeRow: chargeRow as DonationState | null,
    });

    switch (plan.kind) {
      case 'reject':
        console.warn(`[payments] ${n.eventId} rejected: ${plan.reason}`);
        await finishEvent(db, eventRowId, { processed: false, error: plan.reason, donationId, subscriptionId });
        return { plan: plan.kind, detail: plan.reason, retryable: false };

      case 'noop': {
        if (plan.alreadyApplied) {
          // An earlier attempt at this event changed the charge but may not have finished the follow-up work.
          const a = plan.alreadyApplied;
          const current = await getDonation(db, a.donationId);
          if (!current || current.status !== a.to) throw new Error(`donation ${a.donationId} is no longer ${a.to}`);
          donationId = current.id;
          const after = await afterCharge(db, provider, n, current, subscription, a.subscription);
          const note = after.metadata?.gateway_cancel_error as string | undefined;
          await finishEvent(db, eventRowId, { processed: true, error: note ?? null, donationId, subscriptionId });
          if (after.status === 'paid') await emailDonationReceipt(db, after, a.recurringCharge);
          return { plan: plan.kind, detail: `${plan.note}; follow-up work re-run`, retryable: false };
        }
        await finishEvent(db, eventRowId, { processed: true, donationId, subscriptionId });
        return { plan: plan.kind, detail: plan.note, retryable: false };
      }

      case 'cancel_subscription': {
        const { data, error } = await db
          .from('subscriptions')
          .update({ status: 'cancelled', cancelled_at: new Date().toISOString(), cancel_requested_at: subscription!.cancel_requested_at ?? new Date().toISOString() })
          .eq('id', plan.subscriptionId)
          .neq('status', 'cancelled')
          .select(SUBSCRIPTION_COLUMNS)
          .maybeSingle();
        if (error) throw error;
        await finishEvent(db, eventRowId, { processed: true, donationId, subscriptionId });
        if (data) await emailSubscriptionCancelled(db, data as unknown as SubscriptionRow, 'gateway');
        return { plan: plan.kind, retryable: false };
      }

      case 'update_donation': {
        const patch: Record<string, unknown> = {
          status: plan.to,
          provider_payment_id: n.providerPaymentId,
          provider_status: n.providerStatus,
        };
        if (plan.to === 'paid') {
          if (n.feeCents !== null) patch.fee_cents = Math.abs(n.feeCents);
          if (n.netCents !== null) patch.net_cents = n.netCents;
        } else {
          patch.failure_reason = 'The payment was not approved by the payment provider.';
        }
        const { data, error } = await db
          .from('donations')
          .update(patch)
          .eq('id', plan.donationId)
          .eq('status', plan.from)
          .select(DONATION_COLUMNS)
          .maybeSingle();
        if (error) throw error;
        let updated = data as unknown as DonationRow | null;
        if (!updated) {
          // Lost a race with a concurrent delivery of the same notification.
          const now = await getDonation(db, plan.donationId);
          if (now?.status === plan.to) {
            await finishEvent(db, eventRowId, { processed: true, donationId, subscriptionId });
            return { plan: 'noop', detail: 'applied concurrently', retryable: false };
          }
          throw new Error(`donation ${plan.donationId} changed concurrently (now ${now?.status})`);
        }
        donationId = updated.id;
        updated = await afterCharge(db, provider, n, updated, subscription, plan.subscription);
        const note = updated.metadata?.gateway_cancel_error as string | undefined;
        await finishEvent(db, eventRowId, { processed: true, error: note ?? null, donationId, subscriptionId });
        if (updated.status === 'paid') await emailDonationReceipt(db, updated, plan.recurringCharge);
        return { plan: plan.kind, retryable: false };
      }

      case 'insert_charge': {
        const first = donation!;
        const sub = subscription!;
        const row: Record<string, unknown> = {
          user_id: sub.user_id ?? first.user_id,
          partner_id: sub.partner_id ?? first.partner_id,
          subscription_id: sub.id,
          donor_name: first.donor_name,
          donor_email: first.donor_email,
          donor_phone: first.donor_phone,
          donor_country: first.donor_country,
          display_preference: first.display_preference,
          receive_updates: first.receive_updates,
          partnership_category_id: sub.partnership_category_id,
          project_id: sub.project_id,
          amount_cents: plan.amountCents,
          currency: sub.currency,
          frequency: sub.frequency,
          status: plan.to,
          provider: n.provider,
          provider_payment_id: n.providerPaymentId,
          provider_status: n.providerStatus,
          metadata: { recurring_charge: true, initial_donation_id: first.id },
        };
        if (plan.to === 'paid') {
          if (n.feeCents !== null) row.fee_cents = Math.abs(n.feeCents);
          if (n.netCents !== null) row.net_cents = n.netCents;
        } else {
          row.failure_reason = 'The recurring payment was not approved by the payment provider.';
        }
        const { data, error } = await db.from('donations').insert(row).select(DONATION_COLUMNS).single();
        if (error) {
          if ((error as { code?: string }).code === '23505') {
            await finishEvent(db, eventRowId, { processed: true, donationId, subscriptionId });
            return { plan: 'noop', detail: 'charge inserted concurrently', retryable: false };
          }
          throw error;
        }
        let inserted = data as unknown as DonationRow;
        donationId = inserted.id;
        inserted = await afterCharge(db, provider, n, inserted, sub, plan.subscription);
        const note = inserted.metadata?.gateway_cancel_error as string | undefined;
        await finishEvent(db, eventRowId, { processed: true, error: note ?? null, donationId, subscriptionId });
        if (inserted.status === 'paid') await emailDonationReceipt(db, inserted, true);
        return { plan: plan.kind, retryable: false };
      }
    }
  } catch (err) {
    console.error(`[payments] processing ${n.eventId} failed`, err);
    const msg = err instanceof Error ? err.message : typeof err === 'object' && err && 'message' in err ? String((err as { message: unknown }).message) : String(err);
    await finishEvent(db, eventRowId, { processed: false, error: `processing_failed: ${msg}`, donationId, subscriptionId });
    return { plan: 'reject', detail: msg, retryable: true };
  }
}

/** Partner linking and subscription bookkeeping after a charge row changed. Returns the (possibly updated) donation. */
async function afterCharge(
  db: SupabaseClient,
  provider: PaymentProvider,
  n: VerifiedNotification,
  d: DonationRow,
  sub: SubscriptionRow | null,
  effect: SubscriptionEffect | null,
): Promise<DonationRow> {
  let partnerId = d.partner_id;
  if (d.status === 'paid') {
    partnerId = partnerId ?? (await ensurePartner(db, d));
    if (partnerId && d.partner_id !== partnerId) {
      const { error } = await db.from('donations').update({ partner_id: partnerId }).eq('id', d.id);
      if (error) throw error;
      d = { ...d, partner_id: partnerId };
    }
  }
  if (!sub || !effect) return d;

  if (effect.kind === 'payment_failed') {
    // failure_count = failed charges since the last successful one. Counted from the rows rather than incremented,
    // so re-running this after a partial failure (or for a concurrent duplicate delivery) cannot double-count.
    let q = db.from('donations').select('id', { count: 'exact', head: true }).eq('subscription_id', sub.id).eq('status', 'failed');
    if (sub.last_payment_at) q = q.gt('created_at', sub.last_payment_at);
    const { count, error: countErr } = await q;
    if (countErr) throw countErr;
    const failure = Math.max(count ?? 0, 1);
    const patch: Record<string, unknown> = { failure_count: failure };
    if (sub.status === 'active') patch.status = 'past_due';
    const { data, error } = await db.from('subscriptions').update(patch).eq('id', sub.id).select(SUBSCRIPTION_COLUMNS).single();
    if (error) throw error;
    if (!effect.firstPayment) await emailRecurringFailed(db, data as unknown as SubscriptionRow, d.id);
    return d;
  }

  // activate_or_renew
  const nowIso = new Date().toISOString();
  const patch: Record<string, unknown> = {
    last_payment_at: nowIso,
    failure_count: 0,
    next_billing_date: addBillingPeriod(todaySast(), sub.frequency),
  };
  if (partnerId && !sub.partner_id) patch.partner_id = partnerId;
  // A subscription that was only expired as abandoned (nobody asked to cancel it) comes back to life when its
  // first payment arrives late. One cancelled by a person stays cancelled (and is stopped at the gateway below).
  if (sub.status !== 'cancelled' || (isAbandoned(sub) && !sub.cancel_requested_at)) patch.status = 'active';
  // Once it has been paid it is no longer "never paid": clear the stamp, so that a later cancellation by the giver
  // or finance is not shown as an abandoned checkout (and is stopped at the gateway like any other cancelled gift).
  if (isAbandoned(sub) && patch.status === 'active') patch.abandoned_at = null;
  if (effect.firstPayment) {
    patch.started_at = sub.started_at ?? nowIso;
    patch.provider_subscription_id = sub.provider_subscription_id ?? n.providerPaymentId;
  }
  const { data: updatedSub, error } = await db.from('subscriptions').update(patch).eq('id', sub.id).select(SUBSCRIPTION_COLUMNS).single();
  if (error) throw error;
  if (effect.storeToken && n.subscriptionToken) {
    const { error: terr } = await db
      .from('subscription_provider_tokens')
      .upsert({ subscription_id: sub.id, provider: n.provider, token: n.subscriptionToken }, { onConflict: 'subscription_id' });
    if (terr) throw terr;
  }
  // Dedupe key partnership_confirmation:<subscription_id>: safe to reach again when follow-up work is re-run.
  if (effect.firstPayment && (updatedSub as unknown as SubscriptionRow).status === 'active') {
    await emailPartnershipConfirmation(db, updatedSub as unknown as SubscriptionRow);
  }

  // The donor (or finance) cancelled before the gateway had a token for us: stop it at the gateway now.
  if (effect.cancelAtGateway && n.subscriptionToken) {
    try {
      await provider.cancelSubscription(n.subscriptionToken);
      const { error: cerr } = await db
        .from('subscriptions')
        .update({ status: 'cancelled', cancelled_at: (updatedSub as unknown as SubscriptionRow).cancelled_at ?? nowIso })
        .eq('id', sub.id);
      if (cerr) throw cerr;
    } catch (e) {
      const msg = `paid after cancellation was requested; gateway cancel failed: ${e instanceof Error ? e.message : String(e)}`;
      console.error(`[payments] subscription ${sub.id}: ${msg}`);
      d = { ...d, metadata: { ...d.metadata, gateway_cancel_error: msg } };
    }
  }
  return d;
}

export interface ReprocessOptions {
  /** Re-process just this payment_events row (finance "retry" button). */
  eventRowId?: string;
  /** Leave events younger than this alone: their first delivery may still be in flight. Default 2 minutes. */
  minAgeMs?: number;
  /** Give up on events older than this (they stay listed for finance). Default 7 days. */
  maxAgeMs?: number;
  /** At most this many events per run. Default 25. */
  limit?: number;
  now?: Date;
}

export interface ReprocessResult {
  examined: number;
  processed: number;
  /** Events still unprocessed after this run: these need a person (finance) to look at them. */
  needs_attention: Array<{ event_row_id: string; event_id: string; error: string | null; received_at: string }>;
}

/** Errors that may succeed on another attempt. Deterministic rejections (amount mismatch, …) are not retried. */
export function isRetryableError(processingError: string | null): boolean {
  return processingError === null || processingError.startsWith('not_confirmed:') || processingError.startsWith('processing_failed:');
}

/**
 * The backstop for notifications whose processing failed (gateway confirmation unavailable, database error, …):
 * re-runs them from the stored, already-authenticated payload. Called by the scheduler (payfast-itn/reconcile with
 * the CRON_SECRET) and by finance (admin-finance reprocess_payment_events). Safe to run concurrently with webhook
 * deliveries and with itself: every write is a compare-and-set or keyed on a unique constraint (docs/PAYMENTS.md §6).
 */
export async function reprocessUnprocessedEvents(
  db: SupabaseClient,
  providerFor: (id: string) => PaymentProvider,
  opts: ReprocessOptions = {},
): Promise<ReprocessResult> {
  const now = opts.now ?? new Date();
  let q = db
    .from('payment_events')
    .select('id, provider, event_id, payload, processing_error, received_at')
    .is('processed_at', null)
    .eq('signature_verified', true)
    .not('event_id', 'like', 'rejected:%');
  if (opts.eventRowId) {
    q = q.eq('id', opts.eventRowId);
  } else {
    // Finance marked it as dealt with by hand (refunded at the gateway, recorded another way): the job must not
    // apply it behind their back days later. Only the gateway resending it, or nothing, changes the gift after that.
    q = q
      .is('handled_at', null)
      .lte('received_at', new Date(now.getTime() - (opts.minAgeMs ?? 2 * 60_000)).toISOString())
      .gte('received_at', new Date(now.getTime() - (opts.maxAgeMs ?? 7 * 24 * 3600_000)).toISOString())
      .order('received_at', { ascending: true })
      .limit(Math.min(Math.max(opts.limit ?? 25, 1), 100));
  }
  const { data, error } = await q;
  if (error) throw error;
  type Row = { id: string; provider: string; event_id: string; payload: Record<string, unknown>; processing_error: string | null; received_at: string };
  const rows = ((data ?? []) as Row[]).filter((r) => opts.eventRowId || isRetryableError(r.processing_error));

  // The token and signature are kept apart from the finance-readable payload (payment_event_secrets, service_role
  // only); they are needed to re-verify the stored notification.
  const secrets = new Map<string, unknown>();
  if (rows.length > 0) {
    const { data: sec, error: serr } = await db
      .from('payment_event_secrets')
      .select('payment_event_id, fields')
      .in('payment_event_id', rows.map((r) => r.id));
    if (serr) throw serr;
    for (const s of (sec ?? []) as Array<{ payment_event_id: string; fields: unknown }>) secrets.set(s.payment_event_id, s.fields);
  }

  const result: ReprocessResult = { examined: rows.length, processed: 0, needs_attention: [] };
  for (const row of rows) {
    let outcome: ProcessOutcome | null = null;
    let err: string | null = row.processing_error;
    try {
      const provider = providerFor(row.provider);
      const n = await provider.notificationFromStored(withStoredSecrets(row.payload ?? {}, secrets.get(row.id)));
      if (!n || n.eventId !== row.event_id) {
        err = `reprocess_unavailable: the stored notification could not be re-verified${row.processing_error ? ` (earlier: ${row.processing_error})` : ''}`;
        await finishEvent(db, row.id, { processed: false, error: err });
      } else {
        outcome = await processEvent(db, provider, row.id, n);
        console.log(`[payments] reprocessed ${row.event_id}: ${outcome.plan}${outcome.detail ? ` (${outcome.detail})` : ''}`);
      }
    } catch (e) {
      err = `processing_failed: ${e instanceof Error ? e.message : String(e)}`;
      console.error(`[payments] reprocessing ${row.event_id} failed`, e);
    }
    const { data: after } = await db.from('payment_events').select('processed_at, processing_error').eq('id', row.id).maybeSingle();
    const a = after as { processed_at: string | null; processing_error: string | null } | null;
    if (a?.processed_at) result.processed += 1;
    else result.needs_attention.push({ event_row_id: row.id, event_id: row.event_id, error: a?.processing_error ?? err ?? outcome?.detail ?? null, received_at: row.received_at });
  }
  return result;
}
