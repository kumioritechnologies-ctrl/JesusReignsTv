import type { AppRole } from '@/lib/auth';

/**
 * Plain-language summary of what each role can do, mirroring the capability matrix in
 * docs/SCHEMA.md §2 (the database functions can_manage_* are the real source of truth).
 * Shown on the Staff roles screen so a super administrator knows what they are granting.
 */
export const ROLE_CAPABILITIES: Record<AppRole, { summary: string; can: string[] }> = {
  super_admin: {
    summary: 'Full access, including who else has access.',
    can: [
      'Everything every other role can do',
      'Grant and remove staff roles',
      'See the staff roles audit trail',
    ],
  },
  ministry_admin: {
    summary: 'Runs the ministry side of the platform. No access to money.',
    can: [
      'Website content, announcements and member resources',
      'Members, newsletter subscribers and contact messages',
      'Media library and events',
      'Prayer requests, including confidential ones, and testimony moderation',
      'Non-financial partnership offers',
    ],
  },
  media_manager: {
    summary: 'Looks after the media library.',
    can: ['Videos and video categories', 'Uploading site images'],
  },
  events_manager: {
    summary: 'Looks after events and registrations.',
    can: ['Events, posters and registrations', 'Uploading site images'],
  },
  prayer_team: {
    summary: 'Cares for prayer requests and testimonies.',
    can: [
      'Prayer requests (not those marked confidential) and internal prayer notes',
      'Testimony moderation',
    ],
  },
  finance_manager: {
    summary: 'Looks after partners and giving. Payment records are read-only.',
    can: [
      'Partners, giving options, projects and partnership categories',
      'Donations, recurring gifts and payment events (read-only)',
      'Refund requests (approve or reject)',
      'Non-financial partnership offers',
    ],
  },
};

/** Display order: most to least access. */
export const ROLE_ORDER: AppRole[] = [
  'super_admin',
  'ministry_admin',
  'finance_manager',
  'media_manager',
  'events_manager',
  'prayer_team',
];
