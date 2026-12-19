// Finance operations that must not be done from the browser. finance_manager / super_admin only, checked
// server-side on every call. Contract: docs/PAYMENTS.md §5.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { adminClient, requireRole } from '../_shared/auth.ts';
import { ownHandler } from '../_shared/dispatch.ts';
import { handle, HttpError, json, readJson } from '../_shared/http.ts';
import { todaySast } from '../_shared/payments/plan.ts';
import { reprocessUnprocessedEvents } from '../_shared/payments/process.ts';
import { getProvider } from '../_shared/payments/providers.ts';
import {
  cancelSubscription,
  DONATION_COLUMNS,
  type DonationRow,
  emailDonationReceipt,
  emailRefundProcessed,
  ensurePartner,
  GatewayError,
  getDonation,
  getSubscription,
} from '../_shared/payments/records.ts';
import { bool, donor, optStr, optUuid, pastOrTodayDate, uuid, ValidationError } from '../_shared/payments/validation.ts';

const DB_MAX_CENTS = 100_000_000_000;

function positiveCents(v: unknown, field: string, max: number): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v <= 0) throw new ValidationError('Enter a whole number of cents greater than zero.', field);
  if (v > max) throw new ValidationError('That amount is too large.', field);
  return v;
}

async function recordManualDonation(db: SupabaseClient, actorId: string, body: Record<string, unknown>) {
  const provider = body.provider;
  if (provider !== 'eft' && provider !== 'manual') throw new ValidationError('Choose EFT / bank transfer or other manual gift.', 'provider');
  const amount = positiveCents(body.amount_cents, 'amount_cents', DB_MAX_CENTS);
  const currency = body.currency === undefined ? 'ZAR' : body.currency;
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) throw new ValidationError('Currency must be a 3-letter code such as ZAR.', 'currency');
  const categoryId = uuid(body.category_id, 'category_id', 'Partnership category');
  const projectId = optUuid(body.project_id, 'project_id', 'Project');
  const d = donor(body.donor, { emailRequired: false });
  const displayPublicly = bool(body.display_publicly, 'display_publicly', 'Public name choice');
  const receiveUpdates = bool(body.receive_updates, 'receive_updates', 'Updates choice');
  const receivedOn = pastOrTodayDate(body.received_on, 'received_on', todaySast());
  const bankRef = optStr(body.bank_reference, 'bank_reference', 100, 'Bank reference');
  const note = optStr(body.note, 'note', 1000, 'Note');
  const sendReceipt = bool(body.send_receipt, 'send_receipt', 'Send receipt');
  if (sendReceipt && !d.email) throw new ValidationError('An email address is needed to send a receipt.', 'donor.email');

  const { data: cat, error: cerr } = await db.from('partnership_categories').select('id').eq('id', categoryId).maybeSingle();
  if (cerr) throw cerr;
  if (!cat) throw new ValidationError('That partnership category does not exist.', 'category_id');
  if (projectId) {
    const { data: proj, error: perr } = await db.from('projects').select('id').eq('id', projectId).maybeSingle();
    if (perr) throw perr;
    if (!proj) throw new ValidationError('That project does not exist.', 'project_id');
  }

  const row = {
    donor_name: `${d.first_name} ${d.last_name}`.slice(0, 150),
    donor_email: d.email || null,
    donor_phone: d.phone,
    donor_country: d.country,
    display_preference: displayPublicly ? 'public_name' : 'anonymous',
    receive_updates: receiveUpdates,
    partnership_category_id: categoryId,
    project_id: projectId,
    amount_cents: amount,
    currency,
    frequency: 'once',
    status: 'paid',
    provider,
    provider_payment_id: bankRef,
    provider_status: 'RECORDED_BY_FINANCE',
    paid_at: `${receivedOn}T12:00:00+02:00`,
    metadata: { source: 'admin', recorded_by: actorId, received_on: receivedOn, note },
  };
  const { data, error } = await db.from('donations').insert(row).select(DONATION_COLUMNS).single();
  if (error) {
    if ((error as { code?: string }).code === '23505') {
      throw new HttpError(409, 'A gift with this bank reference has already been recorded.', 'conflict');
    }
    throw error;
  }
  let donation = data as unknown as DonationRow;
  const partnerId = await ensurePartner(db, { ...donation, user_id: null });
  if (partnerId) {
    const { error: uerr } = await db.from('donations').update({ partner_id: partnerId }).eq('id', donation.id);
    if (uerr) throw uerr;
    donation = { ...donation, partner_id: partnerId };
  }
  if (sendReceipt) await emailDonationReceipt(db, donation, false);
  return { ok: true, donation_id: donation.id, receipt_number: donation.receipt_number };
}

