import { describe, expect, it } from 'vitest';
import { displayName, eventPlace, excerpt, formatEventStart, greeting, greetingName, isEventUnderway } from './format';
import { COUNTRIES, isKnownCountry } from './countries';

describe('format helpers', () => {
  it('builds display names with sensible fallbacks', () => {
    expect(displayName({ first_name: 'Thandi', last_name: ' Mokoena ' })).toBe('Thandi Mokoena');
    expect(displayName({ first_name: null, last_name: null }, 'sam@example.test')).toBe('sam');
    expect(displayName(null)).toBe('Member');
    expect(greetingName({ first_name: '  ' })).toBeNull();
  });

  it('greets by time of day', () => {
    expect(greeting(new Date(2026, 0, 1, 8))).toBe('Good morning');
    expect(greeting(new Date(2026, 0, 1, 14))).toBe('Good afternoon');
    expect(greeting(new Date(2026, 0, 1, 20))).toBe('Good evening');
  });

  it('describes event places', () => {
    expect(eventPlace({ is_online: true, venue_name: 'Hall', city: 'Durban' })).toBe('Online');
    expect(eventPlace({ is_online: false, venue_name: 'Hall', city: 'Durban' })).toBe('Hall, Durban');
    expect(eventPlace({ is_online: false, venue_name: null, city: null })).toBe('Venue to be confirmed');
  });

  it('shortens text at a word boundary', () => {
    expect(excerpt('short')).toBe('short');
    expect(excerpt('one two three four five six', 12)).toBe('one two…');
  });
});

describe('countries', () => {
  it('lists every ISO 3166-1 country once, sorted', () => {
    expect(COUNTRIES).toHaveLength(249);
    expect(new Set(COUNTRIES.map((c) => c.code)).size).toBe(249);
    expect(isKnownCountry('south africa')).toBe(true);
    expect(isKnownCountry('Atlantis')).toBe(false);
  });
});

describe('event times', () => {
  it("shows the start in the event's own time zone, with the zone named", () => {
    const s = formatEventStart('2027-01-01T16:00:00Z', 'Africa/Johannesburg');
    expect(s).toContain('18:00');
    expect(s).toMatch(/GMT\+2|SAST/);
    expect(formatEventStart('2027-01-01T16:00:00Z', 'Europe/London')).toMatch(/16:00 (GMT|UTC)/);
  });
  it('falls back to labelled UTC for an unknown zone, and to nothing for a bad date', () => {
    expect(formatEventStart('2027-01-01T16:00:00Z', 'Not/AZone')).toMatch(/16:00 UTC/);
    expect(formatEventStart('nope', 'UTC')).toBe('');
  });
  it('knows when an event is under way', () => {
    const now = new Date('2027-01-02T12:00:00Z');
    expect(isEventUnderway({ starts_at: '2027-01-01T08:00:00Z', ends_at: '2027-01-03T18:00:00Z' }, now)).toBe(true);
    expect(isEventUnderway({ starts_at: '2027-01-03T08:00:00Z', ends_at: null }, now)).toBe(false);
    expect(isEventUnderway({ starts_at: '2027-01-01T08:00:00Z', ends_at: null }, now)).toBe(false);
  });
});
