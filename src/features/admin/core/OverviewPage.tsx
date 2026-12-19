import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AdminPageHeader, StatCard } from '@/components/admin/AdminKit';
import { ErrorState, SelectField, Seo, Skeleton } from '@/components/ui';
import { canAccess, useAuth, type AdminArea } from '@/lib/auth';
import { formatDate, formatMoney, formatTime } from '@/lib/utils';
import { activityLabel, actorLabel, barWidths, financeAttention, isPeriodId, PERIODS, periodStart, type PeriodId } from './lib';
import {
  useAdminOverview,
  useContributionsByCategory,
  useFinanceSummary,
  usePartnerStats,
  useRecentActivity,
  type Overview,
} from './queries';

const n = (v: number | null | undefined) => (v ?? 0).toLocaleString('en-GB');

export default function OverviewPage() {
  const { roles, user } = useAuth();
  const [params, setParams] = useSearchParams();
  const rawPeriod = params.get('period');
  const period: PeriodId = isPeriodId(rawPeriod) ? rawPeriod : '30d';
  const periodLabel = PERIODS.find((p) => p.id === period)!.label.toLowerCase();

  // Round to the minute so the query key is stable across re-renders.
  const { since, until } = useMemo(() => {
    const now = new Date();
    now.setSeconds(0, 0);
    const end = new Date(now.getTime() + 60_000);
    return { since: periodStart(period, now).toISOString(), until: end.toISOString() };
  }, [period]);

  const finance = canAccess('finance', roles);
  const overview = useAdminOverview(since);
  const financeSummary = useFinanceSummary(since, until, finance);
  const partnerStats = usePartnerStats(finance);
  const byCategory = useContributionsByCategory(since, until, finance);

  return (
    <>
      <Seo title="Dashboard" noindex />
      <AdminPageHeader
        title="Dashboard"
        description="An overview of the areas your role looks after. Figures for areas outside your role are not shown."
        actions={
          <SelectField
            label="Period"
            value={period}
            onChange={(e) => setParams(e.target.value === '30d' ? {} : { period: e.target.value }, { replace: true })}
            className="w-48"
          >
            {PERIODS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </SelectField>
        }
      />

      {overview.error ? (
        <ErrorState title="The dashboard figures did not load" onRetry={() => void overview.refetch()} />
      ) : (
        <OverviewStats data={overview.data} loading={overview.isLoading} periodLabel={periodLabel} />
      )}

      {finance && (
        <section aria-labelledby="giving-heading" className="mt-12">
          <h2 id="giving-heading" className="text-2xl">
            Partnership and giving
          </h2>
          <p className="mt-1 text-sm text-mist-600">
            Received amounts count paid gifts in the period ({periodLabel}). Recurring commitments are the active monthly and annual agreements right now.
          </p>
          <FinanceStats summary={financeSummary} partners={partnerStats} />
          <CategoryBreakdown query={byCategory} periodLabel={periodLabel} />
        </section>
      )}

      <RecentActivity me={user?.id ?? null} />
    </>
  );
}

function OverviewStats({ data, loading, periodLabel }: { data: Overview | undefined; loading: boolean; periodLabel: string }) {
  const { roles } = useAuth();
  const v = (x: number | null | undefined) => (loading ? null : n(x));
  // A figure the caller's role does not cover comes back null: leave it out entirely.
  const show = (key: keyof Overview) => loading || (data !== undefined && data[key] !== null);
  const cards: { key: keyof Overview; label: string; hint?: string; to?: string; area: AdminArea }[] = [
    { key: 'total_members', area: 'members', label: 'Registered members', to: '/admin/members' },
    { key: 'new_members', area: 'members', label: 'New members', hint: `Joined ${periodLabel}` },
    { key: 'members_pending_deletion', area: 'members', label: 'Deletion requests', hint: 'Waiting to be processed', to: '/admin/members?filter=deletion' },
    { key: 'upcoming_events', area: 'events', label: 'Upcoming events', hint: 'Published, not yet started', to: '/admin/events' },
    { key: 'new_event_registrations', area: 'events', label: 'Event registrations', hint: `Made ${periodLabel}` },
    { key: 'new_prayer_requests', area: 'prayer', label: 'New prayer requests', hint: 'Not yet picked up', to: '/admin/prayer' },
    { key: 'pending_testimonies', area: 'testimonies', label: 'Pending testimonies', hint: 'Waiting for review', to: '/admin/testimonies' },
    { key: 'new_contact_submissions', area: 'contact', label: 'New contact messages', to: '/admin/contact' },
    { key: 'newsletter_subscribers', area: 'newsletter', label: 'Newsletter subscribers', to: '/admin/newsletter' },
    { key: 'published_videos', area: 'media', label: 'Published videos', to: '/admin/media' },
  ];
  const visible = loading ? cards.slice(0, 4) : cards.filter((c) => show(c.key));
  if (!loading && visible.length === 0) return null;
  return (
    <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4" aria-busy={loading || undefined}>
      {visible.map((c) => (
        <li key={c.key}>
          <StatCard
            label={c.label}
            value={v(data?.[c.key])}
            hint={
              <>
                {c.hint}
                {c.to && !loading && canAccess(c.area, roles) && (
                  <>
                    {c.hint && ' · '}
                    <Link to={c.to} className="font-semibold text-gold-700 underline underline-offset-2 hover:text-ink">
                      View<span className="sr-only"> {c.label.toLowerCase()}</span>
                    </Link>
                  </>
                )}
              </>
            }
          />
        </li>
      ))}
    </ul>
  );
}

function FinanceStats({
  summary,
  partners,
}: {
  summary: ReturnType<typeof useFinanceSummary>;
  partners: ReturnType<typeof usePartnerStats>;
}) {
  const p = partners.data;
  const attention = p ? financeAttention(p.past_due_subscriptions, p.open_refund_requests) : null;
  if (summary.error || partners.error) {
    return <ErrorState title="The giving figures did not load" onRetry={() => void Promise.all([summary.refetch(), partners.refetch()])} />;
  }
  const rows = summary.data ?? [];
  const money = (pick: (r: (typeof rows)[number]) => number) =>
    summary.isLoading ? null : rows.length === 0 ? formatMoney(0) : rows.map((r) => formatMoney(pick(r), r.currency)).join(' · ');
  return (
    <ul className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-3">
      <li>
        <StatCard
          label="Active partners"
          value={partners.isLoading ? null : n(p?.active_partners)}
          hint={p ? `${n(p.total_partners)} ${p.total_partners === 1 ? 'partner' : 'partners'} in total` : undefined}
        />
      </li>
      <li>
        <StatCard label="Monthly recurring" value={money((r) => r.monthly_recurring_cents)} hint="Active monthly commitments, per month" />
      </li>
      <li>
        <StatCard label="Annual recurring" value={money((r) => r.annual_recurring_cents)} hint="Active annual commitments, per year" />
      </li>
      <li>
        <StatCard
          label="Active recurring agreements"
          value={summary.isLoading ? null : n(rows.reduce((sum, r) => sum + r.active_subscriptions, 0))}
          hint="Monthly and annual, all currencies"
        />
      </li>
      <li>
        <StatCard label="Once-off received" value={money((r) => r.once_off_received_cents)} hint="Paid once-off gifts in the period" />
      </li>
      <li>
        <StatCard label="Recurring received" value={money((r) => r.recurring_received_cents)} hint="Paid monthly and annual gifts in the period" />
      </li>
      {attention && p && (
        <li className="col-span-2 md:col-span-3">
          <p className="rounded-control border-l-4 border-warning bg-warning-soft px-4 py-3 text-sm">
            {attention}
            {p.past_due_subscriptions > 0 && (
              <>
                {' '}
                <Link to="/admin/recurring" className="font-semibold underline underline-offset-2">
                  Review recurring giving
                </Link>
              </>
            )}
            {p.open_refund_requests > 0 && (
              <>
                {' '}
                <Link to="/admin/refunds" className="font-semibold underline underline-offset-2">
                  Review refunds
                </Link>
              </>
            )}
          </p>
        </li>
      )}
    </ul>
  );
}

function CategoryBreakdown({ query, periodLabel }: { query: ReturnType<typeof useContributionsByCategory>; periodLabel: string }) {
  const data = query.data;
  const byCurrency = useMemo(() => {
    const m = new Map<string, NonNullable<typeof data>>();
    for (const r of data ?? []) m.set(r.currency, [...(m.get(r.currency) ?? []), r]);
    return [...m.entries()];
  }, [data]);

  return (
    <div className="mt-8 rounded-control border border-ink/10 bg-white p-5 sm:p-6">
      <h3 className="text-xl">Contributions by partnership category</h3>
      <p className="mt-1 text-sm text-mist-600">Paid gifts {periodLabel}, after refunds. Each currency is shown separately.</p>
      {query.error ? (
        <ErrorState title="This breakdown did not load" onRetry={() => void query.refetch()} />
      ) : query.isLoading ? (
        <div className="mt-5 space-y-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-6 w-full" />
          ))}
        </div>
      ) : byCurrency.length === 0 ? (
        <p className="mt-5 text-sm text-mist-600">No paid contributions in this period. Choose a longer period to see earlier giving.</p>
      ) : (
        byCurrency.map(([currency, rows]) => {
          const widths = barWidths(rows.map((r) => r.total_cents));
          return (
            <table key={currency} className="mt-5 w-full border-collapse text-sm">
              <caption className="pb-2 text-left text-xs font-semibold text-mist-600">{currency}</caption>
              <thead className="sr-only">
                <tr>
                  <th scope="col">Category</th>
                  <th scope="col">Share of the largest category</th>
                  <th scope="col">Total</th>
                  <th scope="col">Gifts</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={`${r.partnership_category_id ?? 'none'}-${currency}`} className="border-t border-ink/5">
                    <th scope="row" className="w-2/5 py-2.5 pr-3 text-left font-normal sm:w-1/3">
                      {r.category_name}
                    </th>
                    <td className="hidden w-1/2 py-2.5 pr-4 sm:table-cell" aria-hidden="true">
                      <div className="h-3 w-full">
                        <div
                          className="h-3 rounded-r-[4px] bg-ink"
                          style={{ width: `${widths[i] ?? 0}%` }}
                          title={`${r.category_name}: ${formatMoney(r.total_cents, currency)}`}
                        />
                      </div>
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-3 text-right font-semibold tabular-nums">{formatMoney(r.total_cents, currency)}</td>
                    <td className="whitespace-nowrap py-2.5 text-right tabular-nums text-mist-600">
                      {n(r.donation_count)} {r.donation_count === 1 ? 'gift' : 'gifts'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          );
        })
      )}
    </div>
  );
}

