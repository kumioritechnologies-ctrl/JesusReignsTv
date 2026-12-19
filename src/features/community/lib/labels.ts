import { Constants, type Database } from '@/integrations/supabase/types';

type Enums = Database['public']['Enums'];
export type PrayerCategory = Enums['prayer_category'];
export type PrayerStatus = Enums['prayer_status'];
export type EventType = Enums['event_type'];
export type EventStatus = Enums['event_status'];
export type RegistrationStatus = Enums['registration_status'];
export type TestimonyStatus = Enums['testimony_status'];
export type NameDisplay = Enums['name_display_preference'];

export const PRAYER_CATEGORIES = Constants.public.Enums.prayer_category;
export const EVENT_TYPES = Constants.public.Enums.event_type;
export const NAME_DISPLAY_OPTIONS = Constants.public.Enums.name_display_preference;

export const PRAYER_CATEGORY_LABELS: Record<PrayerCategory, string> = {
  salvation: 'Salvation',
  healing: 'Healing',
  family: 'Family and relationships',
  finances: 'Finances',
  employment: 'Work and employment',
  guidance: 'Guidance',
  deliverance: 'Deliverance',
  thanksgiving: 'Thanksgiving',
  other: 'Something else',
};

/** What the person who asked for prayer sees about where their request is. */
export const PRAYER_STATUS_LABELS: Record<PrayerStatus, string> = {
  pending: 'Received',
  praying: 'Being prayed for',
  followed_up: 'Followed up',
  closed: 'Closed',
};

export const EVENT_TYPE_LABELS: Record<EventType, string> = {
  conference: 'Conference',
  revival: 'Revival',
  service: 'Service',
  outreach: 'Outreach',
  prayer_meeting: 'Prayer meeting',
  special_event: 'Special event',
};

export const EVENT_TYPE_PLURALS: Record<EventType, string> = {
  conference: 'Conferences',
  revival: 'Revivals',
  service: 'Services',
  outreach: 'Outreach events',
  prayer_meeting: 'Prayer meetings',
  special_event: 'Special events',
};

export const REGISTRATION_STATUS_LABELS: Record<RegistrationStatus, string> = {
  registered: 'Registered',
  waitlisted: 'On the waitlist',
  cancelled: 'Cancelled',
  attended: 'Attended',
};

export const TESTIMONY_STATUS_LABELS: Record<TestimonyStatus, string> = {
  pending: 'Waiting for review',
  approved: 'Published',
  rejected: 'Not published',
  archived: 'Archived',
};

export const NAME_DISPLAY_LABELS: Record<NameDisplay, string> = {
  full_name: 'My full name',
  first_name_only: 'My first name only',
  anonymous: 'Anonymous — no name',
};

/** Badge for public event lists. Only statuses a visitor needs to notice get one. */
export function eventStatusBadge(status: EventStatus): { label: string; tone: 'danger' | 'warning' | 'neutral' } | null {
  switch (status) {
    case 'cancelled':
      return { label: 'Cancelled', tone: 'danger' };
    case 'postponed':
      return { label: 'Postponed', tone: 'warning' };
    case 'completed':
      return { label: 'Took place', tone: 'neutral' };
    default:
      return null;
  }
}

export function isEventType(value: string | null | undefined): value is EventType {
  return !!value && (EVENT_TYPES as readonly string[]).includes(value);
}
