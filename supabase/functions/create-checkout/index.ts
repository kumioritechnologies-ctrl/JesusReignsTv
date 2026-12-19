// Starts a gift: validates input server-side, creates the pending donation (and subscription for recurring gifts)
// and returns the signed hosted-checkout form. Auth optional. Contract: docs/PAYMENTS.md §2.
import { adminClient, getUser } from '../_shared/auth.ts';
import { clientIp } from '../_shared/client-ip.ts';
import { handle, HttpError, json, readJson } from '../_shared/http.ts';
import { givingLimits, notifyUrl, siteUrl } from '../_shared/payments/config.ts';
import { checkoutProvider } from '../_shared/payments/providers.ts';
import { takeCheckoutSlot } from '../_shared/payments/rate-limit.ts';
import { validateCheckoutRequest, ValidationError } from '../_shared/payments/validation.ts';

const FREQUENCY_LABEL = { once: 'Once-off gift', monthly: 'Monthly partnership', annual: 'Annual partnership' } as const;

Deno.serve(handle(async (req) => {
  if (req.method !== 'POST') throw new HttpError(405, 'Use POST.');
  const body = await readJson(req, 8 * 1024);
  let input;
  try {
    input = validateCheckoutRequest(body, givingLimits());
  } catch (e) {
    if (e instanceof ValidationError) throw new HttpError(400, e.message, 'invalid_input');
    throw e;
  }

  // Online giving is switched on by setting the gateway's merchant details. Until then, say so plainly instead of
  // creating a gift that can never be paid.
  let provider;
  try {
    provider = checkoutProvider();
  } catch (e) {
    if (e instanceof Error && e.message.startsWith('Missing required environment variable')) {
      console.error(`[create-checkout] gateway not configured: ${e.message}`);
      throw new HttpError(503, 'Online giving is not open yet. Please check back soon, or contact the ministry about other ways to give.', 'giving_unavailable');
    }
    throw e;
  }

  const db = adminClient();
  // Rate limit per caller IP and per donor email before anything is created (sec-app-checkout-no-rate-limit).
  if (!(await takeCheckoutSlot(db, clientIp(req.headers), input.donor.email))) {
    throw new HttpError(429, 'Too many gifts have been started from here in the last few minutes. Please wait a few minutes and try again.', 'rate_limited');
  }
  const user = await getUser(req);

  const { data: category, error: cerr } = await db
    .from('partnership_categories')
    .select('id, name')
    .eq('id', input.category_id)
    .eq('is_active', true)
    .maybeSingle();
  if (cerr) throw cerr;
  if (!category) throw new HttpError(400, 'That partnership category is not available. Please choose another.', 'invalid_input');

  let project: { id: string; name: string } | null = null;
  if (input.project_id) {
    const { data, error } = await db.from('projects').select('id, name').eq('id', input.project_id).eq('is_active', true).maybeSingle();
    if (error) throw error;
    if (!data) throw new HttpError(400, 'That project is not available. Please choose another or leave it empty.', 'invalid_input');
    project = data;
  }

  let partnerId: string | null = null;
  if (user) {
    const { data } = await db.from('partners').select('id').eq('user_id', user.id).maybeSingle();
    partnerId = (data as { id: string } | null)?.id ?? null;
  }

  const donorName = `${input.donor.first_name} ${input.donor.last_name}`.slice(0, 150);
  const displayPreference = input.display_publicly ? 'public_name' : 'anonymous';
  const common = {
    user_id: user?.id ?? null,
    partner_id: partnerId,
    donor_name: donorName,
    donor_email: input.donor.email,
    partnership_category_id: category.id,
    project_id: project?.id ?? null,
    amount_cents: input.amount_cents,
    currency: input.currency,
    provider: provider.id,
  };

  let subscriptionId: string | null = null;
  if (input.frequency !== 'once') {
    const { data, error } = await db
      .from('subscriptions')
      .insert({ ...common, frequency: input.frequency, status: 'pending', metadata: { source: 'website' } })
      .select('id')
      .single();
    if (error) throw error;
    subscriptionId = (data as { id: string }).id;
  }

  const { data: donation, error: derr } = await db
    .from('donations')
    .insert({
      ...common,
      subscription_id: subscriptionId,
      donor_phone: input.donor.phone,
      donor_country: input.donor.country,
      display_preference: displayPreference,
      receive_updates: input.receive_updates,
      frequency: input.frequency,
      status: 'pending',
      metadata: { source: 'website', signed_in: !!user },
    })
    .select('id')
    .single();
  if (derr) {
    if (subscriptionId) await db.from('subscriptions').delete().eq('id', subscriptionId);
    throw derr;
  }
  const reference = (donation as { id: string }).id;

  const site = siteUrl();
  const itemName = `Jesus Reigns TV - ${category.name}`;
  const itemDescription = [FREQUENCY_LABEL[input.frequency], project ? `Project: ${project.name}` : null].filter(Boolean).join('. ');
  const redirect = await provider.buildCheckout({
    reference,
    subscriptionId,
    amountCents: input.amount_cents,
    currency: input.currency,
    frequency: input.frequency,
    itemName,
    itemDescription,
    donor: { firstName: input.donor.first_name, lastName: input.donor.last_name, email: input.donor.email },
    returnUrl: `${site}/give/return?ref=${reference}`,
    cancelUrl: `${site}/give/cancelled?ref=${reference}`,
    notifyUrl: notifyUrl(),
  });

  return json(req, { reference, redirect });
}));
