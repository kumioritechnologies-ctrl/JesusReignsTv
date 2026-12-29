import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return 'Something went wrong. Please try again.';
}

export function formatMoney(cents: number, currency = 'ZAR'): string {
  return new Intl.NumberFormat('en-ZA', { style: 'currency', currency, minimumFractionDigits: 2 }).format(cents / 100);
}

export function formatDate(value?: string | null, withTime = false): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('en-ZA', {
    dateStyle: 'medium',
    ...(withTime ? { timeStyle: 'short' } : {}),
  });
}

export const ROLE_LABELS: Record<string, string> = {
  super_admin: 'Super Administrator',
  ministry_admin: 'Ministry Administrator',
  media_manager: 'Media Manager',
  events_manager: 'Events Manager',
  prayer_team: 'Prayer Team',
  finance_manager: 'Partnership / Finance Manager',
};

export const ADMIN_AREAS: Record<string, string[]> = {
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
  partnership: ['super_admin', 'ministry_admin', 'finance_manager'],
  finance: ['super_admin', 'finance_manager'],
  givingSettings: ['super_admin', 'ministry_admin', 'finance_manager'],
  roles: ['super_admin'],
};

export function canAccess(area: string, roles: readonly string[]): boolean {
  const allowed = ADMIN_AREAS[area] ?? [];
  return roles.some((role) => allowed.includes(role));
}

export const PRAYER_CATEGORIES = [
  'salvation',
  'healing',
  'family',
  'finances',
  'employment',
  'guidance',
  'deliverance',
  'thanksgiving',
  'other',
] as const;

export const EVENT_TYPES = ['conference', 'revival', 'service', 'outreach', 'prayer_meeting', 'special_event'] as const;
export const EVENT_STATUSES = ['draft', 'published', 'postponed', 'cancelled', 'completed'] as const;

export function humanize(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function youtubeEmbedUrl(videoId?: string): string | null {
  if (!videoId) return null;
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}`;
}

export function youtubeThumbnail(videoId?: string, explicit?: string): string | null {
  if (explicit) return explicit;
  if (!videoId) return null;
  return `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`;
}

