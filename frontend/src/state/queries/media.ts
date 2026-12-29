import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { mediaApi } from '../api/endpoints';

export const mediaKeys = {
  categories: (includeInactive: boolean) => ['media-categories', includeInactive] as const,
  videos: (params: Record<string, unknown>) => ['media-videos', params] as const,
  video: (slug: string) => ['media-video', slug] as const,
  related: (id: string) => ['media-related', id] as const,
  favourites: ['media-favourites'] as const,
};

export function useCategories(includeInactive = false) {
  return useQuery({ queryKey: mediaKeys.categories(includeInactive), queryFn: () => mediaApi.categories(includeInactive) });
}

export function useVideos(params: { q?: string; categorySlug?: string; resultLimit?: number; resultOffset?: number; includeUnpublished?: boolean }) {
  return useQuery({ queryKey: mediaKeys.videos(params), queryFn: () => mediaApi.videos(params) });
}

export function useVideo(slug: string) {
  return useQuery({ queryKey: mediaKeys.video(slug), queryFn: () => mediaApi.video(slug) });
}

export function useRelatedVideos(id: string | undefined) {
  return useQuery({ queryKey: mediaKeys.related(id ?? ''), queryFn: () => mediaApi.related(id ?? ''), enabled: !!id });
}

export function useFavourites() {
  return useQuery({ queryKey: mediaKeys.favourites, queryFn: mediaApi.favourites });
}

export function useToggleFavourite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (videoId: string) => mediaApi.toggleFavourite(videoId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['media-favourites'] });
      qc.invalidateQueries({ queryKey: ['media-videos'] });
      qc.invalidateQueries({ queryKey: ['media-video'] });
    },
  });
}

export function useSaveCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => mediaApi.saveCategory(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['media-categories'] }),
  });
}

export function useDeleteCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => mediaApi.deleteCategory(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['media-categories'] }),
  });
}

export function useSaveVideo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => mediaApi.saveVideo(body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['media-videos'] });
      qc.invalidateQueries({ queryKey: ['media-video'] });
    },
  });
}

export function useDeleteVideo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => mediaApi.deleteVideo(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['media-videos'] }),
  });
}
