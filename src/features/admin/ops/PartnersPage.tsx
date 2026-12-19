import { useState } from 'react';
import { AdminPageHeader, DataTable, StatCard, Toolbar } from '@/components/admin/AdminKit';
import { Badge, Dialog, FormMessage, Pagination, SelectField, Seo, useToast } from '@/components/ui';
import { Constants } from '@/integrations/supabase/types';
import { toCsv } from '@/lib/csv';
import { formatDate, formatMoney } from '@/lib/utils';
import { dbErrorMessage } from './shared/data';
import { DetailList, ExportButton, FilterChips, PanelHeading, ResultSummary, SearchField, StatusBadge, useDebouncedValue } from './shared/components';
import { humanize, PAGE_SIZE, partnersSectionsFor, todayStamp, type PartnersSection } from './shared/logic';
import { useAuth } from '@/lib/auth';
import { DateRangeFields, DonationDialog, DONATION_TONES } from './finance/components';
import { frequencyLabel } from './finance/receipt';
import { useFinanceSummary, usePartnershipCategories, usePartnerTotals } from './finance/queries';
import {
  fetchAllOffers,
  fetchAllPartners,
  useOffers,
  PARTNER_HISTORY_LIMIT,
  usePartnerGiving,
  usePartners,
  useUpdateOffer,
  useUpdatePartner,
  type Offer,
  type OfferFilters,
  type OfferStatus,
  type OfferType,
  type Partner,
  type PartnerFilters,
  type PartnerStatus,
} from './partners/queries';

const PARTNER_TONES = { active: 'success', paused: 'warning', inactive: 'neutral' } as const;
const OFFER_TONES = { new: 'warning', contacted: 'gold', accepted: 'success', declined: 'neutral', closed: 'neutral' } as const;

function useCategoryName() {
  const categories = usePartnershipCategories();
  return {
    categories: categories.data ?? [],
    name: (id: string | null) => (id ? (categories.data?.find((c) => c.id === id)?.name ?? '—') : 'Not chosen'),
  };
}

function givenSummary(received: { net_cents: number; currency: string; count: number }[]) {
  const n = received.reduce((sum, t) => sum + t.count, 0);
  return `${received.map((t) => formatMoney(t.net_cents, t.currency)).join(' + ')} after refunds, from ${n} paid ${n === 1 ? 'gift' : 'gifts'} (all time)`;
}

