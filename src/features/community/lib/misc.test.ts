import { describe, expect, it } from 'vitest';
import { registrationErrorMessage, submissionErrorMessage } from './errors';
import { eventJsonLd, type JsonLdEvent } from './eventJsonLd';
import { calendarLocation, physicalLocation, shortLocation } from './eventLocation';
import { eventStatusBadge } from './labels';
import { maxAttendees, placesLeft, placesLeftText, predictRegistrationStatus, registrationMode, type RegistrableEvent } from './registration';

const now = new Date('2027-01-01T12:00:00Z');
const future: RegistrableEvent = {
  status: 'published',
  starts_at: '2027-01-02T16:00:00Z',
  ends_at: '2027-01-02T18:00:00Z',
  registration_url: null,
  registration_enabled: true,
};

describe('registrationMode', () => {
  it('prefers an external registration link', () => {
    expect(registrationMode({ ...future, registration_url: 'https://tickets.example.test' }, now)).toEqual({
      kind: 'external',
      url: 'https://tickets.example.test',
    });
  });
  it('uses on-site registration when enabled', () => {
    expect(registrationMode(future, now)).toEqual({ kind: 'onsite' });
  });
  it('is closed for cancelled, postponed and past events', () => {
    expect(registrationMode({ ...future, status: 'cancelled' }, now)).toEqual({ kind: 'closed', reason: 'cancelled' });
    expect(registrationMode({ ...future, status: 'postponed' }, now)).toEqual({ kind: 'closed', reason: 'postponed' });
    expect(registrationMode({ ...future, ends_at: '2027-01-01T11:00:00Z', starts_at: '2027-01-01T10:00:00Z' }, now)).toEqual({
      kind: 'closed',
      reason: 'ended',
    });
  });
  it('is none when the event takes no registrations', () => {
    expect(registrationMode({ ...future, registration_enabled: false }, now)).toEqual({ kind: 'none' });
  });
});

describe('places and waitlist', () => {
  const counts = { registered_attendees: 8, waitlisted_attendees: 0, capacity: 10 };
  it('computes places left', () => {
    expect(placesLeft(counts)).toBe(2);
    expect(placesLeft({ ...counts, capacity: null })).toBeNull();
    expect(placesLeft({ ...counts, registered_attendees: 12 })).toBe(0);
  });
  it('predicts the status the database will assign', () => {
    expect(predictRegistrationStatus(counts, 2)).toBe('registered');
    expect(predictRegistrationStatus(counts, 3)).toBe('waitlisted');
    expect(predictRegistrationStatus({ ...counts, capacity: null }, 20)).toBe('registered');
    expect(predictRegistrationStatus(null, 1)).toBe('registered');
  });
  it('describes availability', () => {
    expect(placesLeftText(counts)).toBe('2 places left');
    expect(placesLeftText({ ...counts, registered_attendees: 9 })).toBe('1 place left');
    expect(placesLeftText({ ...counts, registered_attendees: 10 })).toMatch(/waitlist/);
    expect(placesLeftText({ ...counts, capacity: null })).toBeNull();
  });
});

describe('error messages', () => {
  it('maps registration errors', () => {
    expect(registrationErrorMessage({ code: '23505', message: 'duplicate key' })).toMatch(/already registered/);
    expect(registrationErrorMessage({ code: 'P0001', message: 'This event has already taken place' })).toBe(
      'Registration is closed: this event has already taken place.',
    );
    expect(registrationErrorMessage(new TypeError('Failed to fetch'))).toMatch(/connection/);
    expect(registrationErrorMessage({ code: 'XX000', message: 'internal detail' })).not.toMatch(/internal detail/);
  });
  it('maps submission errors without leaking internals', () => {
    expect(submissionErrorMessage({ code: '23514', message: 'violates check constraint' }, 'testimony')).toMatch(/testimony were not accepted/);
    expect(submissionErrorMessage({ code: '42P01', message: 'relation does not exist' }, 'prayer request')).not.toMatch(/relation/);
  });
});

describe('event locations', () => {
  const place = { is_online: false, online_url: null, venue_name: 'Hall', address: '1 Road', city: 'Durban', country: 'South Africa' };
  it('formats physical, short and calendar locations', () => {
    expect(physicalLocation(place)).toBe('Hall, 1 Road, Durban, South Africa');
    expect(shortLocation(place)).toBe('Hall, Durban');
    expect(shortLocation({ ...place, is_online: true })).toBe('Online and Hall, Durban');
    expect(shortLocation({ ...place, is_online: true, venue_name: null, city: ' ' })).toBe('Online');
    expect(calendarLocation({ ...place, is_online: true, online_url: 'https://x.test' })).toBe(
      'Hall, 1 Road, Durban, South Africa (also Online: https://x.test)',
    );
  });
});

describe('eventStatusBadge', () => {
  it('only badges statuses a visitor must notice', () => {
    expect(eventStatusBadge('published')).toBeNull();
    expect(eventStatusBadge('cancelled')).toEqual({ label: 'Cancelled', tone: 'danger' });
    expect(eventStatusBadge('postponed')?.tone).toBe('warning');
  });
});

describe('eventJsonLd', () => {
  const e: JsonLdEvent = {
    slug: 'conf',
    title: 'Conference',
    summary: 'Summary',
    description: null,
    starts_at: '2027-02-26T07:00:00Z',
    ends_at: '2027-02-28T15:00:00Z',
    status: 'published',
    is_online: false,
    online_url: null,
    venue_name: 'Hall',
    address: null,
    city: 'Durban',
    country: 'South Africa',
    poster_url: null,
    registration_url: null,
  };
  it('describes an in-person event', () => {
    const ld = eventJsonLd(e, 'https://example.test');
    expect(ld).toMatchObject({
      '@type': 'Event',
      name: 'Conference',
      url: 'https://example.test/events/conf',
      startDate: e.starts_at,
      endDate: e.ends_at,
      eventStatus: 'https://schema.org/EventScheduled',
      eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
      location: { '@type': 'Place', name: 'Hall', address: { addressLocality: 'Durban', addressCountry: 'South Africa' } },
      description: 'Summary',
    });
    expect(ld).not.toHaveProperty('image');
  });
  it('describes cancelled, online and mixed events', () => {
    expect(eventJsonLd({ ...e, status: 'cancelled' }, 'https://x.test').eventStatus).toBe('https://schema.org/EventCancelled');
    const online = eventJsonLd({ ...e, is_online: true, online_url: 'https://live.test', venue_name: null, city: null, country: null }, 'https://x.test');
    expect(online.eventAttendanceMode).toBe('https://schema.org/OnlineEventAttendanceMode');
    expect(online.location).toEqual({ '@type': 'VirtualLocation', url: 'https://live.test' });
    const mixed = eventJsonLd({ ...e, is_online: true }, 'https://x.test');
    expect(mixed.eventAttendanceMode).toBe('https://schema.org/MixedEventAttendanceMode');
    expect(Array.isArray(mixed.location)).toBe(true);
  });
});

describe('maxAttendees', () => {
  it('limits guests to 5 places and members to 20 (matches the database rule)', () => {
    expect(maxAttendees(false)).toBe(5);
    expect(maxAttendees(true)).toBe(20);
  });
});
