/** Display helpers for event listings on the public site. */

const TYPE_LABELS: Record<string, string> = {
  conference: 'Conference',
  revival: 'Revival',
  service: 'Service',
  outreach: 'Outreach',
  prayer_meeting: 'Prayer meeting',
  special_event: 'Special event',
};

export function eventTypeLabel(type: string) {
  return TYPE_LABELS[type] ?? 'Event';
}

/** Status badge text, or null when the event is simply published. */
export function eventStatusLabel(status: string): string | null {
  if (status === 'postponed') return 'Postponed';
  if (status === 'cancelled') return 'Cancelled';
  return null;
}

/**
 * Day, month and weekday of an event in the event's own time zone, so a
 * 19:00 service in Johannesburg is not shown on the wrong day abroad.
 */
export function eventDateParts(startsAt: string, timeZone = 'Africa/Johannesburg') {
  const d = new Date(startsAt);
  const tz = safeTimeZone(timeZone);
  const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, ...o }).format(d);
  return {
    day: fmt({ day: 'numeric' }),
    month: fmt({ month: 'short' }),
    weekday: fmt({ weekday: 'long' }),
    time: fmt({ hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }),
    full: fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
  };
}

function safeTimeZone(tz: string) {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: tz });
    return tz;
  } catch {
    return 'Africa/Johannesburg';
  }
}

/** "Online", or the most specific of venue / city / country that is known. */
export function eventPlace(e: { is_online: boolean; venue_name: string | null; city: string | null; country: string | null }) {
  const physical = [e.venue_name, e.city, e.country].filter((p): p is string => !!p && p.trim() !== '');
  if (e.is_online && physical.length === 0) return 'Online';
  if (e.is_online) return `${physical.join(', ')} and online`;
  return physical.join(', ');
}
