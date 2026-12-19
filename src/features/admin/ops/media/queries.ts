import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { Database } from '@/integrations/supabase/types';
import { freeSlugIn, OPS } from '../shared/data';
import { ilikeAny, pageRange, PAGE_SIZE } from '../shared/logic';

export type Video = Database['public']['Tables']['videos']['Row'];
export type VideoInsert = Database['public']['Tables']['videos']['Insert'];
export type VideoCategory = Database['public']['Tables']['video_categories']['Row'];

export type VideoStatusFilter = 'all' | 'published' | 'scheduled' | 'draft' | 'featured';

export interface VideoFilters {
  search: string;
  status: VideoStatusFilter;
  categoryId: string;
  page: number;
}

const VIDEO_COLUMNS =
  'id, slug, title, summary, description, youtube_video_id, youtube_url, thumbnail_url, category_id, speaker, duration_seconds, recorded_on, is_published, published_at, is_featured, is_placeholder, created_at, updated_at';

export type VideoListRow = Omit<Video, 'search' | 'created_by'>;

const keys = {
  videos: [OPS, 'videos'] as const,
  categories: [OPS, 'video-categories'] as const,
};

export function useVideos(filters: VideoFilters) {
  return useQuery({
    queryKey: [...keys.videos, filters],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const [from, to] = pageRange(filters.page);
      let q = supabase.from('videos').select(VIDEO_COLUMNS, { count: 'exact' });
      const nowIso = new Date().toISOString();
      if (filters.status === 'published') q = q.eq('is_published', true).lte('published_at', nowIso);
      if (filters.status === 'scheduled') q = q.eq('is_published', true).gt('published_at', nowIso);
      if (filters.status === 'draft') q = q.eq('is_published', false);
      if (filters.status === 'featured') q = q.eq('is_featured', true);
      if (filters.categoryId === 'none') q = q.is('category_id', null);
      else if (filters.categoryId) q = q.eq('category_id', filters.categoryId);
      const or = ilikeAny(['title', 'speaker', 'slug', 'youtube_video_id'], filters.search);
      if (or) q = q.or(or);
      const { data, error, count } = await q
        .order('published_at', { ascending: false, nullsFirst: true })
        .order('created_at', { ascending: false })
        .range(from, to);
      if (error) throw error;
      return { rows: (data ?? []) as VideoListRow[], total: count ?? 0, pageSize: PAGE_SIZE };
    },
  });
}

export function useVideoCategories() {
  return useQuery({
    queryKey: keys.categories,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('video_categories')
        .select('*')
        .order('sort_order', { ascending: true })
        .order('name', { ascending: true });
      if (error) throw error;
      return data;
    },
  });
}

export function freeSlug(table: 'videos' | 'video_categories', base: string, excludeId?: string) {
  return freeSlugIn(table, base, excludeId);
}

/** Another library entry already using this YouTube video, if any. */
export async function findVideoByYouTubeId(youtubeId: string, excludeId?: string) {
  let q = supabase.from('videos').select('id, title').eq('youtube_video_id', youtubeId).limit(1);
  if (excludeId) q = q.neq('id', excludeId);
  const { data, error } = await q;
  if (error) throw error;
  return data?.[0] ?? null;
}

export function useSaveVideo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, values }: { id?: string; values: VideoInsert }) => {
      if (id) {
        const { data, error } = await supabase.from('videos').update(values).eq('id', id).select('id, title').single();
        if (error) throw error;
        return data;
      }
      const { data, error } = await supabase.from('videos').insert(values).select('id, title').single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.videos }),
  });
}

export function usePatchVideo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Database['public']['Tables']['videos']['Update'] }) => {
      const { error } = await supabase.from('videos').update(patch).eq('id', id).select('id').single();
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.videos }),
  });
}

export function useDeleteVideo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error, count } = await supabase.from('videos').delete({ count: 'exact' }).eq('id', id);
      if (error) throw error;
      if (count === 0) throw new Error('The video was not deleted. It may already have been removed, or your role cannot delete it.');
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.videos }),
  });
}

export function useSaveCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, values }: { id?: string; values: Database['public']['Tables']['video_categories']['Insert'] }) => {
      if (id) {
        const { error } = await supabase.from('video_categories').update(values).eq('id', id).select('id').single();
        if (error) throw error;
      } else {
        const { error } = await supabase.from('video_categories').insert(values).select('id').single();
        if (error) throw error;
      }
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.categories });
      void qc.invalidateQueries({ queryKey: keys.videos });
    },
  });
}

/** Persist a new order: sort_order = position × 10, only for rows whose order changed. */
export function useReorderCategories() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (ordered: VideoCategory[]) => {
      const changes = ordered
        .map((c, i) => ({ id: c.id, sort_order: (i + 1) * 10, before: c.sort_order }))
        .filter((c) => c.sort_order !== c.before);
      for (const c of changes) {
        const { error } = await supabase.from('video_categories').update({ sort_order: c.sort_order }).eq('id', c.id).select('id').single();
        if (error) throw error;
      }
    },
    onSettled: () => qc.invalidateQueries({ queryKey: keys.categories }),
  });
}
