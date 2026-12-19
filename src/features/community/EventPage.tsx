import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ChevronLeft, ExternalLink } from 'lucide-react';
import { MediaSlot } from '@/components/media';
import { ButtonAnchor, ButtonLink, Container, ErrorState, FormMessage, Section, Seo, Skeleton } from '@/components/ui';
import { AddToCalendar, siteOrigin } from './components/AddToCalendar';
import { PlainText } from './components/bits';
import { EventStatusBadge } from './components/EventBits';
import { RegistrationForm } from './components/RegistrationForm';
import { physicalLocation } from './lib/eventLocation';
import { canAddToCalendar, differsFromVisitorZone, formatEventSchedule, visitorTimeZone } from './lib/eventTime';
import { eventJsonLd } from './lib/eventJsonLd';
import { EVENT_TYPE_LABELS } from './lib/labels';
import { placesLeftText, registrationMode } from './lib/registration';
import { useEvent, useRegistrationCounts, type PublicEvent } from './queries';

function Detail({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 border-t hairline py-4 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-6">
      <dt className="text-sm font-semibold text-mist-600">{term}</dt>
      <dd className="text-base">{children}</dd>
    </div>
  );
}

function EventLoading() {
  return (
    <div aria-busy="true">
      <div className="surface-dark pb-14 pt-32 md:pb-20 md:pt-44">
        <Container>
          <Skeleton className="h-4 w-32" />
          <Skeleton className="mt-6 h-14 w-3/4 max-w-2xl" />
          <Skeleton className="mt-5 h-5 w-1/2 max-w-lg" />
        </Container>
      </div>
      <Container className="grid gap-12 py-16 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <Skeleton className="aspect-poster w-full" />
        <div className="flex flex-col gap-4">
          <Skeleton className="h-6 w-1/2" />
          <Skeleton className="h-6 w-2/3" />
          <Skeleton className="h-40 w-full" />
        </div>
      </Container>
      <span className="sr-only" role="status">
        Loading event…
      </span>
    </div>
  );
}

function EventNotFound() {
  return (
    <div className="pt-[4.5rem]">
      <Seo title="Event not found" noindex />
      <Container className="py-20">
        <div className="max-w-lg">
          <h1 className="text-3xl">We could not find this event</h1>
          <p className="mt-4 text-mist-600">The link may be mistyped, or the event may have been removed.</p>
          <ButtonLink to="/events" className="mt-8">
            See all events
          </ButtonLink>
        </div>
      </Container>
    </div>
  );
}

function StatusNotice({ event }: { event: PublicEvent }) {
  if (event.status === 'cancelled') {
    return (
      <FormMessage tone="error">
        <strong>This event has been cancelled.</strong> It will not take place as planned.
        {event.contact_email || event.contact_phone ? ' Contact the event team below if you have questions.' : ''}
      </FormMessage>
    );
  }
  if (event.status === 'postponed') {
    return (
      <FormMessage tone="info">
        <strong>This event has been postponed.</strong> The date shown is the original date, and the event will not take place then.
      </FormMessage>
    );
  }
  return null;
}

function Registration({ event }: { event: PublicEvent }) {
  const mode = registrationMode(event);
  const counts = useRegistrationCounts(event.id, mode.kind === 'onsite');

  let body: ReactNode;
  switch (mode.kind) {
    case 'external':
      body = (
        <>
          <p className="text-mist-600">Registration for this event is handled on a separate registration page.</p>
          <ButtonAnchor href={mode.url} external variant="primary" size="lg" className="mt-6">
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            Register on the event registration page
            <span className="sr-only">(opens in a new tab)</span>
          </ButtonAnchor>
        </>
      );
      break;
    case 'onsite':
      body = counts.isLoading ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <>
          <p className="mb-6 text-mist-600">
            Register as a guest, or{' '}
            <Link to={`/login?next=/events/${event.slug}`} className="font-semibold text-ink underline underline-offset-4">
              sign in
            </Link>{' '}
            to keep your registrations in your account.
          </p>
          <RegistrationForm eventId={event.id} eventTitle={event.title} counts={counts.data} />
        </>
      );
      break;
    case 'closed':
      body = (
        <p className="text-mist-600">
          {mode.reason === 'cancelled'
            ? 'Registration is closed because this event has been cancelled.'
            : mode.reason === 'postponed'
              ? 'Registration is paused until a new date is confirmed.'
              : mode.reason === 'ended'
                ? 'This event has already taken place, so registration is closed.'
                : 'Registration is not open yet.'}
        </p>
      );
      break;
    default:
      body = (
        <p className="text-mist-600">
          This event does not take registrations through this website.
          {event.contact_email || event.contact_phone ? ' For details, contact the event team.' : ''}
        </p>
      );
  }

  return (
    <Section surface="white" id="register" aria-labelledby="register-heading" className="scroll-mt-20">
      <div className="max-w-2xl">
        <h2 id="register-heading" className="text-3xl">
          Registration
        </h2>
        <div className="mt-5">{body}</div>
      </div>
    </Section>
  );
}

