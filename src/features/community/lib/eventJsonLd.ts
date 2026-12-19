import { SITE_NAME } from '@/lib/utils';
import { eventPageUrl } from './ics';
import type { EventStatus } from './labels';

export interface JsonLdEvent {
  slug: string;
  title: string;
  summary: string | null;
  description: string | null;
  starts_at: string;
  ends_at: string | null;
  status: EventStatus;
  is_online: boolean;
  online_url: string | null;
  venue_name: string | null;
  address: string | null;
  city: string | null;
  country: string | null;
  poster_url: string | null;
  registration_url: string | null;
}

const STATUS: Partial<Record<EventStatus, string>> = {
  cancelled: 'https://schema.org/EventCancelled',
  postponed: 'https://schema.org/EventPostponed',
};

/** schema.org Event structured data for an event page. Only facts stored on the event are used. */
export function eventJsonLd(e: JsonLdEvent, origin: string): Record<string, unknown> {
  const url = eventPageUrl(origin, e.slug);
  const physical =
    e.venue_name || e.address || e.city || e.country
      ? {
          '@type': 'Place',
          ...(e.venue_name ? { name: e.venue_name } : {}),
          address: {
            '@type': 'PostalAddress',
            ...(e.address ? { streetAddress: e.address } : {}),
            ...(e.city ? { addressLocality: e.city } : {}),
            ...(e.country ? { addressCountry: e.country } : {}),
          },
        }
      : null;
  const virtual = e.is_online ? { '@type': 'VirtualLocation', url: e.online_url ?? url } : null;
  const locations = [physical, virtual].filter(Boolean);
  const mode =
    e.is_online && physical
      ? 'https://schema.org/MixedEventAttendanceMode'
      : e.is_online
        ? 'https://schema.org/OnlineEventAttendanceMode'
        : 'https://schema.org/OfflineEventAttendanceMode';

  const description = (e.summary || e.description || '').trim();
  return {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: e.title,
    url,
    startDate: e.starts_at,
    ...(e.ends_at ? { endDate: e.ends_at } : {}),
    eventStatus: STATUS[e.status] ?? 'https://schema.org/EventScheduled',
    eventAttendanceMode: mode,
    ...(locations.length === 1 ? { location: locations[0] } : locations.length > 1 ? { location: locations } : {}),
    ...(description ? { description: description.slice(0, 500) } : {}),
    ...(e.poster_url ? { image: [e.poster_url] } : {}),
    organizer: { '@type': 'Organization', name: SITE_NAME, url: origin },
    ...(e.registration_url ? { offers: { '@type': 'Offer', url: e.registration_url } } : {}),
  };
}
