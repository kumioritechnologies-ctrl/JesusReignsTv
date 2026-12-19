import { Link } from 'react-router-dom';
import { Pin } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { Badge, Seo } from '@/components/ui';
import { VideoStill } from '@/components/media';
import { formatDate, formatMoney } from '@/lib/utils';
import { SummaryPanel, SummaryRow } from './components/SummaryPanel';
import { inlineLink } from './components/AuthShell';
import {
  DONATION_STATUS,
  EVENT_STATUS,
  FREQUENCY,
  PARTNER_STATUS,
  PRAYER_CATEGORY,
  PRAYER_STATUS,
  REGISTRATION_STATUS,
  SUBSCRIPTION_STATUS,
  TESTIMONY_STATUS,
  eventPlace,
  formatEventStart,
  isEventUnderway,
  greeting,
  greetingName,
} from './lib/format';
import {
  useAnnouncements,
  usePartnershipSummary,
  usePrayerSummary,
  useRegistrationsSummary,
  useSavedSummary,
  useTestimonySummary,
  useUpcomingEvents,
} from './queries';

const shortDate = { day: 'numeric', month: 'short', year: 'numeric' } as const;

function SavedPanel() {
  const q = useSavedSummary();
  return (
    <SummaryPanel
      title="Saved videos"
      to="/member/saved"
      linkLabel={q.data && q.data.total > 0 ? `All saved (${q.data.total})` : 'Saved videos'}
      isLoading={q.isLoading}
      isError={q.isError}
      onRetry={() => q.refetch()}
      empty={
        q.data?.items.length === 0 ? (
          <>
            Messages you save appear here so you can come back to them. Browse the{' '}
            <Link to="/watch" className={inlineLink}>
              media library
            </Link>{' '}
            and choose “Save” on any message.
          </>
        ) : null
      }
    >
      <ul className="grid gap-5 sm:grid-cols-3">
        {q.data?.items.map((v) => (
          <li key={v.id}>
            <Link to={`/watch/${v.slug}`} className="group block">
              <VideoStill video={{ slug: v.slug, title: v.title, youtube_id: v.youtube_video_id, thumbnail_url: v.thumbnail_url }} />
              <span className="mt-2 line-clamp-2 block text-sm font-semibold leading-snug group-hover:underline group-hover:underline-offset-4">
                {v.title}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </SummaryPanel>
  );
}

function PrayerPanel() {
  const q = usePrayerSummary();
  return (
    <SummaryPanel
      title="Prayer requests"
      to="/member/prayer"
      linkLabel="Your requests"
      isLoading={q.isLoading}
      isError={q.isError}
      onRetry={() => q.refetch()}
      empty={
        q.data?.items.length === 0 ? (
          <>
            You have not sent a prayer request yet. Our prayer team would be glad to pray with you —{' '}
            <Link to="/prayer" className={inlineLink}>
              send a prayer request
            </Link>
            . Requests are never shown publicly.
          </>
        ) : null
      }
    >
      <ul>
        {q.data?.items.map((p) => (
          <SummaryRow key={p.id} meta={formatDate(p.created_at, shortDate)}>
            <span className="mr-3 font-semibold">{PRAYER_CATEGORY[p.category]}</span>
            <Badge tone={PRAYER_STATUS[p.status].tone}>{PRAYER_STATUS[p.status].label}</Badge>
          </SummaryRow>
        ))}
      </ul>
      {q.data && q.data.total > q.data.items.length && (
        <p className="mt-3 text-xs text-mist-600">and {q.data.total - q.data.items.length} more</p>
      )}
    </SummaryPanel>
  );
}

function TestimoniesPanel() {
  const q = useTestimonySummary();
  return (
    <SummaryPanel
      title="Testimonies"
      to="/member/testimonies"
      linkLabel="Your testimonies"
      isLoading={q.isLoading}
      isError={q.isError}
      onRetry={() => q.refetch()}
      empty={
        q.data?.items.length === 0 ? (
          <>
            Has God done something in your life you would like to share?{' '}
            <Link to="/testimonies/share" className={inlineLink}>
              Share your testimony
            </Link>
            . Nothing is published without your consent and our review.
          </>
        ) : null
      }
    >
      <ul>
        {q.data?.items.map((t) => (
          <SummaryRow key={t.id} meta={formatDate(t.created_at, shortDate)}>
            <span className="mr-3 font-semibold">{t.title?.trim() || 'Untitled testimony'}</span>
            <Badge tone={TESTIMONY_STATUS[t.status].tone}>{TESTIMONY_STATUS[t.status].label}</Badge>
          </SummaryRow>
        ))}
      </ul>
    </SummaryPanel>
  );
}

function EventsPanel() {
  const mine = useRegistrationsSummary();
  const upcoming = useUpcomingEvents();
  const registeredIds = new Set(mine.data?.items.map((r) => r.event.id));
  const others = (upcoming.data ?? []).filter((e) => !registeredIds.has(e.id));
  const nothing = mine.data?.items.length === 0 && others.length === 0;

  return (
    <SummaryPanel
      title="Events"
      to="/member/events"
      linkLabel="Your events"
      isLoading={mine.isLoading || upcoming.isLoading}
      isError={mine.isError || upcoming.isError}
      onRetry={() => {
        void mine.refetch();
        void upcoming.refetch();
      }}
      empty={
        nothing ? (
          <>
            There are no upcoming events scheduled right now. When the ministry announces one, you will see it here and on the{' '}
            <Link to="/events" className={inlineLink}>
              events page
            </Link>
            .
          </>
        ) : null
      }
    >
      {mine.data && mine.data.items.length > 0 && (
        <>
          <h3 className="mb-1 font-sans text-sm font-semibold text-mist-600">You are registered for</h3>
          <ul className="mb-6">
            {mine.data.items.map((r) => (
              <SummaryRow key={r.id} to={`/events/${r.event.slug}`} meta={formatEventStart(r.event.starts_at, r.event.timezone)}>
                <span className="mr-3 font-semibold">{r.event.title}</span>
                <Badge tone={REGISTRATION_STATUS[r.status].tone}>{REGISTRATION_STATUS[r.status].label}</Badge>
                {isEventUnderway(r.event) && (
                  <Badge tone="gold" className="ml-2">
                    Under way
                  </Badge>
                )}
                {EVENT_STATUS[r.event.status] && (
                  <Badge tone={EVENT_STATUS[r.event.status]!.tone} className="ml-2">
                    {EVENT_STATUS[r.event.status]!.label}
                  </Badge>
                )}
              </SummaryRow>
            ))}
          </ul>
        </>
      )}
      {others.length > 0 && (
        <>
          <h3 className="mb-1 font-sans text-sm font-semibold text-mist-600">Coming up</h3>
          <ul>
            {others.map((e) => (
              <SummaryRow key={e.id} to={`/events/${e.slug}`} meta={formatEventStart(e.starts_at, e.timezone)}>
                <span className="font-semibold">{e.title}</span>
                <span className="block text-xs text-mist-600">{eventPlace(e)}</span>
                {EVENT_STATUS[e.status] && (
                  <Badge tone={EVENT_STATUS[e.status]!.tone} className="mt-1">
                    {EVENT_STATUS[e.status]!.label}
                  </Badge>
                )}
              </SummaryRow>
            ))}
          </ul>
        </>
      )}
    </SummaryPanel>
  );
}

function GivingPanel() {
  const q = usePartnershipSummary();
  const d = q.data;
  const nothing = d && !d.partner && d.subscriptions.length === 0 && d.donations.length === 0;
  return (
    <SummaryPanel
      title="Partnership and giving"
      to="/member/giving"
      linkLabel="Giving history"
      isLoading={q.isLoading}
      isError={q.isError}
      onRetry={() => q.refetch()}
      empty={
        nothing ? (
          <>
            Your membership is free and complete as it is. If you ever choose to support the ministry, you can read about{' '}
            <Link to="/partner" className={inlineLink}>
              partnering with the vision
            </Link>
            ; your gifts and receipts will then be listed here.
          </>
        ) : null
      }
    >
      {d && (
        <div className="flex flex-col gap-5">
          {d.partner && (
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <Badge tone={PARTNER_STATUS[d.partner.status].tone}>{PARTNER_STATUS[d.partner.status].label}</Badge>
              {d.partner.partnership_category?.name && <span>{d.partner.partnership_category.name}</span>}
              <span className="text-mist-600">since {formatDate(d.partner.started_at, shortDate)}</span>
            </p>
          )}
          {d.subscriptions.length > 0 && (
            <div>
              <h3 className="mb-1 font-sans text-sm font-semibold text-mist-600">Regular giving</h3>
              <ul>
                {d.subscriptions.map((s) => (
                  <SummaryRow
                    key={s.id}
                    meta={
                      s.cancel_requested_at
                        ? 'Cancellation requested'
                        : s.next_billing_date && s.status === 'active'
                          ? `Next: ${formatDate(s.next_billing_date, shortDate)}`
                          : undefined
                    }
                  >
                    <span className="mr-3 font-semibold">
                      {formatMoney(s.amount_cents, s.currency)} {FREQUENCY[s.frequency].toLowerCase()}
                    </span>
                    <Badge tone={SUBSCRIPTION_STATUS[s.status].tone}>{SUBSCRIPTION_STATUS[s.status].label}</Badge>
                  </SummaryRow>
                ))}
              </ul>
            </div>
          )}
          {d.donations.length > 0 && (
            <div>
              <h3 className="mb-1 font-sans text-sm font-semibold text-mist-600">Recent gifts</h3>
              <ul>
                {d.donations.map((g) => (
                  <SummaryRow key={g.id} meta={formatDate(g.paid_at ?? g.created_at, shortDate)}>
                    <span className="mr-3 font-semibold">{formatMoney(g.amount_cents, g.currency)}</span>
                    <span className="mr-3 text-sm text-mist-600">{FREQUENCY[g.frequency]}</span>
                    <Badge tone={DONATION_STATUS[g.status].tone}>{DONATION_STATUS[g.status].label}</Badge>
                  </SummaryRow>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </SummaryPanel>
  );
}

function AnnouncementsPanel() {
  const q = useAnnouncements(1, 3);
  return (
    <SummaryPanel
      title="Announcements"
      to="/member/announcements"
      linkLabel="All announcements"
      isLoading={q.isLoading}
      isError={q.isError}
      onRetry={() => q.refetch()}
      empty={q.data?.items.length === 0 ? 'There are no announcements right now. News for members will appear here.' : null}
    >
      <ul>
        {q.data?.items.map((a) => (
          <SummaryRow key={a.id} to={`/member/announcements#a-${a.id}`} meta={formatDate(a.published_at, shortDate)}>
            {a.is_pinned && <Pin className="mr-2 inline h-3.5 w-3.5 text-gold-700" aria-label="Pinned" />}
            <span className="font-semibold">{a.title}</span>
          </SummaryRow>
        ))}
      </ul>
    </SummaryPanel>
  );
}

export default function DashboardPage() {
  const { profile } = useAuth();
  const name = greetingName(profile);

  return (
    <>
      <Seo title="Your dashboard" noindex />
      <header className="max-w-3xl">
        <h1 className="text-4xl">
          {greeting()}
          {name ? `, ${name}` : ''}.
        </h1>
        <p className="mt-4 text-lg text-mist-600">
          Welcome to your member area. Here is what is happening with your account and in the ministry.
        </p>
      </header>

      <div className="mt-12 grid gap-x-12 gap-y-12 xl:grid-cols-2">
        <AnnouncementsPanel />
        <EventsPanel />
        <SavedPanel />
        <PrayerPanel />
        <TestimoniesPanel />
        <GivingPanel />
      </div>
    </>
  );
}
