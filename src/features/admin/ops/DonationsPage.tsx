import { useState } from 'react';
import { Plus } from 'lucide-react';
import { AdminPageHeader, DataTable, StatCard, Toolbar } from '@/components/admin/AdminKit';
import { Badge, Button, Pagination, SelectField, Seo } from '@/components/ui';
import { Constants } from '@/integrations/supabase/types';
import { toCsv } from '@/lib/csv';
import { formatDate, formatMoney } from '@/lib/utils';
import { ExportButton, ResultSummary, SearchField, StatusBadge, useDebouncedValue } from './shared/components';
import { humanize, PAGE_SIZE, todayStamp } from './shared/logic';
import { AbandonedBadge, CurrencyTotals, DateRangeFields, DonationDialog, DONATION_TONES } from './finance/components';
import { RecordDonationDialog } from './finance/RecordDonationDialog';
import { frequencyLabel, providerLabel } from './finance/receipt';
import {
  donationDateColumn,
  fetchAllDonations,
  useDonations,
  useDonationTotals,
  usePartnershipCategories,
  useProjects,
  type DonationFilters,
  type Frequency,
  type Provider,
  type ReceivedStatus,
} from './finance/queries';

export default function DonationsPage() {
  const [filters, setFilters] = useState<Omit<DonationFilters, 'search'>>({
    status: 'received',
    from: '',
    to: '',
    categoryId: '',
    projectId: '',
    frequency: '',
    provider: '',
    page: 1,
  });
  const [search, setSearch] = useState('');
  const debounced = useDebouncedValue(search);
  const { page, ...rest } = filters;
  const all = { ...rest, search: debounced };
  const list = useDonations({ ...all, page });
  const totals = useDonationTotals(all);
  const categories = usePartnershipCategories();
  const projects = useProjects();
  const [openId, setOpenId] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const set = (patch: Partial<typeof filters>) => setFilters((f) => ({ ...f, page: 1, ...patch }));
  const catName = (id: string | null) => (id ? (categories.data?.find((c) => c.id === id)?.name ?? '—') : 'Unassigned');
  const projName = (id: string | null) => (id ? (projects.data?.find((p) => p.id === id)?.name ?? '—') : '');
  const dateCol = donationDateColumn(filters.status);
  const received = filters.status === 'received' || filters.status === 'paid' || filters.status === 'refunded';

  return (
    <>
      <Seo title="Donations" noindex />
      <AdminPageHeader
        title="Donations"
        description="Every gift, as confirmed by the payment gateway or recorded by finance. Card payments are marked paid only when the gateway confirms them."
        actions={
          <Button onClick={() => setRecording(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Record a bank transfer
          </Button>
        }
      />

      <Toolbar>
        <SearchField
          label="Search"
          placeholder="Name, email, receipt or reference"
          value={search}
          onChange={(v) => {
            setSearch(v);
            set({});
          }}
        />
        <SelectField label="Status" className="sm:w-48" value={filters.status} onChange={(e) => set({ status: e.target.value as ReceivedStatus })}>
          <option value="received">Received (paid or refunded)</option>
          <option value="">All, including unpaid</option>
          <option value="abandoned">Abandoned (never paid)</option>
          {Constants.public.Enums.donation_status.map((s) => (
            <option key={s} value={s}>
              {humanize(s)}
            </option>
          ))}
        </SelectField>
        <DateRangeFields from={filters.from} to={filters.to} label={received ? 'Paid' : 'Started'} onChange={(from, to) => set({ from, to })} />
      </Toolbar>
      <Toolbar>
        <SelectField label="Category" className="sm:w-56" value={filters.categoryId} onChange={(e) => set({ categoryId: e.target.value })}>
          <option value="">All categories</option>
          <option value="none">Unassigned</option>
          {categories.data?.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </SelectField>
        <SelectField label="Project" className="sm:w-48" value={filters.projectId} onChange={(e) => set({ projectId: e.target.value })}>
          <option value="">All projects</option>
          {projects.data?.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </SelectField>
        <SelectField label="Frequency" className="sm:w-40" value={filters.frequency} onChange={(e) => set({ frequency: e.target.value as Frequency | '' })}>
          <option value="">Any</option>
          {Constants.public.Enums.donation_frequency.map((f) => (
            <option key={f} value={f}>
              {frequencyLabel(f)}
            </option>
          ))}
        </SelectField>
        <SelectField label="Method" className="sm:w-48" value={filters.provider} onChange={(e) => set({ provider: e.target.value as Provider | '' })}>
          <option value="">Any</option>
          {Constants.public.Enums.payment_provider.map((p) => (
            <option key={p} value={p}>
              {providerLabel(p)}
            </option>
          ))}
        </SelectField>
        <ExportButton
          filename={`donations-${todayStamp()}`}
          build={async () => {
            const rows = await fetchAllDonations(all);
            const csv = toCsv(rows, [
              { header: 'Receipt number', value: (d) => d.receipt_number },
              { header: 'Status', value: (d) => d.status },
              { header: 'Checkout expired at', value: (d) => d.abandoned_at },
              { header: 'Paid at', value: (d) => d.paid_at },
              { header: 'Created at', value: (d) => d.created_at },
              { header: 'Donor name', value: (d) => d.donor_name },
              { header: 'Donor email', value: (d) => d.donor_email },
              { header: 'Donor country', value: (d) => d.donor_country },
              { header: 'Display publicly', value: (d) => d.display_preference === 'public_name' },
              { header: 'Amount', value: (d) => (d.amount_cents / 100).toFixed(2) },
              { header: 'Refunded', value: (d) => (d.refunded_amount_cents / 100).toFixed(2) },
              { header: 'Fee', value: (d) => (d.fee_cents === null ? '' : (d.fee_cents / 100).toFixed(2)) },
              { header: 'Net', value: (d) => (d.net_cents === null ? '' : (d.net_cents / 100).toFixed(2)) },
              { header: 'Currency', value: (d) => d.currency },
              { header: 'Frequency', value: (d) => d.frequency },
              { header: 'Category', value: (d) => catName(d.partnership_category_id) },
              { header: 'Project', value: (d) => projName(d.project_id) },
              { header: 'Method', value: (d) => d.provider },
              { header: 'Payment reference', value: (d) => d.provider_payment_id },
              { header: 'Donation id', value: (d) => d.id },
            ]);
            return { csv, count: rows.length };
          }}
        />
      </Toolbar>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-live="polite">
        <CurrencyTotals
          totals={totals.data?.received}
          loading={totals.isLoading}
          label="Received, after refunds"
          emptyHint="No paid gifts in this view"
          hint={(t) =>
            `${t.count} paid ${t.count === 1 ? 'gift' : 'gifts'} · ${formatMoney(t.gross_cents, t.currency)} gross${t.refunded_cents ? ` · ${formatMoney(t.refunded_cents, t.currency)} refunded` : ''}`
          }
        />
        {!received && totals.data && (
          <StatCard
            label="Gifts in this view"
            value={totals.data.matching}
            hint={`${totals.data.matching - totals.data.received.reduce((n, t) => n + t.count, 0)} not paid (pending, failed or cancelled) are not added to any amount`}
          />
        )}
        {totals.error ? <StatCard label="Totals" value="—" hint="The totals did not load." /> : null}
      </div>

      <DataTable
        caption="Donations"
        rows={list.data?.rows}
        loading={list.isLoading}
        error={list.error}
        onRetry={() => list.refetch()}
        rowKey={(d) => d.id}
        empty={{
          title: 'No donations in this view',
          body: 'Change the filters or date range. Gifts appear here once the payment gateway confirms them, or when you record a bank transfer.',
        }}
        columns={[
          {
            header: 'Donor',
            cell: (d) => (
              <div className="min-w-[10rem]">
                <button type="button" onClick={() => setOpenId(d.id)} className="text-left font-semibold underline-offset-4 hover:underline focus-visible:underline">
                  {d.donor_name ?? 'Unknown donor'}
                </button>
                <p className="break-all text-xs text-mist-600">{d.donor_email}</p>
                {/* On a phone the status column is hidden; show it here instead. */}
                <div className="mt-1.5 flex flex-wrap gap-1 md:hidden">
                  <StatusBadge value={d.status} tones={DONATION_TONES} />
                  <AbandonedBadge at={d.status === 'cancelled' ? d.abandoned_at : null} />
                  {d.frequency !== 'once' && <Badge>{frequencyLabel(d.frequency)}</Badge>}
                </div>
              </div>
            ),
          },
          {
            header: 'Amount',
            className: 'text-right',
            cell: (d) => (
              <div className="whitespace-nowrap">
                <p className="font-semibold">{formatMoney(d.amount_cents, d.currency)}</p>
                {d.refunded_amount_cents > 0 && <p className="text-xs text-mist-600">−{formatMoney(d.refunded_amount_cents, d.currency)} refunded</p>}
              </div>
            ),
          },
          {
            header: 'Status',
            hideOnMobile: true,
            cell: (d) => (
              <div className="flex flex-col items-start gap-1">
                <StatusBadge value={d.status} tones={DONATION_TONES} />
                <AbandonedBadge at={d.status === 'cancelled' ? d.abandoned_at : null} />
                {d.frequency !== 'once' && <Badge>{frequencyLabel(d.frequency)}</Badge>}
              </div>
            ),
          },
          { header: 'Category', hideOnMobile: true, cell: (d) => <span className="text-xs">{catName(d.partnership_category_id)}{d.project_id ? ` · ${projName(d.project_id)}` : ''}</span> },
          {
            header: received ? 'Paid' : 'Date',
            hideOnMobile: true,
            cell: (d) => (
              <div className="text-xs">
                <p>{formatDate(d[dateCol] ?? d.created_at)}</p>
                <p className="text-mist-600">{d.receipt_number ?? providerLabel(d.provider)}</p>
              </div>
            ),
          },
        ]}
      />
      <ResultSummary page={page} pageSize={PAGE_SIZE} total={list.data?.total} noun="donations" />
      <Pagination page={page} pageSize={PAGE_SIZE} total={list.data?.total ?? 0} onPageChange={(p) => setFilters((f) => ({ ...f, page: p }))} />

      <DonationDialog donationId={openId} onClose={() => setOpenId(null)} />
      <RecordDonationDialog open={recording} onClose={() => setRecording(false)} />
    </>
  );
}
