import { lazy, Suspense, useState } from 'react';
import { Link } from 'react-router-dom';
import { Play } from 'lucide-react';
import { Badge, ButtonAnchor, ButtonLink, EmptyState, ErrorState, Section, SectionHeading, Skeleton } from '@/components/ui';
import { MediaSlot, VideoPlayer, VideoStill } from '@/components/media';
import { parseTestimonyVideoUrl } from '@/features/community/lib/videoLink';
import { useAuth } from '@/lib/auth';
import { useContent } from '@/lib/content';
import { cn, formatDate } from '@/lib/utils';
import { youTubeWatchUrl } from '@/lib/youtube';
import { eventDateParts, eventPlace, eventStatusLabel, eventTypeLabel } from '../lib/events';
import { isPlaceholder, splitList } from '../lib/richText';
import {
  useHomeCategories,
  useHomeTestimonies,
  useTestimonyImageUrl,
  usePartnershipCategories,
  useUpcomingEvents,
  type LatestMessage,
} from '../queries';
// The two homepage forms are the only homepage code that needs react-hook-form and zod (~130 kB). They sit at the
// bottom of the page, so they load as their own chunk after the page has rendered (audit finding ux-a11y-perf-12).
const PrayerRequestForm = lazy(() => import('./PrayerRequestForm').then((m) => ({ default: m.PrayerRequestForm })));
const NewsletterForm = lazy(() => import('./NewsletterForm').then((m) => ({ default: m.NewsletterForm })));
import { RichText } from './RichText';

// ── Latest ministry message ─────────────────────────────────────────────────────────────────

export function LatestMessageSection({
  latest,
  isLoading,
  isError,
  onRetry,
}: {
  latest: LatestMessage | null | undefined;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
}) {
  const copy = useContent('home.sections');
  return (
    <Section surface="light" aria-labelledby="latest-heading">
      <SectionHeading
        id="latest-heading"
        title={copy.latest_title}
        action={
          <ButtonLink to="/watch" variant="outline">
            Browse all messages
          </ButtonLink>
        }
      />
      {isLoading ? (
        <div className="grid gap-8 md:grid-cols-[1.35fr_1fr] md:items-center md:gap-14" aria-hidden="true">
          <Skeleton className="aspect-frame w-full" />
          <div className="space-y-4">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-10 w-4/5" />
            <Skeleton className="h-20 w-full" />
          </div>
        </div>
      ) : isError ? (
        <ErrorState title="The latest message did not load" onRetry={onRetry} />
      ) : !latest ? (
        <EmptyState
          title="Messages are on their way"
          action={
            <ButtonLink to="/watch" variant="outline">
              Visit the media library
            </ButtonLink>
          }
        >
          The ministry’s latest message will appear here as soon as it is published.
        </EmptyState>
      ) : (
        <article className="grid gap-8 md:grid-cols-[1.35fr_1fr] md:items-center md:gap-14">
          <Link to={`/watch/${latest.slug}`} className="group relative block" aria-label={`Watch: ${latest.title}`}>
            <VideoStill video={latest} priority />
            <span className="absolute inset-0 flex items-center justify-center">
              <span className="flex h-16 w-16 items-center justify-center rounded-full bg-ink/85 text-ivory transition-colors group-hover:bg-gold group-hover:text-ink">
                <Play className="h-6 w-6 translate-x-0.5 fill-current" aria-hidden="true" />
              </span>
            </span>
            {latest.category_name && (
              <span className="lower-third absolute bottom-4 left-0 max-w-[85%] py-2 text-sm font-semibold">{latest.category_name}</span>
            )}
          </Link>
          <div>
            <p className="text-sm text-mist-600">
              <time dateTime={latest.published_at ?? undefined}>{formatDate(latest.published_at)}</time>
              {!latest.youtube_id && <Badge className="ml-3">Video coming soon</Badge>}
            </p>
            <h3 className="mt-3 text-3xl">
              <Link to={`/watch/${latest.slug}`} className="hover:underline hover:decoration-gold hover:underline-offset-4">
                {latest.title}
              </Link>
            </h3>
            {(latest.summary || latest.description) && (
              <p className="mt-4 line-clamp-4 text-mist-600">{latest.summary || latest.description}</p>
            )}
            <ButtonLink to={`/watch/${latest.slug}`} className="mt-8">
              <Play className="h-4 w-4 fill-current" aria-hidden="true" />
              Watch now
            </ButtonLink>
          </div>
        </article>
      )}
    </Section>
  );
}

