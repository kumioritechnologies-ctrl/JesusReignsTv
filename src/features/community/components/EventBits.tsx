import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui';
import { cn } from '@/lib/utils';
import { shortLocation } from '../lib/eventLocation';
import { dateBlockParts, formatEventSchedule } from '../lib/eventTime';
import { EVENT_TYPE_LABELS, eventStatusBadge, type EventStatus } from '../lib/labels';
import type { PublicEvent } from '../queries';

/** Calendar-page date: month, day, weekday — in the event's own timezone. */
export function EventDateBlock({ startsAt, timezone, className }: { startsAt: string; timezone: string; className?: string }) {
  const p = dateBlockParts({ starts_at: startsAt, timezone });
  return (
    <time
      dateTime={p.iso}
      className={cn(
        'flex w-[4.5rem] shrink-0 flex-col items-center self-start rounded-frame border border-ink/15 bg-white py-2.5 text-center text-ink',
        '[.surface-dark_&]:border-ivory/20 [.surface-dark_&]:bg-ink-800 [.surface-dark_&]:text-ivory',
        className,
      )}
    >
      <span className="text-xs font-semibold text-gold-700 [.surface-dark_&]:text-gold">{p.month}</span>
      <span className="font-display text-3xl leading-none">{p.day}</span>
      <span className="mt-1 text-xs text-mist-600 [.surface-dark_&]:text-mist-400">
        {p.weekday} {p.year}
      </span>
    </time>
  );
}

export function EventStatusBadge({ status }: { status: EventStatus }) {
  const badge = eventStatusBadge(status);
  if (!badge) return null;
  return <Badge tone={badge.tone}>{badge.label}</Badge>;
}

/** One event in a list: date block, type, title (the link), time, place and status. */
export function EventListItem({ event, headingLevel = 'h3' }: { event: PublicEvent; headingLevel?: 'h2' | 'h3' }) {
  const schedule = formatEventSchedule(event);
  const place = shortLocation(event);
  const H = headingLevel;
  const muted = event.status === 'cancelled';
  return (
    <article className="group relative flex gap-5 py-7 sm:gap-8">
      <EventDateBlock startsAt={event.starts_at} timezone={event.timezone} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-mist-600">
          <span>{EVENT_TYPE_LABELS[event.event_type]}</span>
          <EventStatusBadge status={event.status} />
        </div>
        <H className={cn('mt-1.5 text-2xl', muted && 'text-mist-600')}>
          <Link
            to={`/events/${event.slug}`}
            className="after:absolute after:inset-0 after:content-[''] group-hover:underline group-hover:decoration-gold group-hover:underline-offset-4"
          >
            {event.title}
          </Link>
        </H>
        <p className="mt-2 text-sm text-ink">
          {schedule.date} · {schedule.time}
        </p>
        {place && <p className="mt-0.5 text-sm text-mist-600">{place}</p>}
        {event.summary && <p className="mt-3 line-clamp-2 max-w-prose text-base text-mist-600">{event.summary}</p>}
      </div>
    </article>
  );
}
