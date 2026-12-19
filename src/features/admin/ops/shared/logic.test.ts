import { describe, expect, it } from 'vitest';
import {
  dayRangeToIso,
  escapeLike,
  humanize,
  ilikeAny,
  isValidSlug,
  moveItem,
  pageRange,
  partnersSectionsFor,
  givingSettingsSectionsFor,
  canEditEft,
  placesOverCapacity,
  publicDisplayName,
  sumByCurrency,
  uniqueSlug,
  utcToZoned,
  zonedToUtcIso,
} from './logic';

describe('pageRange', () => {
  it('maps 1-based pages to inclusive row ranges', () => {
    expect(pageRange(1, 20)).toEqual([0, 19]);
    expect(pageRange(3, 20)).toEqual([40, 59]);
  });
  it('treats nonsense pages as the first page', () => {
    expect(pageRange(0, 10)).toEqual([0, 9]);
    expect(pageRange(Number.NaN, 10)).toEqual([0, 9]);
  });
});

describe('search filters', () => {
  it('escapes LIKE wildcards', () => expect(escapeLike('100%_off\\')).toBe('100\\%\\_off\\\\'));
  it('builds a quoted or-filter across columns', () => {
    expect(ilikeAny(['title', 'speaker'], ' grace ')).toBe('title.ilike."%grace%",speaker.ilike."%grace%"');
  });
  it('keeps commas, brackets and quotes inside the value', () => {
    expect(ilikeAny(['title'], 'a,b) "c"')).toBe('title.ilike."%a,b) \\"c\\"%"');
  });
  it('returns null for an empty search', () => expect(ilikeAny(['title'], '   ')).toBeNull());
});

describe('slugs', () => {
  it('validates the database slug format', () => {
    expect(isValidSlug('sunday-service-2027')).toBe(true);
    for (const bad of ['', 'Has-Caps', 'double--dash', '-lead', 'trail-', 'a'.repeat(121)]) expect(isValidSlug(bad)).toBe(false);
  });
  it('appends the first free number', () => {
    expect(uniqueSlug('grace', [])).toBe('grace');
    expect(uniqueSlug('grace', ['grace'])).toBe('grace-2');
    expect(uniqueSlug('grace', ['grace', 'grace-2', 'grace-3'])).toBe('grace-4');
  });
  it('falls back to a usable slug for empty input', () => expect(uniqueSlug('', [])).toBe('item'));
});

describe('time zones', () => {
  it('converts Johannesburg wall time to UTC', () => {
    expect(zonedToUtcIso('2027-03-14', '18:30', 'Africa/Johannesburg')).toBe('2027-03-14T16:30:00.000Z');
  });
  it('handles daylight saving time in London', () => {
    expect(zonedToUtcIso('2027-01-10', '10:00', 'Europe/London')).toBe('2027-01-10T10:00:00.000Z');
    expect(zonedToUtcIso('2027-07-10', '10:00', 'Europe/London')).toBe('2027-07-10T09:00:00.000Z');
  });
  it('handles zones behind UTC across midnight', () => {
    expect(zonedToUtcIso('2027-07-10', '22:00', 'America/New_York')).toBe('2027-07-11T02:00:00.000Z');
  });
  it('rejects malformed input', () => {
    expect(zonedToUtcIso('2027-02-31', '10:00', 'UTC')).toBeNull();
    expect(zonedToUtcIso('2027-01-10', '25:00', 'UTC')).toBeNull();
    expect(zonedToUtcIso('2027-01-10', '10:00', 'Mars/Olympus')).toBeNull();
  });
  it('round-trips through utcToZoned', () => {
    const iso = zonedToUtcIso('2027-11-05', '07:15', 'Australia/Sydney')!;
    expect(utcToZoned(iso, 'Australia/Sydney')).toEqual({ date: '2027-11-05', time: '07:15' });
    expect(utcToZoned('2027-03-14T16:30:00.000Z', 'Africa/Johannesburg')).toEqual({ date: '2027-03-14', time: '18:30' });
  });
  it('turns an inclusive day range into half-open bounds', () => {
    expect(dayRangeToIso('2027-01-01', '2027-01-31', 'Africa/Johannesburg')).toEqual({
      gte: '2026-12-31T22:00:00.000Z',
      lt: '2027-01-31T22:00:00.000Z',
    });
    expect(dayRangeToIso('', '', 'UTC')).toEqual({});
  });
});

