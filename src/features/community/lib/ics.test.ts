import { describe, expect, it } from 'vitest';
import { buildIcs, escapeIcsText, foldIcsLine, googleCalendarUrl, icsFileName, toIcsUtc, type CalendarEvent } from './ics';

const base: CalendarEvent = {
  id: '00000000-0000-4000-a000-000000000301',
  slug: 'prayer-night',
  title: 'Prayer night; all welcome, bring friends',
  summary: 'An evening of prayer.\nCome early.',
  starts_at: '2027-01-01T16:00:00Z',
  ends_at: '2027-01-01T18:00:00Z',
  timezone: 'Africa/Johannesburg',
  status: 'published',
  is_online: false,
  online_url: null,
  venue_name: 'Main hall',
  address: '1 Church Street',
  city: 'Cape Town',
  country: 'South Africa',
};

const opts = { origin: 'https://example.test', now: new Date('2026-12-18T10:00:00Z') };

describe('toIcsUtc', () => {
  it('formats UTC basic time', () => {
    expect(toIcsUtc('2027-01-01T16:00:00+02:00')).toBe('20270101T140000Z');
  });
  it('rejects invalid dates', () => {
    expect(() => toIcsUtc('nope')).toThrow();
  });
});

describe('escapeIcsText', () => {
  it('escapes backslash, semicolon, comma and newlines', () => {
    expect(escapeIcsText('a\\b;c,d\ne\r\nf')).toBe('a\\\\b\\;c\\,d\\ne\\nf');
  });
});

describe('foldIcsLine', () => {
  it('leaves short lines alone', () => {
    expect(foldIcsLine('SUMMARY:short')).toBe('SUMMARY:short');
  });
  it('folds at 75 octets with CRLF + space', () => {
    const folded = foldIcsLine('DESCRIPTION:' + 'x'.repeat(200));
    const parts = folded.split('\r\n');
    expect(parts.length).toBeGreaterThan(2);
    expect(new TextEncoder().encode(parts[0]).length).toBe(75);
    for (const p of parts.slice(1)) {
      expect(p.startsWith(' ')).toBe(true);
      expect(new TextEncoder().encode(p).length).toBeLessThanOrEqual(75);
    }
    expect(folded.replace(/\r\n /g, '')).toBe('DESCRIPTION:' + 'x'.repeat(200));
  });
  it('never splits a multi-byte character', () => {
    const line = 'SUMMARY:' + 'é'.repeat(80);
    const folded = foldIcsLine(line);
    expect(folded.replace(/\r\n /g, '')).toBe(line);
    for (const p of folded.split('\r\n')) expect(new TextEncoder().encode(p).length).toBeLessThanOrEqual(75);
  });
});

describe('buildIcs', () => {
  it('builds a valid single-event calendar', () => {
    const ics = buildIcs(base, opts);
    expect(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics).toContain('UID:event-00000000-0000-4000-a000-000000000301@example.test');
    expect(ics).toContain('DTSTAMP:20261218T100000Z');
    expect(ics).toContain('DTSTART:20270101T160000Z');
    expect(ics).toContain('DTEND:20270101T180000Z');
    expect(ics).toContain('SUMMARY:Prayer night\\; all welcome\\, bring friends');
    expect(ics).toContain('LOCATION:Main hall\\, 1 Church Street\\, Cape Town\\, South Africa');
    expect(ics).toContain('URL:https://example.test/events/prayer-night');
    expect(ics).toContain('STATUS:CONFIRMED');
    // every line ends in CRLF; no bare LF
    expect(ics.replace(/\r\n/g, '')).not.toContain('\n');
  });
  it('omits DTEND when there is no end time', () => {
    const ics = buildIcs({ ...base, ends_at: null }, opts);
    expect(ics).not.toContain('DTEND');
  });
  it('marks cancelled and postponed events', () => {
    expect(buildIcs({ ...base, status: 'cancelled' }, opts)).toContain('STATUS:CANCELLED');
    expect(buildIcs({ ...base, status: 'postponed' }, opts)).toContain('STATUS:TENTATIVE');
  });
  it('describes online events', () => {
    const ics = buildIcs({ ...base, is_online: true, online_url: 'https://live.example.test/x', venue_name: null, address: null, city: null, country: null }, opts);
    expect(ics).toContain('LOCATION:Online: https://live.example.test/x');
  });
});

describe('googleCalendarUrl', () => {
  it('builds a template link with UTC dates and the event timezone', () => {
    const url = new URL(googleCalendarUrl(base, opts));
    expect(url.origin).toBe('https://calendar.google.com');
    expect(url.searchParams.get('action')).toBe('TEMPLATE');
    expect(url.searchParams.get('text')).toBe(base.title);
    expect(url.searchParams.get('dates')).toBe('20270101T160000Z/20270101T180000Z');
    expect(url.searchParams.get('ctz')).toBe('Africa/Johannesburg');
    expect(url.searchParams.get('location')).toBe('Main hall, 1 Church Street, Cape Town, South Africa');
    expect(url.searchParams.get('details')).toContain('https://example.test/events/prayer-night');
  });
  it('uses the start as the end when no end is set', () => {
    const url = new URL(googleCalendarUrl({ ...base, ends_at: null }, opts));
    expect(url.searchParams.get('dates')).toBe('20270101T160000Z/20270101T160000Z');
  });
});

describe('icsFileName', () => {
  it('keeps only safe characters', () => {
    expect(icsFileName('prayer-night')).toBe('prayer-night.ics');
    expect(icsFileName('../../x')).toBe('x.ics');
    expect(icsFileName('')).toBe('event.ics');
  });
});