function EventDetail({ event }: { event: PublicEvent }) {
  const origin = siteOrigin();
  const schedule = formatEventSchedule(event);
  const visitorZone = visitorTimeZone();
  const local = differsFromVisitorZone(event, visitorZone) ? formatEventSchedule(event, { timeZone: visitorZone }) : null;
  const place = physicalLocation(event);
  const mode = registrationMode(event);
  const showCalendar = canAddToCalendar(event);
  const seoDescription = (event.summary || event.description || `${EVENT_TYPE_LABELS[event.event_type]} — ${schedule.date}`).trim();

  return (
    <>
      {/* Placeholder rows hold "[Placeholder]" copy: keep them out of search results (ux-a11y-perf-13). */}
      <Seo title={event.title} description={seoDescription} image={event.poster_url} noindex={event.is_placeholder} jsonLd={eventJsonLd(event, origin)} />

      <header className="surface-dark pb-14 pt-32 md:pb-20 md:pt-40">
        <Container>
          <Link to="/events" className="inline-flex min-h-11 items-center gap-1 text-sm text-mist-400 hover:text-ivory">
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            All events
          </Link>
          <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-mist-400">
            <span>{EVENT_TYPE_LABELS[event.event_type]}</span>
            <EventStatusBadge status={event.status} />
          </div>
          <h1 className="mt-3 max-w-4xl text-4xl [overflow-wrap:anywhere]">{event.title}</h1>
          <p className="mt-5 text-lg text-ivory">
            {schedule.date}
            <span className="text-mist-400"> · {schedule.time}</span>
          </p>
          {event.summary && <p className="mt-4 max-w-2xl text-lg text-mist-400">{event.summary}</p>}
          {(mode.kind === 'onsite' || mode.kind === 'external') && (
            <div className="mt-8 flex flex-wrap items-center gap-4">
              {mode.kind === 'external' ? (
                <ButtonAnchor href={mode.url} external variant="gold" size="lg">
                  Register
                  <span className="sr-only">(opens in a new tab)</span>
                </ButtonAnchor>
              ) : (
                <a href="#register" className="inline-flex min-h-[3.25rem] items-center rounded-control bg-gold px-7 font-semibold text-ink hover:bg-gold-300">
                  Register to attend
                </a>
              )}
            </div>
          )}
        </Container>
      </header>

      <Section surface="light">
        <div className="grid gap-12 lg:grid-cols-[20rem_minmax(0,1fr)] lg:gap-16">
          <div className="max-w-sm">
            <MediaSlot src={event.poster_url} alt={`Poster for ${event.title}`} slotLabel="Event poster" ratio="poster" priority />
          </div>
          <div className="min-w-0 max-w-3xl">
            <StatusNotice event={event} />
            <dl className="mt-2">
              <Detail term="When">
                <span className="block">{schedule.date}</span>
                <span className="block text-mist-600">{schedule.time}</span>
                {local && (
                  <span className="mt-2 block text-sm text-mist-600">
                    In your time zone: {local.date}, {local.time}
                  </span>
                )}
              </Detail>
              <Detail term="Where">
                {place && <span className="block">{place}</span>}
                {event.is_online && (
                  <span className="block">
                    {event.online_url ? (
                      <a
                        href={event.online_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-11 items-center font-semibold text-gold-700 underline underline-offset-4"
                      >
                        Join online
                        <span className="sr-only"> (opens in a new tab)</span>
                      </a>
                    ) : (
                      'Online'
                    )}
                  </span>
                )}
                {!place && !event.is_online && <span className="text-mist-600">Venue to be confirmed</span>}
              </Detail>
              {mode.kind === 'onsite' && <AvailabilityDetail eventId={event.id} />}
              {(event.contact_name || event.contact_email || event.contact_phone) && (
                <Detail term="Contact">
                  {event.contact_name && <span className="block">{event.contact_name}</span>}
                  {event.contact_email && (
                    <a href={`mailto:${event.contact_email}`} className="flex min-h-11 w-fit items-center font-semibold text-gold-700 underline underline-offset-4 [overflow-wrap:anywhere]">
                      {event.contact_email}
                    </a>
                  )}
                  {event.contact_phone && (
                    <a
                      href={`tel:${event.contact_phone.replace(/[^\d+]/g, '')}`}
                      className="flex min-h-11 w-fit items-center font-semibold text-gold-700 underline underline-offset-4"
                    >
                      {event.contact_phone}
                    </a>
                  )}
                </Detail>
              )}
            </dl>

            {showCalendar && (
              <div className="mt-8">
                <h2 className="sr-only">Add to calendar</h2>
                <AddToCalendar event={event} />
              </div>
            )}

            {event.description && (
              <div className="mt-14">
                <h2 className="text-2xl">About this event</h2>
                <PlainText text={event.description} className="prose-jr mt-5" />
              </div>
            )}
          </div>
        </div>
      </Section>

      <Registration event={event} />
    </>
  );
}

function AvailabilityDetail({ eventId }: { eventId: string }) {
  const { data } = useRegistrationCounts(eventId);
  const text = placesLeftText(data);
  if (!text) return null;
  return <Detail term="Places">{text}</Detail>;
}

export default function EventPage() {
  const { slug } = useParams();
  const { data, isLoading, isError, refetch } = useEvent(slug);

  if (isLoading) return <EventLoading />;
  if (isError) {
    return (
      <div className="pt-[4.5rem]">
        <Seo title="Event" noindex />
        <Container>
          <ErrorState title="This event did not load" onRetry={() => void refetch()} className="mx-0" />
        </Container>
      </div>
    );
  }
  if (!data) return <EventNotFound />;
  return <EventDetail event={data} />;
}
