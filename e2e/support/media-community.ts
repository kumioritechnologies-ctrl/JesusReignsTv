/**
 * Helpers for the media + community specs (e2e/media-community-*.spec.ts):
 * self-owned videos, categories and events, REST calls as anon / a member, storage cleanup.
 * Node side only (uses the DB pool and, for storage cleanup, the service-role key).
 */
import { ANON_KEY, SERVICE_ROLE_KEY, SUPABASE_URL } from './env';
import { deleteOutboxFor, deleteWhere, queryOne, type Cleanup } from './db';
import { purgeEmails } from './mail';

/** Random lower-case letters: a single search-friendly word no seed or other test will contain. */
export function letters(n = 10): string {
  let s = '';
  while (s.length < n) s += Math.random().toString(36).replace(/[^a-z]/g, '');
  return s.slice(0, n);
}

export interface CategoryRow {
  id: string;
  slug: string;
  name: string;
}

/** An active video category of our own (not on the home page). Deleted by `cleanup`. */
export async function insertCategory(cleanup: Cleanup, word = letters()): Promise<CategoryRow> {
  const row = await queryOne<CategoryRow & Record<string, unknown>>(
    `insert into public.video_categories (slug, name, description, sort_order, show_on_home, is_active)
     values ($1, $2, 'E2E media category', 999, false, true) returning id, slug, name`,
    [`e2e-mc-${word}`, `E2E ${word}`],
  );
  cleanup.add(() => deleteWhere('video_categories', 'id', [row!.id]));
  return row!;
}

export interface VideoInput {
  slug: string;
  title: string;
  summary?: string | null;
  description?: string | null;
  categoryId?: string | null;
  speaker?: string | null;
  youtubeId?: string | null;
  durationSeconds?: number | null;
  /** SQL interval relative to now() for published_at, e.g. '-1 hour'. Default '-1 minute'. */
  publishedOffset?: string;
  isPublished?: boolean;
  isFeatured?: boolean;
}

export interface VideoRow {
  id: string;
  slug: string;
  title: string;
  published_at: Date;
}

/** Insert a video directly (as the DB owner). Deleted by `cleanup` (favourites cascade). */
export async function insertVideo(cleanup: Cleanup, v: VideoInput): Promise<VideoRow> {
  const row = await queryOne<VideoRow & Record<string, unknown>>(
    `insert into public.videos (slug, title, summary, description, category_id, speaker, youtube_video_id,
                                duration_seconds, is_published, published_at, is_featured)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, now() + $10::interval, $11)
     returning id, slug, title, published_at`,
    [
      v.slug,
      v.title,
      v.summary ?? null,
      v.description ?? null,
      v.categoryId ?? null,
      v.speaker ?? null,
      v.youtubeId ?? null,
      v.durationSeconds ?? null,
      v.isPublished ?? true,
      v.publishedOffset ?? '-1 minute',
      v.isFeatured ?? false,
    ],
  );
  cleanup.add(() => deleteWhere('videos', 'id', [row!.id]));
  return row!;
}

export interface EventInput {
  slug: string;
  title: string;
  eventType?: 'conference' | 'revival' | 'service' | 'outreach' | 'prayer_meeting' | 'special_event';
  status?: 'draft' | 'published' | 'postponed' | 'cancelled' | 'completed';
  /** SQL intervals relative to now(). */
  startsIn?: string;
  endsIn?: string | null;
  registrationEnabled?: boolean;
  capacity?: number | null;
  summary?: string;
  venueName?: string;
  city?: string;
  contactEmail?: string | null;
}

export interface EventRow {
  id: string;
  slug: string;
  title: string;
  starts_at: Date;
  ends_at: Date | null;
}

/** Insert an event directly. Deleted by `cleanup` (registrations cascade). */
export async function insertEvent(cleanup: Cleanup, e: EventInput): Promise<EventRow> {
  const row = await queryOne<EventRow & Record<string, unknown>>(
    `insert into public.events (slug, title, event_type, status, summary, starts_at, ends_at, venue_name, city, country,
                                registration_enabled, capacity, contact_email)
     values ($1, $2, $3::public.event_type, $4::public.event_status, $5, now() + $6::interval,
             case when $7::text is null then null else now() + $7::interval end,
             $8, $9, 'South Africa', $10, $11, $12)
     returning id, slug, title, starts_at, ends_at`,
    [
      e.slug,
      e.title,
      e.eventType ?? 'service',
      e.status ?? 'published',
      e.summary ?? 'An event created by the end-to-end tests.',
      e.startsIn ?? '30 days',
      e.endsIn === undefined ? '30 days 2 hours' : e.endsIn,
      e.venueName ?? 'E2E Hall',
      e.city ?? 'Johannesburg',
      e.registrationEnabled ?? false,
      e.capacity ?? null,
      e.contactEmail ?? null,
    ],
  );
  cleanup.add(() => deleteWhere('events', 'id', [row!.id]));
  return row!;
}

export interface RestResult<T = unknown> {
  status: number;
  body: T;
}

/**
 * Call PostgREST (`/rest/v1/<path>`) as anon, or as a signed-in user when `token` is given.
 * Never uses the service-role key.
 */
export async function rest<T = unknown>(
  path: string,
  opts: { token?: string; method?: string; body?: unknown; prefer?: string } = {},
): Promise<RestResult<T>> {
  const headers: Record<string, string> = {
    apikey: ANON_KEY,
    Authorization: `Bearer ${opts.token ?? ANON_KEY}`,
    'Content-Type': 'application/json',
  };
  if (opts.prefer) headers.Prefer = opts.prefer;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const text = await res.text();
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    /* keep text */
  }
  return { status: res.status, body: body as T };
}

/** Remove objects from a storage bucket (service role; Node side only). */
export async function removeStorageObjects(bucket: string, paths: string[]): Promise<void> {
  if (!paths.length) return;
  const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${bucket}`, {
    method: 'DELETE',
    headers: { apikey: SERVICE_ROLE_KEY, Authorization: `Bearer ${SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefixes: paths }),
  });
  if (!res.ok) throw new Error(`removeStorageObjects(${bucket}): ${res.status} ${await res.text()}`);
}

/** Register cleanup of every outbox row and Mailpit message for these addresses. */
export function cleanupMailFor(cleanup: Cleanup, ...emails: string[]): void {
  cleanup.add(async () => {
    await deleteOutboxFor(...emails);
    for (const e of emails) await purgeEmails(e);
  });
}

/** A valid 8x8 opaque PNG (red), small enough for any upload limit. */
export const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGM4ISeHFTEMLQkAkL9BAbKfPiIAAAAASUVORK5CYII=',
  'base64',
);
