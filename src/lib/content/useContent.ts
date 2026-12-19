import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { CONTENT, contentDefaults, type ContentKey, type ContentValues } from './registry';

export const SITE_CONTENT_QUERY_KEY = ['site-content'] as const;

async function fetchSiteContent() {
  const { data, error } = await supabase.from('site_content').select('key, value');
  if (error) throw error;
  const map = new Map<string, Record<string, unknown>>();
  for (const row of data) {
    if (row.value && typeof row.value === 'object' && !Array.isArray(row.value)) {
      map.set(row.key, row.value as Record<string, unknown>);
    }
  }
  return map;
}

/**
 * True for an absolute https:// URL. Saved `url` / `image` fields are rendered as link targets and image sources,
 * so anything else (`javascript:`, `data:`, relative paths, typos) is ignored. The database enforces the same rule
 * (trigger site_content_validate_urls); this is the second layer for rows saved before that existed.
 */
export function isSafeContentUrl(value: string): boolean {
  try {
    return new URL(value.trim()).protocol === 'https:';
  } catch {
    return false;
  }
}

/** Saved values over the defaults, field by field. Pure; used by useContent. */
export function mergeContent<K extends ContentKey>(key: K, saved: Record<string, unknown> | undefined): ContentValues<K> {
  const defaults = contentDefaults(key);
  if (!saved) return defaults;
  const merged: Record<string, string> = { ...defaults };
  const fields: Record<string, { type: string }> = CONTENT[key].fields;
  for (const [name, field] of Object.entries(fields)) {
    const v = saved[name];
    // An empty saved value falls back to the default so clearing a field never blanks the page.
    if (typeof v !== 'string' || v.trim() === '') continue;
    if ((field.type === 'url' || field.type === 'image') && !isSafeContentUrl(v)) continue;
    merged[name] = v;
  }
  return merged as ContentValues<K>;
}

/**
 * Read one block of editable copy. Always returns a complete object: saved
 * values where staff have set them, defaults otherwise — so pages render
 * immediately and never show a blank while content loads or if it fails.
 */
export function useContent<K extends ContentKey>(key: K): ContentValues<K> {
  const { data } = useQuery({ queryKey: SITE_CONTENT_QUERY_KEY, queryFn: fetchSiteContent, staleTime: 5 * 60_000 });
  return mergeContent(key, data?.get(key));
}
