// Member cancels their own recurring gift. Contract: docs/PAYMENTS.md §4.
import { adminClient, requireUser } from '../_shared/auth.ts';
import { handle, HttpError, json, readJson } from '../_shared/http.ts';
import { getProvider } from '../_shared/payments/providers.ts';
import { cancelSubscription, GatewayError, getSubscription } from '../_shared/payments/records.ts';
import { optStr, uuid, ValidationError } from '../_shared/payments/validation.ts';

Deno.serve(handle(async (req) => {
  if (req.method !== 'POST') throw new HttpError(405, 'Use POST.');
  const user = await requireUser(req);
  const body = await readJson(req, 4 * 1024);
  let subscriptionId: string;
  let reason: string | null;
  try {
    subscriptionId = uuid(body.subscription_id, 'subscription_id', 'Subscription');
    if (body.action !== 'cancel') throw new ValidationError('Unknown action.', 'action');
    reason = optStr(body.reason, 'reason', 1000, 'Reason');
  } catch (e) {
    if (e instanceof ValidationError) throw new HttpError(400, e.message, 'invalid_input');
    throw e;
  }

  const db = adminClient();
  const sub = await getSubscription(db, subscriptionId);
  // Someone else's subscription looks exactly like a missing one.
  if (!sub || sub.user_id !== user.id) throw new HttpError(404, 'We could not find that recurring gift on your account.', 'not_found');

  try {
    const updated = await cancelSubscription(db, getProvider, sub, { by: 'member', actorId: user.id, reason });
    return json(req, { status: updated.status });
  } catch (e) {
    if (e instanceof GatewayError) throw new HttpError(502, e.message, 'gateway_error');
    throw e;
  }
}));