describe('sumByCurrency', () => {
  it('never mixes currencies and subtracts refunds', () => {
    const totals = sumByCurrency([
      { amount_cents: 10000, currency: 'USD' },
      { amount_cents: 25000, currency: 'ZAR', refunded_amount_cents: 5000 },
      { amount_cents: 50050, currency: 'ZAR' },
    ]);
    expect(totals).toEqual([
      { currency: 'ZAR', gross_cents: 75050, refunded_cents: 5000, net_cents: 70050, count: 2 },
      { currency: 'USD', gross_cents: 10000, refunded_cents: 0, net_cents: 10000, count: 1 },
    ]);
  });
});

describe('labels and lists', () => {
  it('humanizes enum values', () => expect(humanize('prayer_meeting')).toBe('Prayer meeting'));
  it('mirrors the public testimony name rule', () => {
    expect(publicDisplayName('Thandi Mokoena', 'full_name')).toBe('Thandi Mokoena');
    expect(publicDisplayName('Thandi Mokoena', 'first_name_only')).toBe('Thandi');
    expect(publicDisplayName('Thandi Mokoena', 'anonymous')).toBe('Anonymous');
  });
  it('moves items within bounds only', () => {
    expect(moveItem(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c']);
    expect(moveItem(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'b', 'c']);
  });
});

describe('placesOverCapacity', () => {
  const counts = { registered_attendees: 48, capacity: 50 };
  it('is 0 when the event has no capacity limit', () => {
    expect(placesOverCapacity({ registered_attendees: 500, capacity: null }, { status: 'waitlisted', attendees_count: 3 }, 'registered')).toBe(0);
  });
  it('is 0 when the person fits', () => {
    expect(placesOverCapacity(counts, { status: 'waitlisted', attendees_count: 2 }, 'registered')).toBe(0);
  });
  it('counts how far a place given from the waiting list overbooks', () => {
    expect(placesOverCapacity(counts, { status: 'waitlisted', attendees_count: 4 }, 'registered')).toBe(2);
  });
  it('treats restoring a cancelled registration and marking a waitlisted person attended the same way', () => {
    expect(placesOverCapacity(counts, { status: 'cancelled', attendees_count: 3 }, 'registered')).toBe(1);
    expect(placesOverCapacity(counts, { status: 'waitlisted', attendees_count: 3 }, 'attended')).toBe(1);
  });
  it('is 0 when the person already holds a place or is giving one up', () => {
    expect(placesOverCapacity({ registered_attendees: 60, capacity: 50 }, { status: 'registered', attendees_count: 2 }, 'attended')).toBe(0);
    expect(placesOverCapacity({ registered_attendees: 60, capacity: 50 }, { status: 'registered', attendees_count: 2 }, 'cancelled')).toBe(0);
  });
});

describe('role-aware sections (mirror the database helpers)', () => {
  it('gives finance staff every partners section and ministry admins only the offers inbox', () => {
    expect(partnersSectionsFor(['finance_manager'])).toEqual(['partners', 'offers']);
    expect(partnersSectionsFor(['super_admin'])).toEqual(['partners', 'offers']);
    expect(partnersSectionsFor(['ministry_admin'])).toEqual(['offers']);
    expect(partnersSectionsFor(['media_manager', 'prayer_team'])).toEqual([]);
  });
  it('lets ministry admins edit categories and bank details, and keeps projects and amounts with finance', () => {
    expect(givingSettingsSectionsFor(['ministry_admin'])).toEqual(['categories', 'eft']);
    expect(givingSettingsSectionsFor(['finance_manager'])).toEqual(['categories', 'projects', 'amounts', 'eft']);
    expect(givingSettingsSectionsFor(['events_manager'])).toEqual([]);
    expect(canEditEft(['ministry_admin'])).toBe(true);
    expect(canEditEft(['super_admin'])).toBe(true);
    expect(canEditEft(['finance_manager'])).toBe(false);
  });
});