async function markRefunded(db: SupabaseClient, actorId: string, body: Record<string, unknown>) {
  const donationId = uuid(body.donation_id, 'donation_id', 'Donation');
  const refundRequestId = optUuid(body.refund_request_id, 'refund_request_id', 'Refund request');
  const providerRefundId = optStr(body.provider_refund_id, 'provider_refund_id', 200, 'Refund reference');
  const note = optStr(body.note, 'note', 1000, 'Note');

  const d = await getDonation(db, donationId);
  if (!d) throw new HttpError(404, 'Donation not found.', 'not_found');
  if (d.status !== 'paid') throw new HttpError(409, `Only paid donations can be refunded (this one is ${d.status}).`, 'conflict');
  const remaining = d.amount_cents - d.refunded_amount_cents;
  const amount = body.amount_cents === undefined || body.amount_cents === null ? remaining : positiveCents(body.amount_cents, 'amount_cents', remaining);
  if (amount <= 0) throw new HttpError(409, 'This donation has nothing left to refund.', 'conflict');

  if (refundRequestId) {
    const { data: rr, error } = await db.from('refund_requests').select('id, status, donation_id').eq('id', refundRequestId).maybeSingle();
    if (error) throw error;
    const r = rr as { id: string; status: string; donation_id: string } | null;
    if (!r || r.donation_id !== d.id) throw new HttpError(404, 'Refund request not found for this donation.', 'not_found');
    if (r.status !== 'approved') throw new HttpError(409, 'Approve the refund request before recording the refund.', 'conflict');
  }

  const total = d.refunded_amount_cents + amount;
  const refunds = Array.isArray(d.metadata?.refunds) ? (d.metadata.refunds as unknown[]) : [];
  const patch: Record<string, unknown> = {
    refunded_amount_cents: total,
    metadata: {
      ...d.metadata,
      refunds: [...refunds, { amount_cents: amount, at: new Date().toISOString(), by: actorId, provider_refund_id: providerRefundId, note }],
    },
  };
  if (total === d.amount_cents) patch.status = 'refunded';
  // Compare-and-set on the refunded amount so two finance users cannot double-record.
  const { data, error } = await db
    .from('donations')
    .update(patch)
    .eq('id', d.id)
    .eq('status', 'paid')
    .eq('refunded_amount_cents', d.refunded_amount_cents)
    .select(DONATION_COLUMNS)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(409, 'This donation changed while you were working. Reload and try again.', 'conflict');
  const updated = data as unknown as DonationRow;

  if (refundRequestId) {
    const { error: rerr } = await db
      .from('refund_requests')
      .update({ status: 'processed', processed_at: new Date().toISOString(), provider_refund_id: providerRefundId })
      .eq('id', refundRequestId)
      .eq('status', 'approved');
    if (rerr) throw rerr;
  }
  await emailRefundProcessed(db, updated, amount);
  return { ok: true, donation_id: updated.id, status: updated.status, refunded_amount_cents: updated.refunded_amount_cents };
}

async function resolveRefundRequest(db: SupabaseClient, actorId: string, body: Record<string, unknown>) {
  const id = uuid(body.refund_request_id, 'refund_request_id', 'Refund request');
  const decision = body.decision;
  if (decision !== 'approve' && decision !== 'reject') throw new ValidationError('Decision must be approve or reject.', 'decision');
  const reviewNote = optStr(body.review_note, 'review_note', 2000, 'Review note');
  const status = decision === 'approve' ? 'approved' : 'rejected';
  const { data, error } = await db
    .from('refund_requests')
    .update({ status, review_note: reviewNote, reviewed_by: actorId, reviewed_at: new Date().toISOString() })
    .eq('id', id)
    .eq('status', 'requested')
    .select('id, status')
    .maybeSingle();
  if (error) throw error;
  if (!data) {
    const { data: exists } = await db.from('refund_requests').select('status').eq('id', id).maybeSingle();
    if (!exists) throw new HttpError(404, 'Refund request not found.', 'not_found');
    throw new HttpError(409, `This request has already been ${(exists as { status: string }).status}.`, 'conflict');
  }
  return { ok: true, refund_request_id: id, status };
}

