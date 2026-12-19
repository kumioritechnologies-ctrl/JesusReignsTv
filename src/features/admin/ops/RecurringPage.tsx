import { useState } from 'react';
import { AdminPageHeader, DataTable, StatCard, Toolbar } from '@/components/admin/AdminKit';
import { Badge, Button, Dialog, FormMessage, Pagination, SelectField, Seo, TextAreaField, useToast } from '@/components/ui';
import { SafeConfirmDialog } from './shared/SafeConfirmDialog';
import { Constants } from '@/integrations/supabase/types';
import { toCsv } from '@/lib/csv';
import { formatDate, formatMoney } from '@/lib/utils';
import { DetailList, ExportButton, NestedDialog, PanelHeading, ResultSummary, SearchField, StatusBadge, useDebouncedValue, FormErrorMessage } from './shared/components';
import { humanize, PAGE_SIZE, todayStamp } from './shared/logic';
import { useFinanceAction } from './finance/api';
import { AbandonedBadge, CurrencyTotals, DateRangeFields, DonationDialog, DONATION_TONES } from './finance/components';
import { frequencyLabel, providerLabel } from './finance/receipt';
import {
  fetchAllSubscriptions,
  useFinanceSummary,
  usePartnershipCategories,
  useSubscriptionCharges,
  useSubscriptions,
  useSubscriptionTotals,
  type Frequency,
  type Subscription,
  type SubscriptionFilters,
} from './finance/queries';

const TONES = { pending: 'neutral', active: 'success', paused: 'warning', past_due: 'danger', cancelled: 'neutral' } as const;

function SubscriptionDetail({ sub, categoryName, onOpenDonation }: { sub: Subscription; categoryName: string; onOpenDonation: (id: string) => void }) {
  const toast = useToast();
  const charges = useSubscriptionCharges(sub.id);
  const action = useFinanceAction();
  const [current, setCurrent] = useState(sub);
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap gap-2">
        <StatusBadge value={current.status} tones={TONES} />
        <AbandonedBadge at={current.status === 'cancelled' ? current.abandoned_at : null} />
        {current.cancel_requested_at && current.status !== 'cancelled' && <Badge tone="warning">Cancellation requested</Badge>}
      </div>
      <FormErrorMessage message={error} />
      <DetailList
        items={[
          { label: 'Giver', value: current.donor_name },
          { label: 'Email', value: current.donor_email },
          { label: 'Amount', value: `${formatMoney(current.amount_cents, current.currency)} ${frequencyLabel(current.frequency).toLowerCase()}` },
          { label: 'Category', value: categoryName },
          { label: 'Method', value: providerLabel(current.provider) },
          { label: 'Gateway reference', value: current.provider_subscription_id },
          { label: 'Started', value: current.started_at ? formatDate(current.started_at) : current.status === 'cancelled' ? 'Never (no payment was received)' : 'Not yet (first payment pending)' },
          { label: 'Last payment', value: current.last_payment_at ? formatDate(current.last_payment_at) : null },
          { label: 'Next payment due', value: current.status === 'active' && current.next_billing_date ? formatDate(current.next_billing_date) : null },
          { label: 'Failed attempts', value: current.failure_count ? String(current.failure_count) : null, hidden: !current.failure_count },
          { label: 'Cancellation requested', value: current.cancel_requested_at ? formatDate(current.cancel_requested_at) : null, hidden: !current.cancel_requested_at },
          { label: 'Cancelled', value: current.cancelled_at ? formatDate(current.cancelled_at) : null, hidden: !current.cancelled_at },
          { label: 'Reason', value: current.cancellation_reason, hidden: !current.cancellation_reason },
        ]}
      />

      <div>
        <PanelHeading>Payments</PanelHeading>
        {charges.isLoading ? (
          <p className="text-sm text-mist-600">Loading payments…</p>
        ) : charges.error ? (
          <FormMessage tone="error">The payments did not load.</FormMessage>
        ) : charges.data?.length ? (
          <ul className="divide-y divide-ink/10 rounded-control border border-ink/10 text-sm">
            {charges.data.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                <button type="button" className="text-left underline-offset-4 hover:underline" onClick={() => onOpenDonation(c.id)}>
                  {formatDate(c.paid_at ?? c.failed_at ?? c.created_at)} · {formatMoney(c.amount_cents, c.currency)}
                  {c.receipt_number ? ` · ${c.receipt_number}` : ''}
                </button>
                <StatusBadge value={c.status} tones={DONATION_TONES} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-mist-600">No payments yet.</p>
        )}
      </div>

      {current.status !== 'cancelled' && (
        <div className="border-t border-ink/10 pt-5">
          <TextAreaField label="Reason for cancelling" optional hint="Kept on the record and included in the confirmation." rows={2} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className="mt-3">
            <Button variant="danger" onClick={() => setConfirming(true)}>
              Cancel this recurring gift
            </Button>
          </div>
        </div>
      )}
      <NestedDialog>
        <SafeConfirmDialog
          open={confirming}
          title="Cancel this recurring gift?"
          confirmLabel="Cancel recurring gift"
          cancelLabel="Keep it"
          destructive
          loading={action.isPending}
          onClose={() => setConfirming(false)}
          onConfirm={async () => {
            setError(null);
            try {
              await action.mutateAsync({ action: 'cancel_subscription', subscription_id: current.id, reason: reason.trim() || undefined });
              setCurrent({ ...current, status: 'cancelled', cancelled_at: new Date().toISOString(), cancellation_reason: reason.trim() || current.cancellation_reason });
              toast.success('Recurring gift cancelled. The giver will be emailed.');
              setConfirming(false);
            } catch (err) {
              setConfirming(false);
              setError((err as Error).message);
            }
          }}
        >
          {formatMoney(current.amount_cents, current.currency)} {frequencyLabel(current.frequency).toLowerCase()} from {current.donor_name ?? 'this giver'} will be
          stopped at the payment gateway. No further payments will be taken. This cannot be undone; the giver would need to start a new gift.
        </SafeConfirmDialog>
      </NestedDialog>
    </div>
  );
}

