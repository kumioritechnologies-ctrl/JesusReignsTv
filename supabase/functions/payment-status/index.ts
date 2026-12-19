// Status of a gift by its unguessable reference (donations.id, a random uuid v4). Returns no personal data.
// Read-only: it never changes a donation (spec §8). Contract: docs/PAYMENTS.md §3.
import { adminClient } from '../_shared/auth.ts';
import { handle, HttpError, json, readJson } from '../_shared/http.ts';
import { UUID_RE } from '../_shared/payments/validation.ts';

Deno.serve(handle(async (req) => {
  if (req.method !== 'POST') throw new HttpError(405, 'Use POST.');
  const body = await readJson<{ reference?: unknown }>(req, 1024);
  const ref = body.reference;
  const notFound = new HttpError(404, 'We could not find that gift.', 'not_found');
  if (typeof ref !== 'string' || !UUID_RE.test(ref)) throw notFound;

  const { data, error } = await adminClient()
    .from('donations')
    .select('status, amount_cents, currency, frequency, receipt_number')
    .eq('id', ref.toLowerCase())
    .maybeSingle();
  if (error) throw error;
  if (!data) throw notFound;
  const d = data as { status: string; amount_cents: number; currency: string; frequency: string; receipt_number: string | null };
  const out: Record<string, unknown> = {
    status: d.status,
    amount_cents: d.amount_cents,
    currency: d.currency,
    frequency: d.frequency,
  };
  if (d.receipt_number && (d.status === 'paid' || d.status === 'refunded')) out.receipt_number = d.receipt_number;
  return json(req, out);
}));
