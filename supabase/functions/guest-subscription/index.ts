// A giver WITHOUT an account looks at, and stops, their own regular gift through the signed link in their receipt
// email. Contract: docs/PAYMENTS.md §4.1. Token: _shared/payments/guest-link.ts.
//
//   POST { "token": "<from the link>", "action": "view" }    -> { status, amount_cents, currency, frequency, can_cancel }
//   POST { "token": "<from the link>", "action": "cancel" }  -> { status: "cancelled" }
//
// Safety:
//   * The token is an HMAC over a fixed purpose, the subscription id and an expiry. Nothing can be done here without
//     one, and one token reaches exactly one regular gift.
//   * GET never changes anything (there is no GET): link scanners that open the page cannot stop a gift; a person
//     has to press the button, which sends "cancel".
//   * The answers contain only what the receipt email already shows (amount, currency, frequency) plus the status.
//     No name, email, phone, partner or payment history, and no other gift of the same person.
//   * A gift that belongs to an account is refused: its owner signs in (My giving).
//   * Every failure before the token verifies is the same 404, so the endpoint cannot be used to probe ids.
import { adminClient } from '../_shared/auth.ts';
import { handle, HttpError, json, readJson } from '../_shared/http.ts';
import { guestLinkSecret, verifyGuestCancelToken } from '../_shared/payments/guest-link.ts';
import { getProvider } from '../_shared/payments/providers.ts';
import { cancelSubscription, GatewayError, getSubscription, isAbandoned } from '../_shared/payments/records.ts';

const CANCELLABLE = ['pending', 'active', 'paused', 'past_due'];

Deno.serve(handle(async (req) => {
  if (req.method !== 'POST') throw new HttpError(405, 'Use POST.');
  const body = await readJson<{ token?: unknown; action?: unknown }>(req, 2 * 1024);
  const action = body.action;
  if (action !== 'view' && action !== 'cancel') throw new HttpError(400, 'Unknown action.', 'invalid_input');

  const secret = guestLinkSecret();
  if (!secret) {
    console.error('[guest-subscription] refused: GUEST_LINK_SECRET is missing or shorter than 32 characters');
    throw new HttpError(503, 'This link cannot be used at the moment. Please reply to your receipt email and we will help.', 'not_configured');
  }

  const invalid = new HttpError(404, 'This link is not valid. Please use the link in your most recent receipt email.', 'invalid_link');
  const verified = await verifyGuestCancelToken(body.token, secret);
  if (!verified.ok) {
    if (verified.reason === 'expired') {
      throw new HttpError(410, 'This link has expired. Please use the link in your most recent receipt email, or reply to it and we will help.', 'link_expired');
    }
    throw invalid;
  }

  const db = adminClient();
  const sub = await getSubscription(db, verified.subscriptionId);
  if (!sub) throw invalid;
  if (sub.user_id) {
    throw new HttpError(409, 'This regular gift is now managed from your account. Please sign in and open My giving.', 'account_required');
  }

  // An expired, never-paid checkout is not a regular gift the giver has: show it as cancelled, nothing to stop.
  const canCancel = CANCELLABLE.includes(sub.status);
  if (action === 'view' || !canCancel) {
    return json(req, {
      status: isAbandoned(sub) ? 'cancelled' : sub.status,
      amount_cents: sub.amount_cents,
      currency: sub.currency,
      frequency: sub.frequency,
      can_cancel: canCancel,
    });
  }

  try {
    const updated = await cancelSubscription(db, getProvider, sub, { by: 'guest', actorId: null, reason: null });
    return json(req, { status: updated.status, amount_cents: updated.amount_cents, currency: updated.currency, frequency: updated.frequency, can_cancel: false });
  } catch (e) {
    if (e instanceof GatewayError) throw new HttpError(502, e.message, 'gateway_error');
    throw e;
  }
}));
