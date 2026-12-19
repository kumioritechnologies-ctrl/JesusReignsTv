import { eventDateParts, eventPlace, eventStatusLabel, eventTypeLabel } from './events';

describe('event helpers', () => {
  it('formats the date in the event time zone', () => {
    // 22:30 UTC on 31 Dec is already 1 Jan in Johannesburg (UTC+2).
    const d = eventDateParts('2026-12-31T22:30:00Z', 'Africa/Johannesburg');
    expect(d.day).toBe('1');
    expect(d.month).toBe('Jan');
    expect(d.full).toBe('Friday, 1 January 2027');
  });

  it('falls back to Johannesburg for an unknown time zone', () => {
    expect(eventDateParts('2026-12-31T22:30:00Z', 'Not/AZone').day).toBe('1');
  });

  it('describes the place', () => {
    const base = { is_online: false, venue_name: null, city: null, country: null };
    expect(eventPlace({ ...base, is_online: true })).toBe('Online');
    expect(eventPlace({ ...base, venue_name: 'Hall', city: 'Durban', country: '' })).toBe('Hall, Durban');
    expect(eventPlace({ ...base, is_online: true, city: 'Durban' })).toBe('Durban and online');
    expect(eventPlace(base)).toBe('');
  });

  it('labels types and statuses', () => {
    expect(eventTypeLabel('prayer_meeting')).toBe('Prayer meeting');
    expect(eventTypeLabel('unknown')).toBe('Event');
    expect(eventStatusLabel('published')).toBeNull();
    expect(eventStatusLabel('cancelled')).toBe('Cancelled');
    expect(eventStatusLabel('postponed')).toBe('Postponed');
  });
});
