// Database helpers shared by the payment functions: partners, emails, subscription cancellation.
// All of these run with the service-role client, AFTER the caller / notification has been verified.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { siteUrl } from './config.ts';
import { guestCancelLink } from './guest-link.ts';
import type { PaymentProvider } from './provider.ts';

export const DONATION_COLUMNS =
  'id, status, receipt_number, user_id, partner_id, subscription_id, donor_name, donor_email, donor_phone, donor_country, ' +
  'display_preference, receive_updates, partnership_category_id, project_id, amount_cents, currency, frequency, provider, ' +
  'provider_payment_id, paid_at, refunded_amount_cents, metadata, abandoned_at';

export const SUBSCRIPTION_COLUMNS =
  'id, user_id, partner_id, donor_name, donor_email, partnership_category_id, project_id, amount_cents, currency, frequency, ' +
  'status, provider, provider_subscription_id, next_billing_date, started_at, last_payment_at, failure_count, ' +
  'cancel_requested_at, cancelled_at, cancellation_reason, metadata, abandoned_at';

export interface DonationRow {
  id: string;
  status: 'pending' | 'paid' | 'failed' | 'cancelled' | 'refunded';
  receipt_number: string | null;
  user_id: string | null;
  partner_id: string | null;
  subscription_id: string | null;
  donor_name: string | null;
  donor_email: string | null;
  donor_phone: string | null;
  donor_country: string | null;
  display_preference: 'public_name' | 'anonymous';
  receive_updates: boolean;
  partnership_category_id: string | null;
  project_id: string | null;
  amount_cents: number;
  currency: string;
  frequency: 'once' | 'monthly' | 'annual';
  provider: string;
  provider_payment_id: string | null;
  paid_at: string | null;
  refunded_amount_cents: number;
  metadata: Record<string, unknown>;
  /** Set when the gift was expired as an abandoned checkout (docs/PAYMENTS.md §6.2). */
  abandoned_at?: string | null;
}

export interface SubscriptionRow {
  id: string;
  user_id: string | null;
  partner_id: string | null;
  donor_name: string | null;
  donor_email: string | null;
  partnership_category_id: string | null;
  project_id: string | null;
  amount_cents: number;
  currency: string;
  frequency: 'monthly' | 'annual';
  status: 'pending' | 'active' | 'paused' | 'past_due' | 'cancelled';
  provider: string;
  provider_subscription_id: string | null;
  next_billing_date: string | null;
  started_at: string | null;
  last_payment_at: string | null;
  failure_count: number;
  cancel_requested_at: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  metadata: Record<string, unknown>;
  /** Set when the recurring gift was expired because its first payment never arrived. */
  abandoned_at?: string | null;
}

/** Expired as an abandoned checkout: cancelled by the system, not by a person, and still completable by a late payment. */
export function isAbandoned(row: { status: string; abandoned_at?: string | null }): boolean {
  return row.status === 'cancelled' && !!row.abandoned_at;
}

export async function getDonation(db: SupabaseClient, id: string): Promise<DonationRow | null> {
  const { data, error } = await db.from('donations').select(DONATION_COLUMNS).eq('id', id).maybeSingle();
  if (error) throw error;
  return data as unknown as DonationRow | null;
}

export async function getSubscription(db: SupabaseClient, id: string): Promise<SubscriptionRow | null> {
  const { data, error } = await db.from('subscriptions').select(SUBSCRIPTION_COLUMNS).eq('id', id).maybeSingle();
  if (error) throw error;
  return data as unknown as SubscriptionRow | null;
}

async function nameOf(db: SupabaseClient, table: 'partnership_categories' | 'projects', id: string | null): Promise<string | null> {
  if (!id) return null;
  const { data, error } = await db.from(table).select('name').eq('id', id).maybeSingle();
  if (error) throw error;
  return (data as { name: string } | null)?.name ?? null;
}

/**
 * Find or create the partner record for a paid gift and return its id.
 * Members are matched by user_id; givers without an account by email among partners that have no account.
 * Existing partners keep their details; an opt-in to updates is honoured, an opt-out is not applied from a
 * guest checkout (anyone can type an email address), members manage that preference on their giving page.
 */