function PartnerDetail({ partner, onOpenDonation }: { partner: Partner; onOpenDonation: (id: string) => void }) {
  const toast = useToast();
  const giving = usePartnerGiving(partner.id);
  const update = useUpdatePartner();
  const { categories, name } = useCategoryName();
  const [p, setP] = useState(partner);
  // Lifetime total, added up by the database over ALL of the partner's gifts (the history list below is only the latest ones).
  const totals = usePartnerTotals(partner.id);

  async function save(patch: Parameters<typeof update.mutateAsync>[0]['patch'], message: string) {
    try {
      setP(await update.mutateAsync({ id: p.id, patch }));
      toast.success(message);
    } catch (err) {
      toast.error(dbErrorMessage(err));
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <DetailList
        items={[
          { label: 'Name', value: p.full_name },
          { label: 'Email', value: p.email },
          { label: 'Phone', value: p.phone },
          { label: 'Country', value: p.country },
          { label: 'Partner since', value: formatDate(p.started_at) },
          { label: 'Member account', value: p.user_id ? 'Linked to a member account' : 'Gave without an account' },
          { label: 'Name shown publicly', value: p.display_preference === 'public_name' ? 'Yes' : 'No (anonymous)' },
          { label: 'Wants partner updates', value: p.receive_updates ? 'Yes' : 'No' },
          {
            label: 'Total given',
            value: totals.isLoading
              ? 'Loading…'
              : totals.error
                ? 'The total did not load. Close and open the partner to try again.'
                : totals.data?.received.length
                  ? givenSummary(totals.data.received)
                  : 'Nothing received yet',
          },
        ]}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Partner status" value={p.status} disabled={update.isPending} onChange={(e) => save({ status: e.target.value as PartnerStatus }, 'Status updated.')}>
          {Constants.public.Enums.partner_status.map((s) => (
            <option key={s} value={s}>
              {humanize(s)}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Partnership category"
          value={p.partnership_category_id ?? ''}
          disabled={update.isPending}
          onChange={(e) => save({ partnership_category_id: e.target.value || null }, 'Category updated.')}
        >
          <option value="">Not chosen</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </SelectField>
      </div>
      <p className="-mt-3 text-xs text-mist-600">Current category: {name(p.partnership_category_id)}. Status here is the relationship; it does not change any recurring gift.</p>

      <div>
        <PanelHeading>Recurring gifts</PanelHeading>
        {giving.isLoading ? (
          <p className="text-sm text-mist-600">Loading…</p>
        ) : giving.error ? (
          <FormMessage tone="error">Giving history did not load.</FormMessage>
        ) : giving.data?.subscriptions.length ? (
          <ul className="flex flex-col gap-2 text-sm">
            {giving.data.subscriptions.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-2">
                {formatMoney(s.amount_cents, s.currency)} {frequencyLabel(s.frequency).toLowerCase()}
                <StatusBadge value={s.status} />
                {s.status === 'active' && s.next_billing_date && <span className="text-xs text-mist-600">next {formatDate(s.next_billing_date)}</span>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-mist-600">No recurring gifts.</p>
        )}
      </div>

      <div>
        <PanelHeading>Giving history</PanelHeading>
        {giving.data?.donations.length === PARTNER_HISTORY_LIMIT && (
          <p className="mb-3 text-xs text-mist-600">
            Showing the latest {PARTNER_HISTORY_LIMIT} gifts. The total above includes every gift; search Donations by the partner’s email to see them all.
          </p>
        )}
        {giving.data?.donations.length ? (
          <ul className="divide-y divide-ink/10 rounded-control border border-ink/10 text-sm">
            {giving.data.donations.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                <button type="button" className="text-left underline-offset-4 hover:underline" onClick={() => onOpenDonation(d.id)}>
                  {formatDate(d.paid_at ?? d.created_at)} · {formatMoney(d.amount_cents, d.currency)} · {frequencyLabel(d.frequency)}
                  {d.receipt_number ? ` · ${d.receipt_number}` : ''}
                </button>
                <StatusBadge value={d.status} tones={DONATION_TONES} />
              </li>
            ))}
          </ul>
        ) : (
          !giving.isLoading && <p className="text-sm text-mist-600">No gifts linked to this partner yet.</p>
        )}
      </div>
    </div>
  );
}

function PartnersPanel() {
  const { categories, name } = useCategoryName();
  const stats = useFinanceSummary();
  const [filters, setFilters] = useState<Omit<PartnerFilters, 'search'>>({ status: '', categoryId: '', from: '', to: '', page: 1 });
  const [search, setSearch] = useState('');
  const debounced = useDebouncedValue(search);
  const { page, ...rest } = filters;
  const all = { ...rest, search: debounced };
  const list = usePartners({ ...all, page });
  const [open, setOpen] = useState<Partner | null>(null);
  const [donationId, setDonationId] = useState<string | null>(null);
  const set = (patch: Partial<typeof filters>) => setFilters((f) => ({ ...f, page: 1, ...patch }));
  const stat = (v: number | undefined) => (stats.data ? (v ?? 0) : stats.error ? '—' : null);

  return (
    <section aria-label="Partners">
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label="Active partners" value={stat(stats.data?.active_partners)} />
        <StatCard label="New in the last 30 days" value={stat(stats.data?.new_partners_30d)} />
        <StatCard label="All partners" value={stat(stats.data?.total_partners)} />
      </div>
      <Toolbar>
        <SearchField
          label="Search partners"
          placeholder="Name, email, phone or country"
          value={search}
          onChange={(v) => {
            setSearch(v);
            set({});
          }}
        />
        <SelectField label="Status" className="sm:w-40" value={filters.status} onChange={(e) => set({ status: e.target.value as PartnerStatus | '' })}>
          <option value="">All</option>
          {Constants.public.Enums.partner_status.map((s) => (
            <option key={s} value={s}>
              {humanize(s)}
            </option>
          ))}
        </SelectField>
        <SelectField label="Category" className="sm:w-56" value={filters.categoryId} onChange={(e) => set({ categoryId: e.target.value })}>
          <option value="">All categories</option>
          <option value="none">Not chosen</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </SelectField>
      </Toolbar>
      <Toolbar>
        <DateRangeFields label="Partner since" from={filters.from} to={filters.to} onChange={(from, to) => set({ from, to })} />
        <ExportButton
          filename={`partners-${todayStamp()}`}
          build={async () => {
            const rows = await fetchAllPartners(all);
            const csv = toCsv(rows, [
              { header: 'Full name', value: (p) => p.full_name },
              { header: 'Email', value: (p) => p.email },
              { header: 'Phone', value: (p) => p.phone },
              { header: 'Country', value: (p) => p.country },
              { header: 'Status', value: (p) => p.status },
              { header: 'Category', value: (p) => name(p.partnership_category_id) },
              { header: 'Display publicly', value: (p) => p.display_preference === 'public_name' },
              { header: 'Receive updates', value: (p) => p.receive_updates },
              { header: 'Has member account', value: (p) => !!p.user_id },
              { header: 'Partner since', value: (p) => p.started_at },
            ]);
            return { csv, count: rows.length };
          }}
        />
      </Toolbar>
      <DataTable
        caption="Partners"
        rows={list.data?.rows}
        loading={list.isLoading}
        error={list.error}
        onRetry={() => list.refetch()}
        rowKey={(p) => p.id}
        empty={{ title: 'No partners in this view', body: 'People become partners when they give, or when members choose to partner from their dashboard.' }}
        columns={[
          {
            header: 'Partner',
            cell: (p) => (
              <div className="min-w-[10rem]">
                <button type="button" onClick={() => setOpen(p)} className="text-left font-semibold underline-offset-4 hover:underline focus-visible:underline">
                  {p.full_name}
                </button>
                <p className="break-all text-xs text-mist-600">{p.email}</p>
              </div>
            ),
          },
          { header: 'Category', hideOnMobile: true, cell: (p) => <span className="text-xs">{name(p.partnership_category_id)}</span> },
          {
            header: 'Status',
            cell: (p) => (
              <div className="flex flex-col items-start gap-1">
                <StatusBadge value={p.status} tones={PARTNER_TONES} />
                {p.receive_updates && <Badge>Wants updates</Badge>}
              </div>
            ),
          },
          { header: 'Since', hideOnMobile: true, cell: (p) => <span className="text-xs">{formatDate(p.started_at)}</span> },
        ]}
      />
      <ResultSummary page={page} pageSize={PAGE_SIZE} total={list.data?.total} noun="partners" />
      <Pagination page={page} pageSize={PAGE_SIZE} total={list.data?.total ?? 0} onPageChange={(n) => setFilters((f) => ({ ...f, page: n }))} />
      <Dialog open={!!open} onClose={() => setOpen(null)} title="Partner" size="lg">
        {open && <PartnerDetail key={open.id} partner={open} onOpenDonation={setDonationId} />}
      </Dialog>
      <DonationDialog donationId={donationId} onClose={() => setDonationId(null)} />
    </section>
  );
}

function OfferDetail({ offer, categoryName }: { offer: Offer; categoryName: string }) {
  const toast = useToast();
  const update = useUpdateOffer();
  const [o, setO] = useState(offer);
  return (
    <div className="flex flex-col gap-6">
      <DetailList
        items={[
          { label: 'Name', value: o.full_name },
          { label: 'Organisation', value: o.organisation },
          { label: 'Email', value: <a className="text-gold-700 underline" href={`mailto:${o.email}`}>{o.email}</a> },
          { label: 'Phone', value: o.phone },
          { label: 'Kind of support', value: humanize(o.offer_type) },
          { label: 'Category', value: categoryName },
          { label: 'Wants updates', value: o.receive_updates ? 'Yes' : 'No' },
          { label: 'Received', value: formatDate(o.created_at) },
          { label: 'Last handled', value: o.handled_at ? formatDate(o.handled_at) : null },
        ]}
      />
      <div>
        <PanelHeading>Message</PanelHeading>
        <p className="whitespace-pre-wrap rounded-control border border-ink/10 bg-ivory px-4 py-3">{o.message}</p>
      </div>
      <SelectField
        label="Status"
        className="sm:w-64"
        value={o.status}
        disabled={update.isPending}
        onChange={async (e) => {
          try {
            setO(await update.mutateAsync({ id: o.id, status: e.target.value as OfferStatus }));
            toast.success('Status updated.');
          } catch (err) {
            toast.error(dbErrorMessage(err));
          }
        }}
      >
        {Constants.public.Enums.offer_status.map((s) => (
          <option key={s} value={s}>
            {humanize(s)}
          </option>
        ))}
      </SelectField>
    </div>
  );
}

function OffersPanel() {
  const { name } = useCategoryName();
  const [filters, setFilters] = useState<Omit<OfferFilters, 'search'>>({ status: 'new', type: '', from: '', to: '', page: 1 });
  const [search, setSearch] = useState('');
  const debounced = useDebouncedValue(search);
  const { page, ...rest } = filters;
  const all = { ...rest, search: debounced };
  const list = useOffers({ ...all, page });
  const [open, setOpen] = useState<Offer | null>(null);
  const set = (patch: Partial<typeof filters>) => setFilters((f) => ({ ...f, page: 1, ...patch }));

  return (
    <section aria-label="Non-financial partnership offers">
      <p className="mb-4 max-w-2xl text-sm text-mist-600">Offers of volunteering, professional services, equipment, sponsorship and other practical support from the Partner page.</p>
      <Toolbar>
        <SearchField
          label="Search offers"
          placeholder="Name, organisation or message"
          value={search}
          onChange={(v) => {
            setSearch(v);
            set({});
          }}
        />
        <SelectField label="Status" className="sm:w-40" value={filters.status} onChange={(e) => set({ status: e.target.value as OfferStatus | '' })}>
          <option value="">All</option>
          {Constants.public.Enums.offer_status.map((s) => (
            <option key={s} value={s}>
              {humanize(s)}
            </option>
          ))}
        </SelectField>
        <SelectField label="Kind of support" className="sm:w-52" value={filters.type} onChange={(e) => set({ type: e.target.value as OfferType | '' })}>
          <option value="">Any</option>
          {Constants.public.Enums.partnership_offer_type.map((t) => (
            <option key={t} value={t}>
              {humanize(t)}
            </option>
          ))}
        </SelectField>
      </Toolbar>
      <Toolbar>
        <DateRangeFields label="Received" from={filters.from} to={filters.to} onChange={(from, to) => set({ from, to })} />
        <ExportButton
          filename={`partnership-offers-${todayStamp()}`}
          build={async () => {
            const rows = await fetchAllOffers(all);
            const csv = toCsv(rows, [
              { header: 'Received at', value: (o) => o.created_at },
              { header: 'Status', value: (o) => o.status },
              { header: 'Full name', value: (o) => o.full_name },
              { header: 'Organisation', value: (o) => o.organisation },
              { header: 'Email', value: (o) => o.email },
              { header: 'Phone', value: (o) => o.phone },
              { header: 'Kind of support', value: (o) => o.offer_type },
              { header: 'Category', value: (o) => name(o.partnership_category_id) },
              { header: 'Message', value: (o) => o.message },
              { header: 'Receive updates', value: (o) => o.receive_updates },
            ]);
            return { csv, count: rows.length };
          }}
        />
      </Toolbar>
      <DataTable
        caption="Partnership offers"
        rows={list.data?.rows}
        loading={list.isLoading}
        error={list.error}
        onRetry={() => list.refetch()}
        rowKey={(o) => o.id}
        empty={
          filters.status === 'new' && !debounced && !filters.type
            ? { title: 'No new offers', body: 'Offers of practical support sent from the Partner page will appear here.' }
            : { title: 'No offers in this view', body: 'Change the filters.' }
        }
        columns={[
          {
            header: 'From',
            cell: (o) => (
              <div className="min-w-[10rem]">
                <button type="button" onClick={() => setOpen(o)} className="text-left font-semibold underline-offset-4 hover:underline focus-visible:underline">
                  {o.full_name}
                </button>
                <p className="text-xs text-mist-600">{o.organisation ?? o.email}</p>
              </div>
            ),
          },
          { header: 'Support', cell: (o) => <span className="text-xs">{humanize(o.offer_type)}</span> },
          { header: 'Status', cell: (o) => <StatusBadge value={o.status} tones={OFFER_TONES} /> },
          { header: 'Message', hideOnMobile: true, cell: (o) => <span className="line-clamp-2 text-xs">{o.message}</span> },
          { header: 'Received', hideOnMobile: true, cell: (o) => <span className="text-xs">{formatDate(o.created_at)}</span> },
        ]}
      />
      <ResultSummary page={page} pageSize={PAGE_SIZE} total={list.data?.total} noun="offers" />
      <Pagination page={page} pageSize={PAGE_SIZE} total={list.data?.total ?? 0} onPageChange={(n) => setFilters((f) => ({ ...f, page: n }))} />
      <Dialog open={!!open} onClose={() => setOpen(null)} title="Partnership offer" size="lg">
        {open && <OfferDetail key={open.id} offer={open} categoryName={name(open.partnership_category_id)} />}
      </Dialog>
    </section>
  );
}

export default function PartnersPage() {
  const { roles } = useAuth();
  const sections = partnersSectionsFor(roles);
  const [chosen, setTab] = useState<PartnersSection>(sections[0] ?? 'offers');
  const tab = sections.includes(chosen) ? chosen : (sections[0] ?? 'offers');
  return (
    <>
      <Seo title="Partners" noindex />
      <AdminPageHeader
        title="Partners"
        description={
          sections.includes('partners')
            ? 'Financial partners and their giving, and offers of practical (non-financial) support.'
            : 'Offers of practical (non-financial) support. Financial partners and giving are handled by the finance team.'
        }
      />
      {sections.length > 1 && (
        <div className="mb-8">
          <FilterChips
            label="Partners section"
            value={tab}
            options={[
              { value: 'partners', label: 'Partners' },
              { value: 'offers', label: 'Offers of support' },
            ]}
            onChange={setTab}
          />
        </div>
      )}
      {tab === 'partners' ? <PartnersPanel /> : <OffersPanel />}
    </>
  );
}