// ── The vision ──────────────────────────────────────────────────────────────────────────────

export function VisionSection() {
  const vision = useContent('home.vision');
  return (
    <Section surface="dark" aria-labelledby="vision-heading">
      <div className="grid gap-12 md:grid-cols-2 md:items-center md:gap-16">
        <div>
          <h2 id="vision-heading" className="text-3xl">
            {vision.title}
          </h2>
          <RichText text={vision.body} className="mt-6 text-ivory/85" />
          <ButtonLink to="/about" variant="outline" className="mt-8">
            About the ministry
          </ButtonLink>
        </div>
        <MediaSlot src={vision.image_url} alt="" slotLabel="Vision section photograph" />
      </div>
    </Section>
  );
}

// ── Meet the visionary ──────────────────────────────────────────────────────────────────────

export function VisionarySection() {
  const v = useContent('home.visionary');
  const roles = splitList(v.roles);
  return (
    <Section surface="white" aria-labelledby="visionary-heading">
      <div className="grid gap-10 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:items-center md:gap-16">
        <MediaSlot src={v.portrait_url} alt={`Portrait of ${v.name}`} slotLabel="Founder portrait" ratio="poster" className="max-w-md" />
        <div>
          <h2 id="visionary-heading" className="text-lg font-sans font-semibold tracking-normal text-gold-700">
            {v.title}
          </h2>
          <p className="mt-3 font-display text-4xl tracking-display">{v.name}</p>
          {roles.length > 0 && (
            <ul className="mt-4 flex flex-wrap gap-x-3 gap-y-1 text-mist-600" aria-label="Roles">
              {roles.map((r, i) => (
                <li key={r} className="flex items-center gap-3">
                  {r}
                  {i < roles.length - 1 && <span aria-hidden="true" className="h-1 w-1 rounded-full bg-gold" />}
                </li>
              ))}
            </ul>
          )}
          <RichText text={v.short_bio} className="mt-6" />
          <ButtonLink to="/founder" className="mt-8">
            Read the founder’s story
          </ButtonLink>
        </div>
      </div>
    </Section>
  );
}

// ── Watch and grow ──────────────────────────────────────────────────────────────────────────