export async function ensurePartner(db: SupabaseClient, d: Pick<DonationRow,
  'user_id' | 'donor_name' | 'donor_email' | 'donor_phone' | 'donor_country' | 'partnership_category_id' | 'display_preference' | 'receive_updates'>,
): Promise<string | null> {
  if (!d.donor_email || !d.donor_name) return null;
  const q = db.from('partners').select('id, receive_updates');
  const { data: existing, error } = d.user_id
    ? await q.eq('user_id', d.user_id).maybeSingle()
    : await q.is('user_id', null).eq('email', d.donor_email.toLowerCase()).order('created_at').limit(1).maybeSingle();
  if (error) throw error;
  if (existing) {
    const p = existing as { id: string; receive_updates: boolean };
    if (d.receive_updates && !p.receive_updates) {
      const { error: uerr } = await db.from('partners').update({ receive_updates: true }).eq('id', p.id);
      if (uerr) throw uerr;
    }
    return p.id;
  }
  const { data: created, error: ierr } = await db.from('partners').insert({
    user_id: d.user_id,
    full_name: d.donor_name.slice(0, 150),
    email: d.donor_email,
    phone: d.donor_phone,
    country: d.donor_country,
    partnership_category_id: d.partnership_category_id,
    display_preference: d.display_preference,
    receive_updates: d.receive_updates,
  }).select('id').single();
  if (ierr) {
    // A concurrent notification created it first (partners.user_id is unique): read it back.
    if ((ierr as { code?: string }).code === '23505' && d.user_id) {
      const { data: again, error: aerr } = await db.from('partners').select('id').eq('user_id', d.user_id).single();
      if (aerr) throw aerr;
      return (again as { id: string }).id;
    }
    throw ierr;
  }
  return (created as { id: string }).id;
}

interface EnqueueArgs {
  template_key: string;
  recipient_email: string | null;
  recipient_name: string | null;
  payload: Record<string, unknown>;
  related_table: 'donations' | 'subscriptions';
  related_id: string;
  dedupe_key: string;
}

export async function enqueueEmail(db: SupabaseClient, a: EnqueueArgs): Promise<void> {
  if (!a.recipient_email) return;
  const { error } = await db.rpc('enqueue_email', a);
  if (error) throw error;
}

function manageUrl(userId: string | null): string | null {
  return userId ? `${siteUrl()}/member/giving` : null;
}

/**
 * For a regular gift made without an account: the signed link that lets the giver stop it themselves
 * (guest-link.ts, docs/PAYMENTS.md §4.1). Empty for members, cancelled gifts, or when the feature is not configured.
 */
async function guestCancelFields(
  sub: Pick<SubscriptionRow, 'id' | 'user_id' | 'status' | 'frequency'> | null,
): Promise<{ guest_cancel_url: string | null; guest_cancel_expires_at: string | null }> {
  const link = sub ? await guestCancelLink(sub, siteUrl()) : null;
  return { guest_cancel_url: link?.url ?? null, guest_cancel_expires_at: link?.expiresAt ?? null };
}

export async function emailDonationReceipt(db: SupabaseClient, d: DonationRow, isRecurringCharge: boolean): Promise<void> {
  if (!d.receipt_number || !d.donor_email) return;
  const sub = d.subscription_id && !d.user_id ? await getSubscription(db, d.subscription_id) : null;
  await enqueueEmail(db, {
    template_key: 'donation_receipt',
    recipient_email: d.donor_email,
    recipient_name: d.donor_name,
    related_table: 'donations',
    related_id: d.id,
    dedupe_key: `donation_receipt:${d.id}`,
    payload: {
      donation_id: d.id,
      receipt_number: d.receipt_number,
      amount_cents: d.amount_cents,
      currency: d.currency,
      frequency: d.frequency,
      category_name: await nameOf(db, 'partnership_categories', d.partnership_category_id),
      project_name: await nameOf(db, 'projects', d.project_id),
      paid_at: d.paid_at,
      provider: d.provider,
      donor_name: d.donor_name,
      is_recurring_charge: isRecurringCharge,
      manage_url: manageUrl(d.user_id),
      ...(await guestCancelFields(sub)),
    },
  });
}

export async function emailPartnershipConfirmation(db: SupabaseClient, s: SubscriptionRow): Promise<void> {
  await enqueueEmail(db, {
    template_key: 'partnership_confirmation',
    recipient_email: s.donor_email,
    recipient_name: s.donor_name,
    related_table: 'subscriptions',
    related_id: s.id,
    dedupe_key: `partnership_confirmation:${s.id}`,
    payload: {
      subscription_id: s.id,
      amount_cents: s.amount_cents,
      currency: s.currency,
      frequency: s.frequency,
      category_name: await nameOf(db, 'partnership_categories', s.partnership_category_id),
      project_name: await nameOf(db, 'projects', s.project_id),
      started_at: s.started_at,
      next_billing_date: s.next_billing_date,
      donor_name: s.donor_name,
      manage_url: manageUrl(s.user_id),
      ...(await guestCancelFields(s)),
    },
  });
}

