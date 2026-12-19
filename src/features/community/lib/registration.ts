import { hasEventEnded } from './eventTime';
import type { EventStatus } from './labels';

export interface RegistrationCounts {
  registered_attendees: number;
  waitlisted_attendees: number;
  capacity: number | null;
}

export interface RegistrableEvent {
  status: EventStatus;
  starts_at: string;
  ends_at: string | null;
  registration_url: string | null;
  registration_enabled: boolean;
}

export type RegistrationMode =
  | { kind: 'external'; url: string }
  | { kind: 'onsite' }
  | { kind: 'closed'; reason: 'cancelled' | 'postponed' | 'ended' | 'not_open' }
  | { kind: 'none' };

/** How a visitor registers for this event, if at all. Mirrors the database's event_registration_slot() rules. */
export function registrationMode(e: RegistrableEvent, now: Date = new Date()): RegistrationMode {
  if (e.status === 'cancelled') return { kind: 'closed', reason: 'cancelled' };
  if (e.status === 'postponed') return { kind: 'closed', reason: 'postponed' };
  if (e.status === 'completed' || hasEventEnded(e, now)) return { kind: 'closed', reason: 'ended' };
  if (e.registration_url) return { kind: 'external', url: e.registration_url };
  if (e.registration_enabled) return e.status === 'published' ? { kind: 'onsite' } : { kind: 'closed', reason: 'not_open' };
  return { kind: 'none' };
}

/** Places still free, or null when the event has no attendance limit. */
export function placesLeft(c: RegistrationCounts | null | undefined): number | null {
  if (!c || c.capacity == null) return null;
  return Math.max(0, c.capacity - Number(c.registered_attendees));
}

/**
 * The status the database will give a new registration of `requested` people
 * (registered while it fits within capacity, otherwise waitlisted). Used to tell
 * guests the outcome, since anonymous visitors cannot read their row back.
 */
export function predictRegistrationStatus(c: RegistrationCounts | null | undefined, requested: number): 'registered' | 'waitlisted' {
  const left = placesLeft(c);
  if (left === null) return 'registered';
  return requested <= left ? 'registered' : 'waitlisted';
}

/**
 * The most people one registration may book. Guests are limited to 5 because their address is not verified (an
 * anonymous visitor could otherwise hold many places with someone else's email); members to 20. The database
 * enforces both (tg_event_registrations_protect, SCHEMA.md §4.3).
 */
export const MAX_ATTENDEES_GUEST = 5;
export const MAX_ATTENDEES_MEMBER = 20;
export function maxAttendees(signedIn: boolean): number {
  return signedIn ? MAX_ATTENDEES_MEMBER : MAX_ATTENDEES_GUEST;
}

export function placesLeftText(c: RegistrationCounts | null | undefined): string | null {
  const left = placesLeft(c);
  if (left === null) return null;
  if (left === 0) return 'All places are taken. New registrations join the waitlist.';
  return left === 1 ? '1 place left' : `${left} places left`;
}