export function WatchAndGrowSection() {
  const copy = useContent('home.sections');
  const q = useHomeCategories();
  return (
    <Section surface="dark" aria-labelledby="watch-heading">
      <SectionHeading
        id="watch-heading"
        title={copy.watch_title}
        lede={copy.watch_body}
        action={
          <ButtonLink to="/watch" variant="outline">
            Open the media library
          </ButtonLink>
        }
      />
      {q.isPending ? (
        <div className="grid gap-px md:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      ) : q.isError ? (
        <ErrorState title="The video categories did not load" onRetry={() => q.refetch()} />
      ) : q.data.length === 0 ? (
        <EmptyState title="Categories are being prepared" action={<ButtonLink to="/watch" variant="outline">Browse all messages</ButtonLink>}>
          Curated collections of messages will appear here.
        </EmptyState>
      ) : (
        <ul className="grid border-t border-ivory/15 md:grid-cols-2 md:gap-x-10 lg:grid-cols-3">
          {q.data.map((c) => (
            <li key={c.id} className="border-b border-ivory/15">
              <Link
                to={`/watch?category=${encodeURIComponent(c.slug)}`}
                className="group flex min-h-24 items-center justify-between gap-4 py-6"
              >
                <span>
                  <span className="block font-display text-2xl leading-tight group-hover:text-gold-300">{c.name}</span>
                  {c.description && !isPlaceholder(c.description) && (
                    <span className="mt-1.5 block text-sm text-mist-400">{c.description}</span>
                  )}
                </span>
                <span
                  aria-hidden="true"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-ivory/20 text-ivory/70 transition-colors group-hover:border-gold group-hover:bg-gold group-hover:text-ink"
                >
                  <Play className="h-3.5 w-3.5 translate-x-px fill-current" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

// ── Join the ministry ───────────────────────────────────────────────────────────────────────

const MEMBER_BENEFITS = [
  'Save messages to watch again',
  'Send prayer requests and share testimonies',
  'Receive ministry updates and announcements',
  'See upcoming events and register',
  'Access member resources',
];

export function JoinSection() {
  const copy = useContent('home.membership');
  const { user } = useAuth();
  return (
    <Section surface="light" aria-labelledby="join-heading">
      <div className="grid gap-12 md:grid-cols-2 md:gap-16">
        <div>
          <h2 id="join-heading" className="text-3xl">
            {copy.title}
          </h2>
          <RichText text={copy.body} className="mt-6" />
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            {user ? (
              <ButtonLink to="/member">Go to your dashboard</ButtonLink>
            ) : (
              <ButtonLink to="/join">Create a free account</ButtonLink>
            )}
            <ButtonLink to="/membership" variant="outline">
              About membership
            </ButtonLink>
          </div>
        </div>
        <div>
          <h3 className="font-sans text-base font-semibold tracking-normal">As a member you can</h3>
          <ul className="mt-4 border-t hairline">
            {MEMBER_BENEFITS.map((b) => (
              <li key={b} className="flex items-start gap-4 border-b hairline py-4">
                <span aria-hidden="true" className="mt-3 h-px w-5 shrink-0 bg-gold-700" />
                <span>{b}</span>
              </li>
            ))}
          </ul>
          <p className="mt-5 text-sm text-mist-600">Membership is free. Watching, prayer and membership never depend on giving.</p>
        </div>
      </div>
    </Section>
  );
}

// ── Partner with the vision ─────────────────────────────────────────────────────────────────

export function PartnerSection() {
  const copy = useContent('home.partnership');
  const q = usePartnershipCategories();
  return (
    <Section surface="white" aria-labelledby="partner-heading">
      <div className="grid gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
        <div>
          <h2 id="partner-heading" className="text-3xl">
            {copy.title}
          </h2>
          <RichText text={copy.body} className="mt-6" />
          <p className="mt-6 text-sm text-mist-600">Partnership is voluntary, and you can give once, monthly or annually, or offer your time and skills.</p>
          <ButtonLink to="/partner" className="mt-8">
            Explore partnership
          </ButtonLink>
        </div>
        <div>
          <h3 className="font-sans text-base font-semibold tracking-normal">Ways to partner</h3>
          {q.isPending ? (
            <div className="mt-4 space-y-3" aria-hidden="true">
              {Array.from({ length: 7 }, (_, i) => (
                <Skeleton key={i} className="h-10" />
              ))}
            </div>
          ) : q.isError ? (
            <ErrorState title="The partnership categories did not load" onRetry={() => q.refetch()} className="py-6" />
          ) : q.data.length === 0 ? (
            <p className="mt-4 text-mist-600">Partnership options will be listed here soon. See the partnership page for how to help.</p>
          ) : (
            <ul className="mt-4 border-t hairline">
              {q.data.map((c) => (
                <li key={c.id} className="border-b hairline py-3.5">
                  <span className="font-display text-xl">{c.name}</span>
                  {c.description && !isPlaceholder(c.description) && <p className="mt-1 text-sm text-mist-600">{c.description}</p>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Section>
  );
}

// ── Testimonies (hidden when there are none) ────────────────────────────────────────────────

function excerpt(text: string | null, max: number) {
  if (!text) return '';
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(' ') > max * 0.6 ? cut.lastIndexOf(' ') : max).trimEnd()}…`;
}

type HomeTestimony = NonNullable<ReturnType<typeof useHomeTestimonies>['data']>[number];

export function TestimoniesSection() {
  const copy = useContent('home.sections');
  const q = useHomeTestimonies(3);
  // Optional section: it stays out of the layout until we know there is something to show,
  // so the page below never jumps when there are no testimonies yet.
  if (q.isPending || (q.isSuccess && q.data.length === 0)) return null;

  const [lead, ...rest] = q.data ?? [];

  return (
    <Section surface="dark" aria-labelledby="testimonies-heading">
      <SectionHeading
        id="testimonies-heading"
        title={copy.testimonies_title}
        lede={copy.testimonies_body}
        action={
          <ButtonLink to="/testimonies" variant="outline">
            Read more testimonies
          </ButtonLink>
        }
      />
      {q.isError ? (
        <ErrorState title="Testimonies did not load" onRetry={() => q.refetch()} />
      ) : (
        <>
          <div className="grid gap-12 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-16">
            {lead && <LeadTestimony t={lead} />}
            {rest.length > 0 && (
              <div className="grid content-start gap-10">
                {rest.map((t) => (
                  <figure key={t.id ?? t.published_at} className="border-t border-ivory/15 pt-6">
                    <div className="flex gap-5">
                      {t.image_path && (
                        <TestimonyPhoto path={t.image_path} alt={`Photo shared with ${t.display_name ?? 'this'} testimony`} className="h-20 w-20 shrink-0" />
                      )}
                      <div className="min-w-0">
                        {t.title && <p className="font-semibold">{t.title}</p>}
                        <blockquote className="mt-2 text-ivory/85">
                          <p>{excerpt(t.body, 220)}</p>
                        </blockquote>
                        <figcaption className="mt-3 text-sm text-mist-400">{t.display_name}</figcaption>
                        <TestimonyVideoLink url={t.video_url} />
                      </div>
                    </div>
                  </figure>
                ))}
              </div>
            )}
          </div>
          <p className="mt-12 text-mist-400">
            Has God done something in your life?{' '}
            <Link to="/testimonies/share" className="text-ivory underline decoration-gold underline-offset-4 hover:text-gold-300">
              Share your testimony
            </Link>
            .
          </p>
        </>
      )}
    </Section>
  );
}

/** The leading testimony: its video (click-to-play, privacy-enhanced) or photo, then the quotation. */
function LeadTestimony({ t }: { t: HomeTestimony }) {
  const video = parseTestimonyVideoUrl(t.video_url);
  const name = t.display_name ?? 'a member of the ministry';
  return (
    <figure>
      {video?.kind === 'youtube' ? (
        <VideoPlayer video={{ slug: '', title: t.title ?? `Testimony video from ${name}`, youtube_id: video.id }} className="mb-8" />
      ) : (
        t.image_path && <TestimonyPhoto path={t.image_path} alt={`Photo shared with the testimony from ${name}`} className="mb-8 aspect-[16/10] w-full" />
      )}
      <blockquote className="border-l-2 border-gold pl-6 font-display text-xl leading-snug md:pl-8 md:text-2xl md:leading-snug">
        {t.title && <p className="mb-4 font-sans text-base font-semibold text-gold-300">{t.title}</p>}
        <p>{excerpt(t.body, 300)}</p>
      </blockquote>
      <figcaption className="mt-5 pl-6 text-mist-400 md:pl-8">{t.display_name}</figcaption>
      {video && video.kind !== 'youtube' && (
        <div className="pl-6 md:pl-8">
          <TestimonyVideoLink url={t.video_url} />
        </div>
      )}
    </figure>
  );
}

/** A photo from the private testimony bucket through a short-lived signed URL. Renders nothing if it cannot load. */
function TestimonyPhoto({ path, alt, className }: { path: string; alt: string; className?: string }) {
  const { data: src, isPending, isError } = useTestimonyImageUrl(path);
  const [failed, setFailed] = useState(false);
  if (isPending) return <Skeleton className={className} />;
  if (isError || !src || failed) return null;
  return (
    <div className={cn('overflow-hidden rounded-frame bg-ink-800', className)}>
      <img src={src} alt={alt} loading="lazy" decoding="async" onError={() => setFailed(true)} className="h-full w-full object-cover" />
    </div>
  );
}

/**
 * A link to a testimony's video. Only links on the approved video hosts are shown
 * (the database accepts any https URL), so a testimony can never carry an arbitrary link.
 */
function TestimonyVideoLink({ url }: { url: string | null }) {
  const video = parseTestimonyVideoUrl(url);
  if (!video) return null;
  const href = video.kind === 'youtube' ? youTubeWatchUrl(video.id) : video.url;
  const host = video.kind === 'youtube' ? 'YouTube' : video.host;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className="mt-2 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-gold-300 underline underline-offset-4 hover:text-ivory"
    >
      <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
      Watch the video testimony on {host}
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

// ── Events ──────────────────────────────────────────────────────────────────────────────────

export function EventsSection() {
  const copy = useContent('home.sections');
  const q = useUpcomingEvents(3);
  return (
    <Section surface="light" aria-labelledby="events-heading">
      <SectionHeading
        id="events-heading"
        title={copy.events_title}
        lede={copy.events_body}
        action={
          <ButtonLink to="/events" variant="outline">
            All events
          </ButtonLink>
        }
      />
      {q.isPending ? (
        <div className="space-y-4" aria-hidden="true">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      ) : q.isError ? (
        <ErrorState title="Events did not load" onRetry={() => q.refetch()} />
      ) : q.data.length === 0 ? (
        <EmptyState
          title="No upcoming events just now"
          className="mx-0"
          action={
            <ButtonLink to="/events" variant="outline">
              Visit the events page
            </ButtonLink>
          }
        >
          New services, conferences and outreach events will be announced here.
        </EmptyState>
      ) : (
        <ul className="border-t hairline">
          {q.data.map((e) => {
            const d = eventDateParts(e.starts_at, e.timezone);
            const status = eventStatusLabel(e.status);
            const place = eventPlace(e);
            const contact = e.contact_email || e.contact_phone;
            return (
              <li key={e.id} className="grid gap-4 border-b hairline py-8 sm:grid-cols-[6rem_minmax(0,1fr)] md:grid-cols-[7rem_minmax(0,1fr)_auto] md:items-center md:gap-8">
                <p className="flex items-baseline gap-3 sm:block" aria-hidden="true">
                  <span className="font-display text-5xl leading-none">{d.day}</span>
                  <span className="text-sm font-semibold text-gold-700 sm:mt-2 sm:block">{d.month}</span>
                </p>
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-mist-600">
                    <span>{eventTypeLabel(e.event_type)}</span>
                    {status && <Badge tone={e.status === 'cancelled' ? 'danger' : 'warning'}>{status}</Badge>}
                  </p>
                  <h3 className="mt-1 text-2xl">
                    <Link to={`/events/${e.slug}`} className="hover:underline hover:decoration-gold hover:underline-offset-4">
                      {e.title}
                    </Link>
                  </h3>
                  <p className="mt-2 text-mist-600">
                    <time dateTime={e.starts_at}>
                      {d.full}, {d.time}
                    </time>
                    {place && <> · {place}</>}
                  </p>
                  {e.summary && <p className="mt-2 line-clamp-2 max-w-prose">{e.summary}</p>}
                  {contact && (
                    <p className="mt-2 text-sm text-mist-600">
                      Enquiries:{' '}
                      {e.contact_email && (
                        <a href={`mailto:${e.contact_email}`} className="text-gold-700 underline underline-offset-4">
                          {e.contact_email}
                        </a>
                      )}
                      {e.contact_email && e.contact_phone && ' · '}
                      {e.contact_phone && (
                        <a href={`tel:${e.contact_phone.replace(/[^\d+]/g, '')}`} className="text-gold-700 underline underline-offset-4">
                          {e.contact_phone}
                        </a>
                      )}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap gap-3 sm:col-start-2 md:col-start-auto md:justify-end">
                  <ButtonLink to={`/events/${e.slug}`} variant="outline">
                    {e.registration_enabled && e.status === 'published' ? 'Details and registration' : 'Event details'}
                  </ButtonLink>
                  {e.status !== 'cancelled' && e.registration_url && (
                    <ButtonAnchor href={e.registration_url} external>
                      Register
                    </ButtonAnchor>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

// ── Prayer request ──────────────────────────────────────────────────────────────────────────

export function PrayerSection() {
  const copy = useContent('home.sections');
  return (
    <Section surface="dark" id="prayer-request" aria-labelledby="prayer-heading" className="scroll-mt-[4.5rem]">
      <div className="grid gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
        <div>
          <h2 id="prayer-heading" className="text-3xl">
            {copy.prayer_title}
          </h2>
          <RichText text={copy.prayer_body} className="mt-6 text-ivory/85" />
          <p className="mt-6 text-mist-400">
            Prefer more space to write, or want to read testimonies?{' '}
            <Link to="/prayer" className="text-ivory underline decoration-gold underline-offset-4 hover:text-gold-300">
              Visit prayer and testimonies
            </Link>
            .
          </p>
        </div>
        <Suspense fallback={<div className="min-h-[36rem]" aria-busy="true" />}>
          <PrayerRequestForm />
        </Suspense>
      </div>
    </Section>
  );
}

// ── Newsletter ──────────────────────────────────────────────────────────────────────────────

export function NewsletterSection() {
  const copy = useContent('home.sections');
  return (
    <Section surface="white" id="newsletter" aria-labelledby="newsletter-heading" className="scroll-mt-[4.5rem]">
      <div className="grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
        <div>
          <h2 id="newsletter-heading" className="text-3xl">
            {copy.newsletter_title}
          </h2>
          <RichText text={copy.newsletter_body} className="mt-6" />
        </div>
        <Suspense fallback={<div className="min-h-[12rem]" aria-busy="true" />}>
          <NewsletterForm source="website-home" />
        </Suspense>
      </div>
    </Section>
  );
}
