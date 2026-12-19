import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { Database } from '@/integrations/supabase/types';
import { OPS } from '../shared/data';
import { ilikeAny, pageRange, PAGE_SIZE } from '../shared/logic';

type Tables = Database['public']['Tables'];
export type Testimony = Tables['testimonies']['Row'];
export type TestimonyStatus = Database['public']['Enums']['testimony_status'];
/** The only columns a moderator can change; the database freezes the author's words, name and consent. */
export type ModeratorPatch = Pick<Tables['testimonies']['Update'], 'status' | 'review_note' | 'is_featured' | 'title'>;

export interface TestimonyFilters {
  status: TestimonyStatus | '';
  consent: '' | 'yes' | 'no';
  featured: boolean;
  search: string;
  page: number;
}

const keys = { list: [OPS, 'testimonies'] as const, image: [OPS, 'testimony-image'] as const };

export function useTestimonies(f: TestimonyFilters) {
  return useQuery({
    queryKey: [...keys.list, f],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const [from, to] = pageRange(f.page);
      let q = supabase.from('testimonies').select('*', { count: 'exact' });
      if (f.status) q = q.eq('status', f.status);
      if (f.consent === 'yes') q = q.eq('consent_to_publish', true);
      if (f.consent === 'no') q = q.eq('consent_to_publish', false);
      if (f.featured) q = q.eq('is_featured', true);
      const or = ilikeAny(['title', 'body', 'submitter_name'], f.search);
      if (or) q = q.or(or);
      const { data, error, count } = await q.order('created_at', { ascending: false }).order('id').range(from, to);
      if (error) throw error;
      return { rows: data ?? [], total: count ?? 0, pageSize: PAGE_SIZE };
    },
  });
}

export function useModerateTestimony() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: ModeratorPatch }) => {
      const { data, error } = await supabase.from('testimonies').update(patch).eq('id', id).select('*').single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.list }),
  });
}

export function useDeleteTestimony() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error, count } = await supabase.from('testimonies').delete({ count: 'exact' }).eq('id', id);
      if (error) throw error;
      if (count === 0) throw new Error('The testimony was not deleted. It may already have been removed.');
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.list }),
  });
}

/** Short-lived link to a photo in the private testimony-images bucket (moderators may read it). */
export function useTestimonyImage(path: string | null) {
  return useQuery({
    queryKey: [...keys.image, path],
    enabled: !!path,
    staleTime: 30 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from('testimony-images').createSignedUrl(path!, 3600);
      if (error) throw error;
      return data.signedUrl;
    },
  });
}
