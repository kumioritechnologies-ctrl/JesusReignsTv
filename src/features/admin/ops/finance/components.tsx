import { useState } from 'react';
import { Printer } from 'lucide-react';
import { StatCard } from '@/components/admin/AdminKit';
import { Badge, Button, Dialog, FormMessage, TextField, useToast } from '@/components/ui';
import { SafeConfirmDialog } from '../shared/SafeConfirmDialog';
import { formatDate, formatMoney, parseAmountToCents } from '@/lib/utils';
import { DetailList, NestedDialog, PanelHeading, StatusBadge, FormErrorMessage } from '../shared/components';
import type { CurrencyTotal } from '../shared/logic';
import { useFinanceAction } from './api';
import { useDonation, type DonationStatus } from './queries';
import { frequencyLabel, providerLabel, receiptHtml, receiptRows, type ReceiptData } from './receipt';

/** Shown beside the status of a gift or regular gift whose checkout was never paid (docs/PAYMENTS.md §6.2). */
export function AbandonedBadge({ at }: { at: string | null | undefined }) {
  return at ? <Badge>Never paid</Badge> : null;
}

export const DONATION_TONES: Record<DonationStatus, 'success' | 'warning' | 'danger' | 'neutral'> = {
  paid: 'success',
  pending: 'warning',
  failed: 'danger',
  cancelled: 'neutral',
  refunded: 'neutral',
};

/** Inclusive date range inputs (YYYY-MM-DD). */
export function DateRangeFields({ from, to, onChange, label = 'Date' }: { from: string; to: string; onChange: (from: string, to: string) => void; label?: string }) {
  return (
    <>
      <TextField label={`${label} from`} type="date" value={from} max={to || undefined} onChange={(e) => onChange(e.target.value, to)} className="sm:w-44" />
      <TextField label={`${label} to`} type="date" value={to} min={from || undefined} onChange={(e) => onChange(from, e.target.value)} className="sm:w-44" />
    </>
  );
}

/** One stat card per currency (amounts in different currencies are never added together). */
export function CurrencyTotals({
  totals,
  loading,
  label,
  hint,
  emptyHint = 'Nothing in this view',
}: {
  totals: CurrencyTotal[] | undefined;
  loading: boolean;
  label: string;
  hint?: (t: CurrencyTotal) => string;
  emptyHint?: string;
}) {
  if (loading || !totals) return <StatCard label={label} value={null} />;
  if (totals.length === 0) return <StatCard label={label} value={formatMoney(0)} hint={emptyHint} />;
  return (
    <>
      {totals.map((t) => (
        <StatCard key={t.currency} label={`${label} (${t.currency})`} value={formatMoney(t.net_cents, t.currency)} hint={hint?.(t)} />
      ))}
    </>
  );
}