async function cancelSubscriptionAction(db: SupabaseClient, actorId: string, body: Record<string, unknown>) {
  const id = uuid(body.subscription_id, 'subscription_id', 'Subscription');
  const reason = optStr(body.reason, 'reason', 1000, 'Reason');
  const sub = await getSubscription(db, id);
  if (!sub) throw new HttpError(404, 'Subscription not found.', 'not_found');
  try {
    const updated = await cancelSubscription(db, getProvider, sub, { by: 'finance', actorId, reason });
    return { ok: true, subscription_id: id, status: updated.status };
  } catch (e) {
    if (e instanceof GatewayError) throw new HttpError(502, e.message, 'gateway_error');
    throw e;
  }
}

async function reprocessPaymentEvents(db: SupabaseClient, _actorId: string, body: Record<string, unknown>) {
  const eventRowId = optUuid(body.event_row_id, 'event_row_id', 'Payment event');
  if (eventRowId) {
    const { data, error } = await db.from('payment_events').select('id, event_id, processed_at, signature_verified, handled_at').eq('id', eventRowId).maybeSingle();
    if (error) throw error;
    const ev = data as { event_id: string; processed_at: string | null; signature_verified: boolean; handled_at: string | null } | null;
    if (!ev) throw new HttpError(404, 'Payment event not found.', 'not_found');
    if (ev.processed_at) throw new HttpError(409, 'This notification has already been processed.', 'conflict');
    // Marked as dealt with by hand (for example refunded at the gateway): applying it now could record the money twice.
    if (ev.handled_at) throw new HttpError(409, 'This notification has been marked as handled and can no longer be retried.', 'conflict');
    if (!ev.signature_verified || ev.event_id.startsWith('rejected:')) {
      throw new HttpError(409, 'This notification failed authentication and cannot be processed.', 'conflict');
    }
  }
  const result = await reprocessUnprocessedEvents(db, getProvider, eventRowId ? { eventRowId } : {});
  return { ok: true, ...result };
}

/**
 * Finance has dealt with a notification by hand (refunded at the gateway, recorded the gift another way, or
 * decided nothing is needed). It leaves the "needs attention" list and no alert is sent for it. The note is required
 * so the record says what was done. Nothing about the gift itself changes.
 */
async function markPaymentEventHandled(db: SupabaseClient, actorId: string, body: Record<string, unknown>) {
  const id = uuid(body.event_row_id, 'event_row_id', 'Payment event');
  const note = optStr(body.note, 'note', 1000, 'Note');
  if (!note || note.length < 5) throw new ValidationError('Say briefly what was done about this notification (at least 5 characters).', 'note');
  const { data, error } = await db
    .from('payment_events')
    .update({ handled_at: new Date().toISOString(), handled_by: actorId, handled_note: note })
    .eq('id', id)
    .is('handled_at', null)
    .or('processed_at.is.null,processing_error.not.is.null')
    // The columns named in the `or` filter must be returned too: PostgREST re-applies that filter to the result.
    .select('id, handled_at, processed_at, processing_error')
    .maybeSingle();
  if (error) throw error;
  if (!data) {
    const { data: ev, error: e2 } = await db.from('payment_events').select('handled_at').eq('id', id).maybeSingle();
    if (e2) throw e2;
    if (!ev) throw new HttpError(404, 'Payment event not found.', 'not_found');
    if ((ev as { handled_at: string | null }).handled_at) throw new HttpError(409, 'This notification has already been marked as handled.', 'conflict');
    throw new HttpError(409, 'This notification was processed normally and needs no attention.', 'conflict');
  }
  return { ok: true, event_row_id: id, handled_at: (data as { handled_at: string }).handled_at };
}

const ACTIONS = {
  record_manual_donation: recordManualDonation,
  mark_refunded: markRefunded,
  resolve_refund_request: resolveRefundRequest,
  cancel_subscription: cancelSubscriptionAction,
  reprocess_payment_events: reprocessPaymentEvents,
  mark_payment_event_handled: markPaymentEventHandled,
} as const;

Deno.serve(handle(async (req) => {
  if (req.method !== 'POST') throw new HttpError(405, 'Use POST.');
  const user = await requireRole(req, ['finance_manager', 'super_admin']);
  const body = await readJson(req, 16 * 1024);
  // Own keys only: `in` / ACTIONS[x] would also find Object.prototype members such as "constructor".
  const run = ownHandler(ACTIONS, body.action);
  if (!run) throw new HttpError(400, 'Unknown action.', 'invalid_input');
  try {
    const result = await run(adminClient(), user.id, body);
    return json(req, result);
  } catch (e) {
    if (e instanceof ValidationError) throw new HttpError(400, e.message, 'invalid_input');
    throw e;
  }
}));
