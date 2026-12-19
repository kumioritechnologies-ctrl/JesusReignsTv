import { describe, expect, it } from 'vitest';
import { canAddToCalendar, dateBlockParts, differsFromVisitorZone, formatEventSchedule, formatEventShort, hasEventEnded, safeTimeZone } from './eventTime';

const jhb = 'Africa/Johannesburg';
/** ICU versions differ in spaces (narrow/no-break); compare with plain spaces. */
const norm = (v: string) => v.replace(/[\u00a0\u2009\u202f]/g, ' ');

describe('safeTimeZone', () => {
  it('keeps valid zones and replaces invalid ones with UTC', () => {
    expect(safeTimeZone(jhb)).toBe(jhb);
    expect(safeTimeZone('Not/AZone')).toBe('UTC');
    expect(safeTimeZone(null)).toBe('UTC');
  });
});

describe('formatEventSchedule', () => {
  it('formats a same-day event in the event timezone with the zone named', () => {
    const s = formatEventSchedule(
      { starts_at: '2027-01-01T16:00:00Z', ends_at: '2027-01-01T18:00:00Z', timezone: jhb },
      { locale: 'en-GB' },
    );
    expect(norm(s.date)).toMatch(/^Friday,? 1 January 2027$/);
    expect(norm(s.time)).toMatch(/^18:00 – 20:00 (SAST|GMT\+2)$/);
    expect(s.timeZone).toBe(jhb);
  });

  it('formats an event without an end time', () => {
    const s = formatEventSchedule({ starts_at: '2027-01-01T16:00:00Z', ends_at: null, timezone: jhb }, { locale: 'en-GB' });
    expect(norm(s.time)).toMatch(/^18:00 (SAST|GMT\+2)$/);
  });

  it('formats a multi-day event as a date range', () => {
    const s = formatEventSchedule(
      { starts_at: '2027-02-26T07:00:00Z', ends_at: '2027-02-28T15:00:00Z', timezone: jhb },
      { locale: 'en-GB' },
    );
    expect(norm(s.date)).toMatch(/^26 ?– ?28 February 2027$/);
    expect(norm(s.time)).toMatch(/^Starts 09:00, ends 17:00 (SAST|GMT\+2)$/);
  });

  it('can show the same event in another zone (the visitor’s)', () => {
    const s = formatEventSchedule(
      { starts_at: '2027-01-01T16:00:00Z', ends_at: '2027-01-01T18:00:00Z', timezone: jhb },
      { locale: 'en-US', timeZone: 'America/New_York' },
    );
    expect(norm(s.date)).toBe('Friday, January 1, 2027');
    expect(norm(s.time)).toMatch(/^11:00 AM – 01:00 PM EST$/);
  });

  it('a late-evening event can fall on another day in another zone', () => {
    const s = formatEventSchedule({ starts_at: '2027-01-01T21:30:00Z', ends_at: null, timezone: jhb }, { locale: 'en-GB', timeZone: 'Pacific/Auckland' });
    expect(norm(s.date)).toMatch(/^Saturday,? 2 January 2027$/);
  });

  it('does not crash on an invalid stored timezone', () => {
    const s = formatEventSchedule({ starts_at: '2027-01-01T16:00:00Z', ends_at: null, timezone: 'Bad/Zone' }, { locale: 'en-GB' });
    expect(s.timeZone).toBe('UTC');
    expect(norm(s.time)).toMatch(/^16:00 UTC$/);
  });
});

describe('dateBlockParts', () => {
  it('uses the event’s local date', () => {
    // 23:30 UTC on 31 Dec is already 1 Jan in Johannesburg
    const p = dateBlockParts({ starts_at: '2026-12-31T23:30:00Z', timezone: jhb }, 'en-GB');
    expect(p.day).toBe('1');
    expect(p.month).toBe('Jan');
    expect(p.year).toBe('2027');
    expect(p.weekday).toBe('Fri');
  });
});

describe('differsFromVisitorZone', () => {
  const e = { starts_at: '2027-01-01T16:00:00Z', timezone: jhb };
  it('is false for the same zone or a zone with the same offset', () => {
    expect(differsFromVisitorZone(e, jhb)).toBe(false);
    expect(differsFromVisitorZone(e, 'Africa/Harare')).toBe(false);
  });
  it('is true for a different offset', () => {
    expect(differsFromVisitorZone(e, 'Europe/London')).toBe(true);
  });
});

describe('hasEventEnded', () => {
  const now = new Date('2027-01-01T17:00:00Z');
  it('uses the end time when there is one', () => {
    expect(hasEventEnded({ starts_at: '2027-01-01T16:00:00Z', ends_at: '2027-01-01T18:00:00Z' }, now)).toBe(false);
    expect(hasEventEnded({ starts_at: '2027-01-01T14:00:00Z', ends_at: '2027-01-01T16:00:00Z' }, now)).toBe(true);
  });
  it('falls back to the start time', () => {
    expect(hasEventEnded({ starts_at: '2027-01-01T16:00:00Z', ends_at: null }, now)).toBe(true);
  });
});

describe('formatEventShort', () => {
  it('is compact and names the zone', () => {
    expect(norm(formatEventShort({ starts_at: '2027-01-01T16:00:00Z', timezone: jhb }, 'en-GB'))).toMatch(/^Fri,? 1 Jan 2027,? 18:00 (SAST|GMT\+2)$/);
  });
});

describe('canAddToCalendar', () => {
  const now = new Date('2027-01-01T12:00:00Z');
  const upcoming = { starts_at: '2027-01-02T16:00:00Z', ends_at: '2027-01-02T18:00:00Z' };
  it('is offered for upcoming published events', () => {
    expect(canAddToCalendar({ ...upcoming, status: 'published' }, now)).toBe(true);
  });
  it('is not offered when the shown date will not happen', () => {
    expect(canAddToCalendar({ ...upcoming, status: 'postponed' }, now)).toBe(false);
    expect(canAddToCalendar({ ...upcoming, status: 'cancelled' }, now)).toBe(false);
  });
  it('is not offered once the event is over', () => {
    expect(canAddToCalendar({ starts_at: '2026-12-01T16:00:00Z', ends_at: null, status: 'published' }, now)).toBe(false);
  });
});
