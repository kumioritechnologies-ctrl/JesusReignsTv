import { supabase } from '@/lib/supabase';
import { errorMessage } from '@/lib/utils';
import { escapeLike, uniqueSlug } from './logic';

/** Root of every query key on these screens, so a sign-out clear or a broad invalidate is easy. */
export const OPS = 'admin-ops' as const;

interface PgLikeError {
  code?: string;
  message?: string;
  details?: string | null;
}

/**
 * Turn a database error into a sentence staff can act on. Business-rule errors
 * (P0001) and check failures carry messages written for people, so pass them through.
 */
export function dbErrorMessage(err: unknown, context?: { duplicate?: string }) {
  const e = (err ?? {}) as PgLikeError;
  switch (e.code) {
    case '23505':
      return context?.duplicate ?? 'That already exists. Use a different value.';
    case '42501':
      return 'Your role does not allow this change. Ask a super administrator if you need access.';
    case 'PGRST116':
      return 'This record no longer exists or you no longer have access to it.';
    case '23514':
      if (e.message?.includes('https')) return 'Links must start with https://.';
      return e.message && !e.message.startsWith('new row') ? e.message : 'One of the values is not allowed. Check the form and try again.';
    case '23503':
      return 'This record is still referenced elsewhere, so it cannot be removed.';
    default:
      return errorMessage(err);
  }
}

export class TooManyRowsError extends Error {
  constructor(public maxRows: number) {
    super(`There are more than ${maxRows.toLocaleString('en-ZA')} matching rows. Narrow the filters (for example a date range) and export again.`);
  }
}

/**
 * Read every row of a filtered query for a CSV export, 1000 at a time (the API's
 * page cap). `build(from, to)` must return the same filtered, ordered query each call.
 * Never truncates silently: more than `maxRows` matching rows is a TooManyRowsError.
 */
export async function fetchAllRows<T>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  maxRows = 50_000,
): Promise<T[]> {
  const out: T[] = [];
  const step = 1000;
  for (let from = 0; ; from += step) {
    // Ask for one row past the cap on the last page, so "exactly maxRows" and "more" can be told apart.
    const to = Math.min(from + step, maxRows + 1) - 1;
    const { data, error } = await build(from, to);
    if (error) throw error;
    const rows = data ?? [];
    out.push(...rows);
    if (out.length > maxRows) throw new TooManyRowsError(maxRows);
    if (rows.length < to - from + 1) return out;
  }
}

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/** Client-side pre-check; the bucket enforces the same limits server-side. */
export function imageFileProblem(file: File): string | null {
  if (!IMAGE_TYPES.includes(file.type)) return 'Choose a JPEG, PNG, WebP or AVIF image.';
  if (file.size > MAX_IMAGE_BYTES) return 'Choose an image smaller than 10 MB.';
  return null;
}

/**
 * Upload an image to the public-media bucket under `folder/` and return its public URL.
 * Storage policies decide who may upload (content, media and events managers).
 */
export async function uploadPublicImage(file: File, folder: 'video-thumbnails' | 'event-posters'): Promise<string> {
  const problem = imageFileProblem(file);
  if (problem) throw new Error(problem);
  const ext = (file.name.split('.').pop() ?? 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
  const path = `${folder}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from('public-media').upload(path, file, {
    cacheControl: '31536000',
    contentType: file.type,
    upsert: false,
  });
  if (error) throw new Error(`The image did not upload: ${error.message}`);
  return supabase.storage.from('public-media').getPublicUrl(path).data.publicUrl;
}

export type SlugTable = 'videos' | 'video_categories' | 'events' | 'projects' | 'partnership_categories';

/**
 * A slug based on `base` that no other row of `table` uses yet (`base`, `base-2`, …).
 * The unique index stays the real guard: callers still handle 23505 for races.
 */
export async function freeSlugIn(table: SlugTable, base: string, excludeId?: string): Promise<string> {
  // Every SlugTable has `id` and `slug`; narrow the client once instead of per table.
  const from = supabase.from(table as 'videos');
  let q = from.select('id, slug').like('slug', `${escapeLike(base)}%`).limit(1000);
  if (excludeId) q = q.neq('id', excludeId);
  const { data, error } = await q;
  if (error) throw error;
  return uniqueSlug(base, (data ?? []).map((r) => r.slug));
}