export default function RecurringPage() {
  const [filters, setFilters] = useState<Omit<SubscriptionFilters, 'search'>>({ status: '', frequency: '', categoryId: '', from: '', to: '', page: 1 });
  const [search, setSearch] = useState('');
  const debounced = useDebouncedValue(search);
  const { page, ...rest } = filters;
  const all = { ...rest, search: debounced };
  const list = useSubscriptions({ ...all, page });
  const totals = useSubscriptionTotals(all);
  const stats = useFinanceSummary();
  const categories = usePartnershipCategories();
  const [open, setOpen] = useState<Subscription | null>(null);
  const [donationId, setDonationId] = useState<string | null>(null);
  const set = (patch: Partial<typeof filters>) => setFilters((f) => ({ ...f, page: 1, ...patch }));
  const catName = (id: string | null) => (id ? (categories.data?.find((c) => c.id === id)?.name ?? '—') : 'Unassigned');

  return (
    <>
      <Seo title="Recurring giving" noindex />
      <AdminPageHeader
        title="Recurring giving"
        description="Monthly and annual partnership gifts. Status comes from the payment gateway; cancelling here stops the gift at the gateway."
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-live="polite">
        <StatCard label="Active recurring gifts" value={stats.data ? stats.data.active_subscriptions : stats.error ? '—' : null} />
        <StatCard label="Payment problems (past due)" value={stats.data ? stats.data.past_due_subscriptions : stats.error ? '—' : null} />
        <StatCard label="Cancellations waiting" value={stats.data ? stats.data.pending_cancellations : stats.error ? '—' : null} hint="Requested by givers, not yet confirmed" />
        <CurrencyTotals totals={totals.data?.monthly} loading={totals.isLoading} label="Active monthly giving" hint={(t) => `${t.count} active monthly gifts`} />
      </div>

      <Toolbar>
        <SearchField
          label="Search"
          placeholder="Name, email or reference"
          value={search}
          onChange={(v) => {
            setSearch(v);
            set({});
          }}
        />
        <SelectField label="Status" className="sm:w-52" value={filters.status} onChange={(e) => set({ status: e.target.value as SubscriptionFilters['status'] })}>
          <option value="">All</option>
          <option value="cancel_requested">Cancellation requested</option>
          <option value="abandoned">Abandoned (never paid)</option>
          {Constants.public.Enums.subscription_status.map((s) => (
            <option key={s} value={s}>
              {humanize(s)}
            </option>
          ))}
        </SelectField>
        <SelectField label="Frequency" className="sm:w-36" value={filters.frequency} onChange={(e) => set({ frequency: e.target.value as Frequency | '' })}>
          <option value="">Any</option>
          <option value="monthly">Monthly</option>
          <option value="annual">Annual</option>
        </SelectField>
        <SelectField label="Category" className="sm:w-52" value={filters.categoryId} onChange={(e) => set({ categoryId: e.target.value })}>
          <option value="">All categories</option>
          <option value="none">Unassigned</option>
          {categories.data?.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </SelectField>
      </Toolbar>
      <Toolbar>
        <DateRangeFields label="Set up" from={filters.from} to={filters.to} onChange={(from, to) => set({ from, to })} />
        <ExportButton
          filename={`recurring-giving-${todayStamp()}`}
          build={async () => {
            const rows = await fetchAllSubscriptions(all);
            const csv = toCsv(rows, [
              { header: 'Status', value: (s) => s.status },
              { header: 'Checkout expired at', value: (s) => s.abandoned_at },
              { header: 'Donor name', value: (s) => s.donor_name },
              { header: 'Donor email', value: (s) => s.donor_email },
              { header: 'Amount', value: (s) => (s.amount_cents / 100).toFixed(2) },
              { header: 'Currency', value: (s) => s.currency },
              { header: 'Frequency', value: (s) => s.frequency },
              { header: 'Category', value: (s) => catName(s.partnership_category_id) },
              { header: 'Method', value: (s) => s.provider },
              { header: 'Gateway reference', value: (s) => s.provider_subscription_id },
              { header: 'Created at', value: (s) => s.created_at },
              { header: 'Started at', value: (s) => s.started_at },
              { header: 'Last payment at', value: (s) => s.last_payment_at },
              { header: 'Next billing date', value: (s) => s.next_billing_date },
              { header: 'Failure count', value: (s) => s.failure_count },
              { header: 'Cancel requested at', value: (s) => s.cancel_requested_at },
              { header: 'Cancelled at', value: (s) => s.cancelled_at },
              { header: 'Subscription id', value: (s) => s.id },
            ]);
            return { csv, count: rows.length };
          }}
        />
      </Toolbar>

      <DataTable
        caption="Recurring gifts"
        rows={list.data?.rows}
        loading={list.isLoading}
        error={list.error}
        onRetry={() => list.refetch()}
        rowKey={(s) => s.id}
        empty={{ title: 'No recurring gifts in this view', body: 'Monthly and annual gifts appear here when partners set them up on the Give page.' }}
        columns={[
          {
            header: 'Giver',
            cell: (s) => (
              <div className="min-w-[10rem]">
                <button type="button" onClick={() => setOpen(s)} className="text-left font-semibold underline-offset-4 hover:underline focus-visible:underline">
                  {s.donor_name ?? 'Unknown giver'}
                </button>
                <p className="break-all text-xs text-mist-600">{s.donor_email}</p>
                {/* On a phone the status column is hidden; show it here instead. */}
                <div className="mt-1.5 flex flex-wrap gap-1 md:hidden">
                  <StatusBadge value={s.status} tones={TONES} />
                <AbandonedBadge at={s.status === 'cancelled' ? s.abandoned_at : null} />
                  <AbandonedBadge at={s.status === 'cancelled' ? s.abandoned_at : null} />
                  {s.cancel_requested_at && s.status !== 'cancelled' && <Badge tone="warning">Cancel requested</Badge>}
                </div>
              </div>
            ),
          },
          {
            header: 'Amount',
            className: 'text-right',
            cell: (s) => (
              <div className="whitespace-nowrap">
                <p className="font-semibold">{formatMoney(s.amount_cents, s.currency)}</p>
                <p className="text-xs text-mist-600">{frequencyLabel(s.frequency)}</p>
              </div>
            ),
          },
          {
            header: 'Status',
            hideOnMobile: true,
            cell: (s) => (
              <div className="flex flex-col items-start gap-1">
                <StatusBadge value={s.status} tones={TONES} />
                <AbandonedBadge at={s.status === 'cancelled' ? s.abandoned_at : null} />
                {s.cancel_requested_at && s.status !== 'cancelled' && <Badge tone="warning">Cancel requested</Badge>}
              </div>
            ),
          },
          { header: 'Category', hideOnMobile: true, cell: (s) => <span className="text-xs">{catName(s.partnership_category_id)}</span> },
          {
            header: 'Next payment',
            hideOnMobile: true,
            cell: (s) => <span className="text-xs">{s.status === 'active' && s.next_billing_date ? formatDate(s.next_billing_date) : '—'}</span>,
          },
        ]}
      />
      <ResultSummary page={page} pageSize={PAGE_SIZE} total={list.data?.total} noun="recurring gifts" />
      <Pagination page={page} pageSize={PAGE_SIZE} total={list.data?.total ?? 0} onPageChange={(p) => setFilters((f) => ({ ...f, page: p }))} />

      <Dialog open={!!open} onClose={() => setOpen(null)} title="Recurring gift" size="lg">
        {open && <SubscriptionDetail key={open.id} sub={open} categoryName={catName(open.partnership_category_id)} onOpenDonation={setDonationId} />}
      </Dialog>
      <DonationDialog donationId={donationId} onClose={() => setDonationId(null)} />
    </>
  );
}
