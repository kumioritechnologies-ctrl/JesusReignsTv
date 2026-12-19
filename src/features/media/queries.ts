import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { VideoSummary } from '@/components/media';
import type { Database } from '@/integrations/supabase/types';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { WATCH_PAGE_SIZE } from './urlState';

/**
 * Media centre data access. Other features (home page, member dashboard) may
 * reuse these hooks; every one of them returns only published videos, even
 * for staff whose row-level security would let them see drafts.
 */

export type VideoRow = Database['public']['Tables']['videos']['Row'];
export type VideoCategory = Pick<Database['public']['Tables']['video_categories']['Row'], 'id' | 'slug' | 'name' | 'description' | 'sort_order' | 'show_on_home'>;
export type VideoCategoryRef = { slug: string; name: string };

/** A published video with its category, as every hook here returns it. */
export type Video = Omit<VideoRow, 'search'> & { category: VideoCategoryRef | null };

/** Columns to fetch. `search` (a tsvector) is never needed in the browser. */
const VIDEO_COLUMNS =
  'id, slug, title, summary, description, youtube_video_id, youtube_url, thumbnail_url, category_id, speaker, duration_seconds, recorded_on, is_published, published_at, is_featured, is_placeholder, created_by, created_at, updated_at, category:video_categories(slug, name)';

export const mediaKeys = {
  all: ['media'] as const,
  categories: () => [...mediaKeys.all, 'categories'] as const,
  featured: () => [...mediaKeys.all, 'featured'] as const,
  latest: (limit: number) => [...mediaKeys.all, 'latest', limit] as const,
  search: (args: VideoSearchArgs) => [...mediaKeys.all, 'search', args] as const,
  video: (slug: string) => [...mediaKeys.all, 'video', slug] as const,
  related: (videoId: string, limit: number) => [...mediaKeys.all, 'related', videoId, limit] as const,
  favourites: (userId: string | null) => [...mediaKeys.all, 'favourites', userId] as const,
  favouriteIds: (userId: string | null) => [...mediaKeys.all, 'favourite-ids', userId] as const,
};

/** Shape a row for the shared <VideoCard>/<VideoPlayer> components. */
export function toVideoSummary(video: Video): VideoSummary {
  return {
    slug: video.slug,
    title: video.title,
    youtube_id: video.youtube_video_id,
    thumbnail_url: video.thumbnail_url,
    published_at: video.published_at,
    category_name: video.category?.name ?? null,
    description: video.summary,
  };
}

function nowIso() {
  return new Date().toISOString();
}

/** Database rows can come back typed loosely through embeds; normalise the category to one object or null. */
function normalise(row: unknown): Video {
  const r = row as Video & { category: VideoCategoryRef | VideoCategoryRef[] | null };
  const category = Array.isArray(r.category) ? (r.category[0] ?? null) : r.category;
  return { ...r, category };
}

/** A video is shown publicly only when published and its publish time has passed. */
export function isPubliclyVisible(video: Pick<VideoRow, 'is_published' | 'published_at'>, now = Date.now()): boolean {
  return video.is_published && !!video.published_at && new Date(video.published_at).getTime() <= now;
}

// ── Categories ──────────────────────────────────────────────────────────

/** Active video categories in display order. */
export function useVideoCategories() {
  return useQuery({
    queryKey: mediaKeys.categories(),
    staleTime: 10 * 60_000,
    queryFn: async (): Promise<VideoCategory[]> => {
      const { data, error } = await supabase
        .from('video_categories')
        .select('id, slug, name, description, sort_order, show_on_home')
        .eq('is_active', true)
        .order('sort_order')
        .order('name');
      if (error) throw error;
      return data;
    },
  });
}

// ── Featured / latest ───────────────────────────────────────────────────