export async function emailRecurringFailed(db: SupabaseClient, s: SubscriptionRow, donationId: string): Promise<void> {
  await enqueueEmail(db, {
    template_key: 'recurring_payment_failed',
    recipient_email: s.donor_email,
    recipient_name: s.donor_name,
    related_table: 'subscriptions',
    related_id: s.id,
    dedupe_key: `recurring_payment_failed:${donationId}`,
    payload: {
      subscription_id: s.id,
      donation_id: donationId,
      amount_cents: s.amount_cents,
      currency: s.currency,
      frequency: s.frequency,
      category_name: await nameOf(db, 'partnership_categories', s.partnership_category_id),
      failure_count: s.failure_count,
      donor_name: s.donor_name,
      give_url: `${siteUrl()}/give?frequency=${s.frequency}`,
      manage_url: manageUrl(s.user_id),
      ...(await guestCancelFields(s)),
    },
  });
}

export async function emailSubscriptionCancelled(db: SupabaseClient, s: SubscriptionRow, by: 'member' | 'finance' | 'gateway' | 'guest'): Promise<void> {
  await enqueueEmail(db, {
    template_key: 'subscription_cancelled',
    recipient_email: s.donor_email,
    recipient_name: s.donor_name,
    related_table: 'subscriptions',
    related_id: s.id,
    dedupe_key: `subscription_cancelled:${s.id}`,
    payload: {
      subscription_id: s.id,
      amount_cents: s.amount_cents,
      currency: s.currency,
      frequency: s.frequency,
      category_name: await nameOf(db, 'partnership_categories', s.partnership_category_id),
      cancelled_at: s.cancelled_at,
      // The giver stopped it themselves either way; the email says "as you asked" for both.
      cancelled_by: by === 'guest' ? 'member' : by,
      donor_name: s.donor_name,
    },
  });
}

export async function emailRefundProcessed(db: SupabaseClient, d: DonationRow, refundCents: number): Promise<void> {
  await enqueueEmail(db, {
    template_key: 'refund_processed',
    recipient_email: d.donor_email,
    recipient_name: d.donor_name,
    related_table: 'donations',
    related_id: d.id,
    dedupe_key: `refund_processed:${d.id}:${d.refunded_amount_cents}`,
    payload: {
      donation_id: d.id,
      receipt_number: d.receipt_number,
      refund_amount_cents: refundCents,
      refunded_amount_cents: d.refunded_amount_cents,
      amount_cents: d.amount_cents,
      currency: d.currency,
      fully_refunded: d.status === 'refunded',
      donor_name: d.donor_name,
    },
  });
}

export class GatewayError extends Error {}

/**
 * Cancel a recurring gift: flag the request, stop it at the gateway (if it ever reached the gateway), then mark it
 * cancelled. Idempotent. If the gateway refuses, the request flag stays and the status is unchanged.
 */
export async function cancelSubscription(
  db: SupabaseClient,
  provider: (id: string) => PaymentProvider,
  sub: SubscriptionRow,
  opts: { by: 'member' | 'finance' | 'guest'; actorId: string | null; reason: string | null },
): Promise<SubscriptionRow> {
  if (sub.status === 'cancelled') return sub;
  const now = new Date().toISOString();
  {
    const patch: Record<string, unknown> = { cancel_requested_at: sub.cancel_requested_at ?? now };
    if (opts.reason) patch.cancellation_reason = opts.reason.slice(0, 1000);
    const { error } = await db.from('subscriptions').update(patch).eq('id', sub.id);
    if (error) throw error;
  }
  const { data: tok, error: terr } = await db.from('subscription_provider_tokens').select('provider, token').eq('subscription_id', sub.id).maybeSingle();
  if (terr) throw terr;
  if (tok) {
    const t = tok as { provider: string; token: string };
    try {
      await provider(t.provider).cancelSubscription(t.token);
    } catch (e) {
      console.error(`[payments] gateway cancel failed for subscription ${sub.id}:`, e);
      throw new GatewayError('The payment provider did not confirm the cancellation. Nothing has changed yet; please try again shortly.');
    }
  }
  const { data, error } = await db.from('subscriptions')
    .update({
      status: 'cancelled',
      cancelled_at: now,
      metadata: { ...sub.metadata, cancelled_by: opts.by, cancelled_by_user: opts.actorId, gateway_cancelled: !!tok },
    })
    .eq('id', sub.id)
    .neq('status', 'cancelled')
    .select(SUBSCRIPTION_COLUMNS)
    .maybeSingle();
  if (error) throw error;
  const updated = (data as unknown as SubscriptionRow | null) ?? (await getSubscription(db, sub.id))!;
  await emailSubscriptionCancelled(db, updated, opts.by);
  return updated;
}
