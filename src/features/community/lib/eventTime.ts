/**
 * Event dates and times. Events happen in a place (event.timezone); visitors may be
 * anywhere. We always show the event's own local time with its zone named, and add
 * the visitor's local time when it differs, formatted in the visitor's locale.
 */

export interface EventTiming {
  starts_at: string;
  ends_at: string | null;
  timezone: string;
}

export interface FormatOptions {
  /** BCP 47 locale for formatting; defaults to the visitor's browser locale. */
  locale?: string;
  /** Override the zone used (defaults to the event's own timezone). */
  timeZone?: string;
}

const FALLBACK_ZONE = 'UTC';

/** A timezone Intl can use. Bad data in the row must never crash the page. */
export function safeTimeZone(tz: string | null | undefined): string {
  if (!tz) return FALLBACK_ZONE;
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return tz;
  } catch {
    return FALLBACK_ZONE;
  }
}

export function visitorLocale(): string {
  if (typeof navigator !== 'undefined' && navigator.language) return navigator.language;
  return 'en-GB';
}

export function visitorTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || FALLBACK_ZONE;
  } catch {
    return FALLBACK_ZONE;
  }
}

/** When the event is over: its end, or its start if no end was given. */
export function eventEndDate(e: Pick<EventTiming, 'starts_at' | 'ends_at'>): Date {
  return new Date(e.ends_at ?? e.starts_at);
}

export function hasEventEnded(e: Pick<EventTiming, 'starts_at' | 'ends_at'>, now: Date = new Date()): boolean {
  return eventEndDate(e).getTime() < now.getTime();
}

/**
 * Whether to offer "add to calendar". Only for events that will take place on the date shown:
 * not cancelled, not postponed (the shown date is the old one and a new date is not yet known),
 * and not already over.
 */
export function canAddToCalendar(
  e: Pick<EventTiming, 'starts_at' | 'ends_at'> & { status: string },
  now: Date = new Date(),
): boolean {
  return e.status !== 'cancelled' && e.status !== 'postponed' && !hasEventEnded(e, now);
}

function fmt(locale: string, timeZone: string, opts: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat(locale, { timeZone, ...opts });
}

function dayKey(date: Date, timeZone: string) {
  return fmt('en-CA', timeZone, { year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

/** The pieces of the calendar-page date block, in the event's own timezone. */
export function dateBlockParts(e: Pick<EventTiming, 'starts_at' | 'timezone'>, locale = visitorLocale()) {
  const tz = safeTimeZone(e.timezone);
  const d = new Date(e.starts_at);
  return {
    day: fmt(locale, tz, { day: 'numeric' }).format(d),
    month: fmt(locale, tz, { month: 'short' }).format(d),
    weekday: fmt(locale, tz, { weekday: 'short' }).format(d),
    year: fmt(locale, tz, { year: 'numeric' }).format(d),
    /** Machine-readable value for <time dateTime>. */
    iso: d.toISOString(),
  };
}

export interface ScheduleText {
  /** e.g. "Friday 1 January 2027" or "26–28 February 2027". */
  date: string;
  /** e.g. "18:00 – 20:00 SAST" or "Starts 09:00, ends 17:00 SAST". */
  time: string;
  timeZone: string;
}

/** Date and time lines for an event, in one zone (the event's, unless overridden). */
export function formatEventSchedule(e: EventTiming, options: FormatOptions = {}): ScheduleText {
  const locale = options.locale ?? visitorLocale();
  const timeZone = safeTimeZone(options.timeZone ?? e.timezone);
  const start = new Date(e.starts_at);
  const end = e.ends_at ? new Date(e.ends_at) : null;

  const longDate = fmt(locale, timeZone, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const shortDate = fmt(locale, timeZone, { day: 'numeric', month: 'long', year: 'numeric' });
  const time = fmt(locale, timeZone, { hour: '2-digit', minute: '2-digit' });
  const timeWithZone = fmt(locale, timeZone, { hour: '2-digit', minute: '2-digit', timeZoneName: 'short' });

  if (!end || end.getTime() === start.getTime()) {
    return { date: longDate.format(start), time: timeWithZone.format(start), timeZone };
  }
  if (dayKey(start, timeZone) === dayKey(end, timeZone)) {
    return { date: longDate.format(start), time: `${time.format(start)} – ${timeWithZone.format(end)}`, timeZone };
  }
  return {
    date: shortDate.formatRange(start, end),
    time: `Starts ${time.format(start)}, ends ${timeWithZone.format(end)}`,
    timeZone,
  };
}

/** True when the visitor's clock shows a different time than the event's location at the start. */
export function differsFromVisitorZone(e: Pick<EventTiming, 'starts_at' | 'timezone'>, visitorZone = visitorTimeZone()): boolean {
  const d = new Date(e.starts_at);
  const wall = (tz: string) =>
    fmt('en-GB', safeTimeZone(tz), { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(d);
  return wall(e.timezone) !== wall(visitorZone);
}

/** Compact one-line date for lists, e.g. "Fri 1 Jan 2027, 18:00 SAST". */
export function formatEventShort(e: Pick<EventTiming, 'starts_at' | 'timezone'>, locale = visitorLocale()): string {
  const tz = safeTimeZone(e.timezone);
  return fmt(locale, tz, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(new Date(e.starts_at));
}