function printReceipt(data: ReceiptData) {
  const url = URL.createObjectURL(new Blob([receiptHtml(data)], { type: 'text/html' }));
  const w = window.open(url, '_blank', 'noopener=no');
  if (w) w.addEventListener('load', () => w.print(), { once: true });
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Donation detail with its receipt, refund history and the "record a refund" action. */
export function DonationDialog({ donationId, onClose }: { donationId: string | null; onClose: () => void }) {
  return (
    <Dialog open={!!donationId} onClose={onClose} title="Donation" size="lg">
      {donationId && <DonationBody key={donationId} id={donationId} />}
    </Dialog>
  );
}

function DonationBody({ id }: { id: string }) {
  const q = useDonation(id);
  const [refunding, setRefunding] = useState(false);
  if (q.isLoading) return <p className="text-sm text-mist-600">Loading…</p>;
  if (q.error || !q.data) return <FormMessage tone="error">This donation could not be loaded. Close and try again.</FormMessage>;
  const d = q.data;
  const receipt: ReceiptData = { ...d, category_name: d.category?.name ?? null, project_name: d.project?.name ?? null };
  const meta = (d.metadata ?? {}) as { note?: string; received_on?: string; refunds?: { amount_cents: number; at: string; provider_refund_id?: string | null; note?: string | null }[] };
  const remaining = d.amount_cents - d.refunded_amount_cents;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge value={d.status} tones={DONATION_TONES} />
        <AbandonedBadge at={d.status === 'cancelled' ? d.abandoned_at : null} />
        {d.refunded_amount_cents > 0 && d.status === 'paid' && <Badge tone="warning">Partly refunded</Badge>}
        {d.subscription_id && <Badge>Recurring charge</Badge>}
      </div>

      <div>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h3 className="text-lg">Receipt</h3>
          {d.receipt_number && (
            <Button variant="outline" size="sm" onClick={() => printReceipt(receipt)}>
              <Printer className="h-4 w-4" aria-hidden="true" />
              Print receipt
            </Button>
          )}
        </div>
        <DetailList items={receiptRows(receipt).map(([label, value]) => ({ label, value }))} className="rounded-control border border-ink/10 bg-ivory p-4" />
      </div>

      <div>
        <PanelHeading>Record</PanelHeading>
        <DetailList
          items={[
            { label: 'Status', value: <StatusBadge value={d.status} tones={DONATION_TONES} /> },
            { label: 'Started', value: formatDate(d.created_at) },
            {
              label: 'Checkout expired',
              value: d.abandoned_at ? `${formatDate(d.abandoned_at)}${d.status === 'cancelled' ? ' (no payment was received)' : ' (paid later)'}` : null,
              hidden: !d.abandoned_at,
            },
            { label: 'Failed', value: d.failed_at ? `${formatDate(d.failed_at)}${d.failure_reason ? ` — ${d.failure_reason}` : ''}` : null, hidden: !d.failed_at },
            { label: 'Gateway fee', value: d.fee_cents !== null ? formatMoney(d.fee_cents, d.currency) : null, hidden: d.fee_cents === null },
            { label: 'Net received', value: d.net_cents !== null ? formatMoney(d.net_cents, d.currency) : null, hidden: d.net_cents === null },
            { label: 'Phone', value: d.donor_phone, hidden: !d.donor_phone },
            { label: 'Country', value: d.donor_country, hidden: !d.donor_country },
            { label: 'Name shown publicly', value: d.display_preference === 'public_name' ? 'Yes' : 'No (anonymous)' },
            { label: 'Wants updates', value: d.receive_updates ? 'Yes' : 'No' },
            { label: 'Internal note', value: meta.note, hidden: !meta.note },
            { label: 'Frequency', value: frequencyLabel(d.frequency) },
            { label: 'Method', value: providerLabel(d.provider) },
          ]}
        />
      </div>

      {!!(meta.refunds?.length || d.refunds?.length) && (
        <div>
          <PanelHeading>Refunds</PanelHeading>
          <ul className="flex flex-col gap-2 text-sm">
            {meta.refunds?.map((r, i) => (
              <li key={`m${i}`}>
                {formatMoney(r.amount_cents, d.currency)} refunded {formatDate(r.at)}
                {r.provider_refund_id ? ` · ref ${r.provider_refund_id}` : ''}
                {r.note ? ` · ${r.note}` : ''}
              </li>
            ))}
            {d.refunds?.map((r) => (
              <li key={r.id} className="text-mist-600">
                Request {formatDate(r.created_at)} ({r.status}){r.amount_cents ? ` for ${formatMoney(r.amount_cents, d.currency)}` : ' for the full amount'}: “{r.reason}”
              </li>
            ))}
          </ul>
        </div>
      )}

      {d.status === 'paid' && remaining > 0 && (
        <div className="border-t border-ink/10 pt-5">
          {refunding ? (
            <RecordRefundForm donationId={d.id} currency={d.currency} remaining={remaining} onDone={() => setRefunding(false)} />
          ) : (
            <Button variant="outline" onClick={() => setRefunding(true)}>
              Record a refund
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Record a refund that has ALREADY been made at the gateway or bank (docs/PAYMENTS.md §5.2).
 * With `refundRequestId`, the approved request is marked processed too.
 */
export function RecordRefundForm({
  donationId,
  currency,
  remaining,
  refundRequestId,
  requestedCents,
  onDone,
}: {
  donationId: string;
  currency: string;
  remaining: number;
  refundRequestId?: string;
  requestedCents?: number | null;
  onDone: () => void;
}) {
  const toast = useToast();
  const action = useFinanceAction();
  const initial = Math.min(requestedCents ?? remaining, remaining);
  const [amount, setAmount] = useState((initial / 100).toFixed(2));
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const cents = parseAmountToCents(amount);

  function validate() {
    if (cents === null || cents <= 0) return 'Enter the amount refunded, for example 250 or 250.50.';
    if (cents > remaining) return `No more than ${formatMoney(remaining, currency)} can be refunded.`;
    if (reference.length > 200) return 'Keep the reference under 200 characters.';
    return null;
  }

  return (
    <div className="flex flex-col gap-4">
      <PanelHeading>Record a refund</PanelHeading>
      <FormMessage tone="info">
        Make the refund first in the payment gateway’s dashboard or by bank transfer. This records it, updates the donation and emails the donor.
      </FormMessage>
      <FormErrorMessage message={formError} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={`Amount refunded (${currency})`}
          hint={`Up to ${formatMoney(remaining, currency)}.`}
          inputMode="decimal"
          value={amount}
          error={error ?? undefined}
          onChange={(e) => setAmount(e.target.value)}
        />
        <TextField label="Refund reference" optional hint="From the gateway or bank." maxLength={200} value={reference} onChange={(e) => setReference(e.target.value)} />
      </div>
      <TextField label="Internal note" optional maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="flex flex-wrap gap-2">
        <Button
          onClick={() => {
            const problem = validate();
            setError(problem);
            if (!problem) setConfirming(true);
          }}
        >
          Record refund
        </Button>
        <Button variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
      <NestedDialog>
        <SafeConfirmDialog
          open={confirming}
          title="Record this refund?"
          confirmLabel={`Record ${cents !== null ? formatMoney(cents, currency) : ''} refund`}
          loading={action.isPending}
          onClose={() => setConfirming(false)}
          onConfirm={async () => {
            setFormError(null);
            try {
              const res = (await action.mutateAsync({
                action: 'mark_refunded',
                donation_id: donationId,
                amount_cents: cents ?? undefined,
                refund_request_id: refundRequestId,
                provider_refund_id: reference.trim() || undefined,
                note: note.trim() || undefined,
              })) as { status: string };
              toast.success(res.status === 'refunded' ? 'Refund recorded. The donation is now fully refunded.' : 'Partial refund recorded.');
              setConfirming(false);
              onDone();
            } catch (err) {
              setConfirming(false);
              setFormError((err as Error).message);
            }
          }}
        >
          This records that <strong>{cents !== null ? formatMoney(cents, currency) : ''}</strong> has already been returned to the donor, and emails them.
          It does not move money. It cannot be undone from here.
        </SafeConfirmDialog>
      </NestedDialog>
    </div>
  );
}
