/**
 * "Add to calendar": an RFC 5545 .ics file and a Google Calendar link for one event.
 * Times are written in UTC so every calendar app places them correctly.
 */
import { calendarLocation, type EventPlace } from './eventLocation';
import type { EventStatus } from './labels';

export interface CalendarEvent extends EventPlace {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  starts_at: string;
  ends_at: string | null;
  timezone: string;
  status: EventStatus;
}

/** 2027-01-01T16:00:00Z → 20270101T160000Z */
export function toIcsUtc(value: string | Date): string {
  const d = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) throw new Error('Invalid date for calendar');
  return d.toISOString().replace(/\.\d{3}Z$/, 'Z').replace(/[-:]/g, '');
}

/** Escape a TEXT value (RFC 5545 §3.3.11). */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

/** Fold a content line to at most 75 octets per line (RFC 5545 §3.1), never splitting a character. */
export function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  const out: string[] = [];
  let current = '';
  let currentBytes = 0;
  let limit = 75;
  for (const ch of line) {
    const bytes = encoder.encode(ch).length;
    if (currentBytes + bytes > limit) {
      out.push(current);
      current = '';
      currentBytes = 0;
      limit = 74; // continuation lines start with a space
    }
    current += ch;
    currentBytes += bytes;
  }
  out.push(current);
  return out.join('\r\n ');
}

function icsStatus(status: EventStatus) {
  if (status === 'cancelled') return 'CANCELLED';
  if (status === 'postponed') return 'TENTATIVE';
  return 'CONFIRMED';
}

export function eventPageUrl(origin: string, slug: string) {
  return `${origin.replace(/\/$/, '')}/events/${encodeURIComponent(slug)}`;
}

function calendarDescription(e: CalendarEvent, pageUrl: string) {
  return [e.summary?.trim(), `Details: ${pageUrl}`].filter(Boolean).join('\n\n');
}

export function buildIcs(e: CalendarEvent, opts: { origin: string; now?: Date }): string {
  const url = eventPageUrl(opts.origin, e.slug);
  const host = (() => {
    try {
      return new URL(opts.origin).hostname || 'jesusreigns.tv';
    } catch {
      return 'jesusreigns.tv';
    }
  })();
  const location = calendarLocation(e);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Jesus Reigns TV//Events//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:event-${e.id}@${host}`,
    `DTSTAMP:${toIcsUtc(opts.now ?? new Date())}`,
    `DTSTART:${toIcsUtc(e.starts_at)}`,
    // No end time given: RFC 5545 treats a DTSTART-only event as ending when it starts.
    ...(e.ends_at ? [`DTEND:${toIcsUtc(e.ends_at)}`] : []),
    `SUMMARY:${escapeIcsText(e.title)}`,
    `DESCRIPTION:${escapeIcsText(calendarDescription(e, url))}`,
    ...(location ? [`LOCATION:${escapeIcsText(location)}`] : []),
    `URL:${url}`,
    `STATUS:${icsStatus(e.status)}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(foldIcsLine).join('\r\n') + '\r\n';
}

export function icsFileName(slug: string) {
  return `${slug.replace(/[^a-z0-9-]/gi, '') || 'event'}.ics`;
}

export function googleCalendarUrl(e: CalendarEvent, opts: { origin: string }): string {
  const start = toIcsUtc(e.starts_at);
  const end = toIcsUtc(e.ends_at ?? e.starts_at);
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: e.title,
    dates: `${start}/${end}`,
    details: calendarDescription(e, eventPageUrl(opts.origin, e.slug)),
    ctz: e.timezone,
  });
  const location = calendarLocation(e);
  if (location) params.set('location', location);
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
