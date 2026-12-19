import { useState } from 'react';
import { AdminPageHeader, DataTable, Toolbar } from '@/components/admin/AdminKit';
import { Button, Dialog, FormMessage, Pagination, SelectField, Seo, TextAreaField, useToast } from '@/components/ui';
import { SafeConfirmDialog } from './shared/SafeConfirmDialog';
import { Constants } from '@/integrations/supabase/types';
import { toCsv } from '@/lib/csv';
import { formatDate, formatMoney } from '@/lib/utils';
import { DetailList, ExportButton, NestedDialog, PanelHeading, ResultSummary, StatusBadge, FormErrorMessage } from './shared/components';
import { humanize, PAGE_SIZE, todayStamp } from './shared/logic';
import { useFinanceAction } from './finance/api';
import { DateRangeFields, DonationDialog, RecordRefundForm } from './finance/components';
import { fetchAllRefunds, useRefundRequests, type RefundFilters, type RefundStatus, type RefundWithDonation } from './finance/queries';

const TONES = { requested: 'warning', approved: 'gold', rejected: 'neutral', processed: 'success' } as const;
const STATUS_LABEL: Record<RefundStatus, string> = {
  requested: 'Waiting for a decision',
  approved: 'Approved — refund to be made',
  rejected: 'Declined',
  processed: 'Refunded',
};

function requestedAmount(r: RefundWithDonation) {
  if (!r.donation) return '—';
  if (r.amount_cents) return formatMoney(r.amount_cents, r.donation.currency);
  // A full refund: while the request is open, that is what is still refundable; afterwards, show the gift itself.
  const open = r.status === 'requested' || r.status === 'approved';
  const cents = open ? r.donation.amount_cents - r.donation.refunded_amount_cents : r.donation.amount_cents;
  return `${formatMoney(cents, r.donation.currency)} (full)`;
}

function RefundDetail({ request, onOpenDonation }: { request: RefundWithDonation; onOpenDonation: (id: string) => void }) {
  const toast = useToast();
  const action = useFinanceAction();
  const [r, setR] = useState(request);
  const [note, setNote] = useState('');
  const [decision, setDecision] = useState<'approve' | 'reject' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const d = r.donation;
  const remaining = d ? d.amount_cents - d.refunded_amount_cents : 0;

  return (
    <div className="flex flex-col gap-6">
      <StatusBadge value={r.status} tones={TONES} label={STATUS_LABEL[r.status]} />
      <FormErrorMessage message={error} />
      <DetailList
        items={[
          { label: 'Reason given', value: <span className="whitespace-pre-wrap">{r.reason}</span> },
          { label: 'Amount asked for', value: requestedAmount(r) },
          { label: 'Requested', value: formatDate(r.created_at) },
          {
            label: 'Donation',
            value: d ? (
              <button type="button" className="text-left font-semibold text-gold-700 underline" onClick={() => onOpenDonation(d.id)}>
                {d.receipt_number ?? 'View donation'} · {formatMoney(d.amount_cents, d.currency)} from {d.donor_name ?? 'unknown'}
              </button>
            ) : (
              'Not available'
            ),
          },
          { label: 'Already refunded', value: d && d.refunded_amount_cents ? formatMoney(d.refunded_amount_cents, d.currency) : null, hidden: !d?.refunded_amount_cents },
          { label: 'Decision note', value: r.review_note, hidden: !r.review_note },
          { label: 'Decided', value: r.reviewed_at ? formatDate(r.reviewed_at) : null, hidden: !r.reviewed_at },
          { label: 'Refunded', value: r.processed_at ? `${formatDate(r.processed_at)}${r.provider_refund_id ? ` · ref ${r.provider_refund_id}` : ''}` : null, hidden: !r.processed_at },
        ]}
      />

      {r.status === 'requested' && (
        <div className="border-t border-ink/10 pt-5">
          <PanelHeading>Decision</PanelHeading>
          <TextAreaField label="Note to the giver" optional hint="The giver can see this note." rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="mt-3 flex flex-wrap gap-2">
            <Button onClick={() => setDecision('approve')}>Approve refund</Button>
            <Button variant="outline" onClick={() => setDecision('reject')}>
              Decline
            </Button>
          </div>
        </div>
      )}

      {r.status === 'approved' && d && (
        <div className="border-t border-ink/10 pt-5">
          {d.status !== 'paid' || remaining <= 0 ? (
            <FormMessage tone="info">This donation has nothing left to refund (status: {d.status}).</FormMessage>
          ) : recording ? (
            <RecordRefundForm
              donationId={d.id}
              currency={d.currency}
              remaining={remaining}
              refundRequestId={r.id}
              requestedCents={r.amount_cents}
              onDone={() => setRecording(false)}
            />
          ) : (
            <Button onClick={() => setRecording(true)}>Record the refund</Button>
          )}
        </div>
      )}

      <NestedDialog>
        <SafeConfirmDialog
          open={decision !== null}
          title={decision === 'approve' ? 'Approve this refund?' : 'Decline this refund?'}
          confirmLabel={decision === 'approve' ? 'Approve refund' : 'Decline refund'}
          destructive={decision === 'reject'}
          loading={action.isPending}
          onClose={() => setDecision(null)}
          onConfirm={async () => {
            if (!decision) return;
            setError(null);
            try {
              const res = (await action.mutateAsync({ action: 'resolve_refund_request', refund_request_id: r.id, decision, review_note: note.trim() || undefined })) as {
                status: 'approved' | 'rejected';
              };
              setR({ ...r, status: res.status, review_note: note.trim() || r.review_note, reviewed_at: new Date().toISOString() });
              toast.success(res.status === 'approved' ? 'Approved. Make the refund at the gateway or bank, then record it here.' : 'Refund declined.');
              setDecision(null);
            } catch (err) {
              setDecision(null);
              setError((err as Error).message);
            }
          }}
        >
          {decision === 'approve'
            ? 'Approving does not move money. After approving, refund the gift in the payment gateway’s dashboard (or by bank transfer for EFT gifts) and then record the refund here.'
            : 'The giver will see that the request was declined, with your note.'}
        </SafeConfirmDialog>
      </NestedDialog>
    </div>
  );
}