function RecentActivity({ me }: { me: string | null }) {
  const q = useRecentActivity(15);
  return (
    <section aria-labelledby="activity-heading" className="mt-12">
      <h2 id="activity-heading" className="text-2xl">
        Recent activity
      </h2>
      <p className="mt-1 text-sm text-mist-600">The latest changes in the areas your role covers. Sensitive records are listed without their contents.</p>
      <div className="mt-5 rounded-control border border-ink/10 bg-white">
        {q.error ? (
          <ErrorState title="Recent activity did not load" onRetry={() => void q.refetch()} className="px-6" />
        ) : q.isLoading ? (
          <div className="space-y-3 p-5">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-5 w-full" />
            ))}
          </div>
        ) : !q.data || q.data.rows.length === 0 ? (
          <p className="p-5 text-sm text-mist-600">Nothing has happened yet in your areas. Changes made by staff, members and visitors will be listed here.</p>
        ) : (
          <ol>
            {q.data.rows.map((r) => (
              <li key={r.id} className="flex flex-col gap-0.5 border-b border-ink/5 px-5 py-3 last:border-0 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
                <p className="min-w-0 text-sm">
                  <span className="font-semibold">{activityLabel(r)}</span>
                  {r.summary && <span className="text-mist-600"> · {r.summary}</span>}
                  <span className="block text-xs text-mist-600">by {actorLabel(r, me, q.data.names)}</span>
                </p>
                <time dateTime={r.occurred_at} className="shrink-0 text-xs text-mist-600">
                  {formatDate(r.occurred_at, { day: 'numeric', month: 'short' })} · {formatTime(r.occurred_at)}
                </time>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
