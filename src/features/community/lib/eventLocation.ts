export interface EventPlace {
  is_online: boolean;
  online_url: string | null;
  venue_name: string | null;
  address: string | null;
  city: string | null;
  country: string | null;
}

function clean(parts: Array<string | null | undefined>) {
  return parts.map((p) => (p ?? '').trim()).filter(Boolean);
}

/** Physical place as one line ("Venue, 1 Street, City, Country"); empty if none was given. */
export function physicalLocation(e: EventPlace): string {
  return clean([e.venue_name, e.address, e.city, e.country]).join(', ');
}

/** Short place for lists: "Venue, City" / "Online" / "Online and Venue, City". */
export function shortLocation(e: EventPlace): string {
  const place = clean([e.venue_name, e.city]).join(', ');
  if (e.is_online && place) return `Online and ${place}`;
  if (e.is_online) return 'Online';
  return place;
}

/** Location text for calendar files and links. */
export function calendarLocation(e: EventPlace): string {
  const place = physicalLocation(e);
  if (e.is_online) {
    const online = e.online_url ? `Online: ${e.online_url}` : 'Online';
    return place ? `${place} (also ${online})` : online;
  }
  return place;
}