export default function RefundsPage() {
  const [filters, setFilters] = useState<RefundFilters>({ status: 'open', from: '', to: '', page: 1 });
  const { page, ...rest } = filters;
  const list = useRefundRequests(filters);
  const [open, setOpen] = useState<RefundWithDonation | null>(null);
  const [donationId, setDonationId] = useState<string | null>(null);
  const set = (patch: Partial<RefundFilters>) => setFilters((f) => ({ ...f, page: 1, ...patch }));

  return (
    <>
      <Seo title="Refunds" noindex />
      <AdminPageHeader
        title="Refunds"
        description="Refund requests from givers. Approve or decline each request, make the refund at the payment gateway or bank, then record it here so the giver is notified."
      />
      <Toolbar>
        <SelectField label="Status" className="sm:w-56" value={filters.status} onChange={(e) => set({ status: e.target.value as RefundFilters['status'] })}>
          <option value="open">Open (waiting or approved)</option>
          <option value="">All</option>
          {Constants.public.Enums.refund_status.map((s) => (
            <option key={s} value={s}>
              {humanize(s)}
            </option>
          ))}
        </SelectField>
        <DateRangeFields label="Requested" from={filters.from} to={filters.to} onChange={(from, to) => set({ from, to })} />
        <ExportButton
          filename={`refund-requests-${todayStamp()}`}
          build={async () => {
            const rows = await fetchAllRefunds(rest);
            const csv = toCsv(rows, [
              { header: 'Status', value: (r) => r.status },
              { header: 'Requested at', value: (r) => r.created_at },
              { header: 'Receipt number', value: (r) => r.donation?.receipt_number },
              { header: 'Donor name', value: (r) => r.donation?.donor_name },
              { header: 'Donor email', value: (r) => r.donation?.donor_email },
              { header: 'Donation amount', value: (r) => (r.donation ? (r.donation.amount_cents / 100).toFixed(2) : '') },
              { header: 'Requested amount', value: (r) => (r.amount_cents ? (r.amount_cents / 100).toFixed(2) : 'full') },
              { header: 'Currency', value: (r) => r.donation?.currency },
              { header: 'Reason', value: (r) => r.reason },
              { header: 'Decision note', value: (r) => r.review_note },
              { header: 'Decided at', value: (r) => r.reviewed_at },
              { header: 'Processed at', value: (r) => r.processed_at },
              { header: 'Refund reference', value: (r) => r.provider_refund_id },
            ]);
            return { csv, count: rows.length };
          }}
        />
      </Toolbar>
      <DataTable
        caption="Refund requests"
        rows={list.data?.rows}
        loading={list.isLoading}
        error={list.error}
        onRetry={() => list.refetch()}
        rowKey={(r) => r.id}
        empty={
          filters.status === 'open'
            ? { title: 'No open refund requests', body: 'When a giver asks for a refund from their dashboard, the request appears here.' }
            : { title: 'No refund requests in this view', body: 'Change the status or dates.' }
        }
        columns={[
          {
            header: 'Giver',
            cell: (r) => (
              <div className="min-w-[10rem]">
                <button type="button" onClick={() => setOpen(r)} className="text-left font-semibold underline-offset-4 hover:underline focus-visible:underline">
                  {r.donation?.donor_name ?? 'Unknown giver'}
                </button>
                <p className="text-xs text-mist-600">{r.donation?.receipt_number}</p>
              </div>
            ),
          },
          { header: 'Amount', className: 'text-right whitespace-nowrap', cell: (r) => requestedAmount(r) },
          { header: 'Status', cell: (r) => <StatusBadge value={r.status} tones={TONES} /> },
          { header: 'Reason', hideOnMobile: true, cell: (r) => <span className="line-clamp-2 text-xs">{r.reason}</span> },
          { header: 'Requested', hideOnMobile: true, cell: (r) => <span className="text-xs">{formatDate(r.created_at)}</span> },
        ]}
      />
      <ResultSummary page={page} pageSize={PAGE_SIZE} total={list.data?.total} noun="requests" />
      <Pagination page={page} pageSize={PAGE_SIZE} total={list.data?.total ?? 0} onPageChange={(p) => setFilters((f) => ({ ...f, page: p }))} />

      <Dialog open={!!open} onClose={() => setOpen(null)} title="Refund request" size="lg">
        {open && <RefundDetail key={open.id} request={open} onOpenDonation={setDonationId} />}
      </Dialog>
      <DonationDialog donationId={donationId} onClose={() => setDonationId(null)} />
    </>
  );
}