/** The newest featured video, falling back to the latest published video. Null if the library is empty. */
export function useFeaturedVideo() {
  return useQuery({
    queryKey: mediaKeys.featured(),
    queryFn: async (): Promise<Video | null> => {
      const now = nowIso();
      const featured = await supabase
        .from('videos')
        .select(VIDEO_COLUMNS)
        .eq('is_published', true)
        .eq('is_featured', true)
        .lte('published_at', now)
        .order('published_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (featured.error) throw featured.error;
      if (featured.data) return normalise(featured.data);
      const latest = await supabase
        .from('videos')
        .select(VIDEO_COLUMNS)
        .eq('is_published', true)
        .lte('published_at', now)
        .order('published_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (latest.error) throw latest.error;
      return latest.data ? normalise(latest.data) : null;
    },
  });
}

/** The most recently published videos, newest first (e.g. the home page "latest message"). */
export function useLatestVideos(limit = 4) {
  return useQuery({
    queryKey: mediaKeys.latest(limit),
    queryFn: async (): Promise<Video[]> => {
      const { data, error } = await supabase
        .from('videos')
        .select(VIDEO_COLUMNS)
        .eq('is_published', true)
        .lte('published_at', nowIso())
        .order('published_at', { ascending: false })
        .limit(limit);
      if (error) throw error;
      return data.map(normalise);
    },
  });
}

// ── Search ──────────────────────────────────────────────────────────────

export interface VideoSearchArgs {
  q: string;
  category: string;
  page: number;
  pageSize?: number;
}

export interface VideoSearchResult {
  videos: Video[];
  /** Total matches. When `totalIsExact` is false it is a lower bound (more than 100 results after this page). */
  total: number;
  totalIsExact: boolean;
}

/** search_videos caps a call at 100 rows. */
export const SEARCH_RPC_WINDOW = 100;

/** One call to search_videos: up to `pageSize` rows from `offset`, plus how many rows the RPC returned (at most SEARCH_RPC_WINDOW). */
export type SearchWindowFetcher = (offset: number, pageSize: number) => Promise<{ rows: unknown[]; windowCount: number }>;

/**
 * Library search via the `search_videos` RPC (published only; ranked by
 * relevance when there is a query, otherwise newest first).
 *
 * The RPC applies its own limit, so to learn the total we ask it for a window
 * of up to 100 rows starting at this page and let PostgREST return just the
 * page plus an exact count of the window.
 *
 * When the page is past the end (a stale or hand-edited ?page=), the window is
 * empty and says nothing about how many results there are, so we probe from
 * the start (and, for long lists, the window just before this page) rather
 * than invent a total from the offset.
 */
export async function searchVideosWith(fetchWindow: SearchWindowFetcher, page: number, pageSize: number = WATCH_PAGE_SIZE): Promise<VideoSearchResult> {
  const offset = (page - 1) * pageSize;
  const here = await fetchWindow(offset, pageSize);
  const videos = here.rows.map(normalise);
  if (here.windowCount > 0 || offset === 0) {
    return { videos, total: offset + here.windowCount, totalIsExact: here.windowCount < SEARCH_RPC_WINDOW };
  }

  // Past the end: every result lies before `offset`.
  const first = await fetchWindow(0, 1);
  if (first.windowCount < SEARCH_RPC_WINDOW || offset <= SEARCH_RPC_WINDOW) {
    // Exact: either the first window holds every result, or it is full and there are at most `offset` <= 100 results.
    return { videos, total: first.windowCount, totalIsExact: true };
  }
  const before = await fetchWindow(offset - SEARCH_RPC_WINDOW, 1);
  if (before.windowCount > 0) {
    return { videos, total: offset - SEARCH_RPC_WINDOW + before.windowCount, totalIsExact: true };
  }
  // Somewhere between 100 and offset - 100 results: report the lower bound we know.
  return { videos, total: SEARCH_RPC_WINDOW, totalIsExact: false };
}

export function searchVideos({ q, category, page, pageSize = WATCH_PAGE_SIZE }: VideoSearchArgs): Promise<VideoSearchResult> {
  const fetchWindow: SearchWindowFetcher = async (offset, size) => {
    const args: Database['public']['Functions']['search_videos']['Args'] = { result_limit: SEARCH_RPC_WINDOW, result_offset: offset };
    if (q) args.q = q;
    if (category) args.category_slug = category;
    const { data, error, count } = await supabase
      .rpc('search_videos', args, { count: 'exact' })
      .select(VIDEO_COLUMNS)
      .range(0, size - 1);
    if (error) throw error;
    const rows = data as unknown[];
    return { rows, windowCount: count ?? rows.length };
  };
  return searchVideosWith(fetchWindow, page, pageSize);
}

export function useVideoSearch(args: VideoSearchArgs) {
  return useQuery({
    queryKey: mediaKeys.search({ pageSize: WATCH_PAGE_SIZE, ...args }),
    queryFn: () => searchVideos(args),
    placeholderData: keepPreviousData,
  });
}

// ── One video ───────────────────────────────────────────────────────────

/** A published video by slug. Resolves to null when it does not exist or is not (yet / any longer) published. */
export function useVideo(slug: string | undefined) {
  return useQuery({
    queryKey: mediaKeys.video(slug ?? ''),
    enabled: !!slug,
    queryFn: async (): Promise<Video | null> => {
      const { data, error } = await supabase
        .from('videos')
        .select(VIDEO_COLUMNS)
        .eq('slug', slug!)
        .eq('is_published', true)
        .lte('published_at', nowIso())
        .maybeSingle();
      if (error) throw error;
      return data ? normalise(data) : null;
    },
  });
}

/** Videos related to one video (same category first, then newest) via `get_related_videos`. */
export function useRelatedVideos(videoId: string | undefined, limit = 3) {
  return useQuery({
    queryKey: mediaKeys.related(videoId ?? '', limit),
    enabled: !!videoId,
    queryFn: async (): Promise<Video[]> => {
      const { data, error } = await supabase.rpc('get_related_videos', { target_video_id: videoId!, result_limit: limit }).select(VIDEO_COLUMNS);
      if (error) throw error;
      return (data as unknown[]).map(normalise);
    },
  });
}

// ── Favourites (signed-in members) ──────────────────────────────────────

export interface SavedVideo {
  savedAt: string;
  video: Video;
}

/** The signed-in member's saved videos, most recently saved first. Videos no longer published are left out. */
export function useSavedVideos() {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  return useQuery({
    queryKey: mediaKeys.favourites(userId),
    enabled: !!userId,
    queryFn: async (): Promise<SavedVideo[]> => {
      const { data, error } = await supabase
        .from('video_favourites')
        .select(`created_at, video:videos(${VIDEO_COLUMNS})`)
        .eq('user_id', userId!)
        .order('created_at', { ascending: false });
      if (error) throw error;
      const now = Date.now();
      return (data as unknown as { created_at: string; video: unknown }[])
        .filter((row) => row.video)
        .map((row) => ({ savedAt: row.created_at, video: normalise(row.video) }))
        .filter((row) => isPubliclyVisible(row.video, now));
    },
  });
}

/** Ids of every video the signed-in member has saved (cheap; used for "Saved" toggles). */
export function useFavouriteIds() {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  return useQuery({
    queryKey: mediaKeys.favouriteIds(userId),
    enabled: !!userId,
    queryFn: async (): Promise<string[]> => {
      const { data, error } = await supabase.from('video_favourites').select('video_id').eq('user_id', userId!);
      if (error) throw error;
      return data.map((r) => r.video_id);
    },
  });
}

/** Whether one video is in the member's favourites. `undefined` while unknown or signed out. */
export function useIsFavourite(videoId: string | undefined) {
  const ids = useFavouriteIds();
  return { ...ids, data: videoId && ids.data ? ids.data.includes(videoId) : undefined };
}

/**
 * Save or remove a favourite with an optimistic update: the toggle flips at
 * once and rolls back if the database refuses.
 *
 * All of one member's favourite changes share a mutation scope, so they reach
 * the database one at a time in the order they were made (save then a quick
 * unsave can never land as "saved"). The optimistic cache update still happens
 * at click time, and the server state is only refetched once the last queued
 * change has settled, so an earlier response cannot flip the toggle back.
 */
export function useSetFavourite() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const idsKey = mediaKeys.favouriteIds(userId);
  const listKey = mediaKeys.favourites(userId);
  const mutationKey = favouriteMutationKey(userId);
  // Another change for this member is still pending besides the one settling now.
  const othersPending = () => queryClient.isMutating({ mutationKey, exact: true }) > 1;

  return useMutation({
    mutationKey,
    scope: { id: mutationKey.join(':') },
    mutationFn: async ({ videoId, saved }: { videoId: string; saved: boolean }) => {
      if (!userId) throw new Error('Sign in to save videos.');
      if (saved) {
        const { error } = await supabase.from('video_favourites').insert({ video_id: videoId });
        // Already saved (e.g. in another tab) is the outcome we wanted.
        if (error && error.code !== '23505') throw error;
      } else {
        const { error } = await supabase.from('video_favourites').delete().eq('user_id', userId).eq('video_id', videoId);
        if (error) throw error;
      }
    },
    onMutate: async ({ videoId, saved }) => {
      await Promise.all([queryClient.cancelQueries({ queryKey: idsKey }), queryClient.cancelQueries({ queryKey: listKey })]);
      const previousIds = queryClient.getQueryData<string[]>(idsKey);
      const previousList = queryClient.getQueryData<SavedVideo[]>(listKey);
      queryClient.setQueryData<string[]>(idsKey, (ids = []) =>
        saved ? (ids.includes(videoId) ? ids : [...ids, videoId]) : ids.filter((id) => id !== videoId),
      );
      if (!saved && previousList) {
        queryClient.setQueryData<SavedVideo[]>(listKey, previousList.filter((s) => s.video.id !== videoId));
      }
      return { previousIds, previousList };
    },
    onError: (_err, _vars, context) => {
      // With later changes queued, the snapshot is out of date; the final refetch restores the truth instead.
      if (othersPending()) return;
      if (context?.previousIds !== undefined) queryClient.setQueryData(idsKey, context.previousIds);
      if (context?.previousList !== undefined) queryClient.setQueryData(listKey, context.previousList);
    },
    onSettled: () => {
      if (othersPending()) return;
      void queryClient.invalidateQueries({ queryKey: idsKey });
      void queryClient.invalidateQueries({ queryKey: listKey });
    },
  });
}

/** Mutation key (and scope) shared by every favourite change of one member. */
export function favouriteMutationKey(userId: string | null) {
  return [...mediaKeys.all, 'set-favourite', userId] as const;
}
