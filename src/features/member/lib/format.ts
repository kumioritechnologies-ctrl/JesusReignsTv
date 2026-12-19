import type { Database } from '@/integrations/supabase/types';

type Enums = Database['public']['Enums'];
type Tone = 'neutral' | 'gold' | 'success' | 'warning' | 'danger';

/** "Thandi Mokoena", else the first name, else the part of the email before @, else "Member". */
export function displayName(
  profile: { first_name: string | null; last_name: string | null } | null | undefined,
  email?: string | null,
) {
  const full = [profile?.first_name, profile?.last_name].map((p) => p?.trim()).filter(Boolean).join(' ');
  if (full) return full;
  const local = email?.split('@')[0]?.trim();
  return local || 'Member';
}

/** The name to greet someone with: their first name when we have it. */
export function greetingName(profile: { first_name: string | null } | null | undefined) {
  return profile?.first_name?.trim() || null;
}

/** Time-of-day greeting in the visitor's own time zone. */
export function greeting(date = new Date()) {
  const h = date.getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

export const PRAYER_STATUS: Record<Enums['prayer_status'], { label: string; tone: Tone }> = {
  pending: { label: 'Received', tone: 'neutral' },
  praying: { label: 'Being prayed for', tone: 'gold' },
  followed_up: { label: 'Followed up', tone: 'success' },
  closed: { label: 'Closed', tone: 'neutral' },
};

export const PRAYER_CATEGORY: Record<Enums['prayer_category'], string> = {
  salvation: 'Salvation',
  healing: 'Healing',
  family: 'Family',
  finances: 'Finances',
  employment: 'Employment',
  guidance: 'Guidance',
  deliverance: 'Deliverance',
  thanksgiving: 'Thanksgiving',
  other: 'Other',
};

export const TESTIMONY_STATUS: Record<Enums['testimony_status'], { label: string; tone: Tone }> = {
  pending: { label: 'Awaiting review', tone: 'warning' },
  approved: { label: 'Published', tone: 'success' },
  rejected: { label: 'Not published', tone: 'neutral' },
  archived: { label: 'Archived', tone: 'neutral' },
};

export const REGISTRATION_STATUS: Record<Enums['registration_status'], { label: string; tone: Tone }> = {
  registered: { label: 'Registered', tone: 'success' },
  waitlisted: { label: 'Waiting list', tone: 'warning' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
  attended: { label: 'Attended', tone: 'neutral' },
};

export const EVENT_STATUS: Partial<Record<Enums['event_status'], { label: string; tone: Tone }>> = {
  postponed: { label: 'Postponed', tone: 'warning' },
  cancelled: { label: 'Cancelled', tone: 'danger' },
  completed: { label: 'Completed', tone: 'neutral' },
};

export const PARTNER_STATUS: Record<Enums['partner_status'], { label: string; tone: Tone }> = {
  active: { label: 'Active partner', tone: 'gold' },
  paused: { label: 'Partnership paused', tone: 'neutral' },
  inactive: { label: 'Partnership inactive', tone: 'neutral' },
};

export const SUBSCRIPTION_STATUS: Record<Enums['subscription_status'], { label: string; tone: Tone }> = {
  pending: { label: 'Awaiting first payment', tone: 'neutral' },
  active: { label: 'Active', tone: 'success' },
  paused: { label: 'Paused', tone: 'neutral' },
  past_due: { label: 'Payment failed', tone: 'danger' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
};

export const DONATION_STATUS: Record<Enums['donation_status'], { label: string; tone: Tone }> = {
  pending: { label: 'Pending', tone: 'neutral' },
  paid: { label: 'Received', tone: 'success' },
  failed: { label: 'Failed', tone: 'danger' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
  refunded: { label: 'Refunded', tone: 'neutral' },
};

export const FREQUENCY: Record<Enums['donation_frequency'], string> = {
  once: 'One-time',
  monthly: 'Monthly',
  annual: 'Annual',
};

export const RESOURCE_TYPE: Record<Enums['resource_type'], string> = {
  document: 'Document',
  video: 'Video',
  audio: 'Audio',
  link: 'Link',
};

export const AUDIENCE: Record<Enums['content_audience'], string> = {
  public: 'Everyone',
  members: 'Members',
  partners: 'Partners',
};

/** "Online" or "Venue, City" for an event line. */
export function eventPlace(e: { is_online: boolean; venue_name: string | null; city: string | null }) {
  if (e.is_online) return 'Online';
  return [e.venue_name, e.city].filter(Boolean).join(', ') || 'Venue to be confirmed';
}

/** First `max` characters of plain text, cut at a word boundary. */
export function excerpt(text: string | null | undefined, max = 180) {
  const t = (text ?? '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const at = cut.lastIndexOf(' ');
  return `${(at > max * 0.5 ? cut.slice(0, at) : cut).replace(/[\s.,;:!?-]+$/, '')}…`;
}

/**
 * An event's start in the event's own time zone, labelled with that zone, e.g.
 * "Fri 1 Jan, 18:00 GMT+2". Members are international, so a bare clock time would be
 * ambiguous. Falls back to UTC (labelled) if the stored zone is not one the browser knows.
 */
export function formatEventStart(startsAt: string, timeZone: string | null | undefined) {
  const d = new Date(startsAt);
  if (Number.isNaN(d.getTime())) return '';
  const opts: Intl.DateTimeFormatOptions = {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  };
  try {
    return new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: timeZone || 'UTC' }).format(d);
  } catch {
    return new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: 'UTC' }).format(d);
  }
}

/** Has the event started but not yet finished (same rule as the database: no end = finished at start)? */
export function isEventUnderway(e: { starts_at: string; ends_at: string | null }, now = new Date()) {
  const start = new Date(e.starts_at).getTime();
  const end = e.ends_at ? new Date(e.ends_at).getTime() : start;
  return start <= now.getTime() && now.getTime() <= end;
}
