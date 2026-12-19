import type { Database } from '@/integrations/supabase/types';

export type AppRole = Database['public']['Enums']['app_role'];

export const ROLE_LABELS: Record<AppRole, string> = {
  super_admin: 'Super Administrator',
  ministry_admin: 'Ministry Administrator',
  media_manager: 'Media Manager',
  events_manager: 'Events Manager',
  prayer_team: 'Prayer Team',
  finance_manager: 'Partnership / Finance Manager',
};

/**
 * Which roles may open each admin area. This only decides what the interface
 * SHOWS — the database's row-level security is what actually enforces access,
 * so a mistake here can hide a screen but can never leak data.
 * Keep in step with the capability matrix in docs/SCHEMA.md.
 */
export const ADMIN_AREAS = {
  overview: ['super_admin', 'ministry_admin', 'media_manager', 'events_manager', 'prayer_team', 'finance_manager'],
  content: ['super_admin', 'ministry_admin'],
  media: ['super_admin', 'ministry_admin', 'media_manager'],
  events: ['super_admin', 'ministry_admin', 'events_manager'],
  members: ['super_admin', 'ministry_admin'],
  prayer: ['super_admin', 'ministry_admin', 'prayer_team'],
  testimonies: ['super_admin', 'ministry_admin', 'prayer_team'],
  newsletter: ['super_admin', 'ministry_admin'],
  contact: ['super_admin', 'ministry_admin'],
  announcements: ['super_admin', 'ministry_admin'],
  // ministry_admin handles partnership offers; RLS hides partner giving records from them.
  partnership: ['super_admin', 'ministry_admin', 'finance_manager'],
  finance: ['super_admin', 'finance_manager'],
  givingSettings: ['super_admin', 'ministry_admin', 'finance_manager'],
  roles: ['super_admin'],
} as const satisfies Record<string, readonly AppRole[]>;

export type AdminArea = keyof typeof ADMIN_AREAS;

export function canAccess(area: AdminArea, roles: readonly AppRole[]) {
  const allowed: readonly AppRole[] = ADMIN_AREAS[area];
  return roles.some((r) => allowed.includes(r));
}
