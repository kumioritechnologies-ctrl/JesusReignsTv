import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { PublicAnnouncement } from './lib';

/**
 * Published announcements for everyone. Row-level security already hides member and partner announcements,
 * drafts, scheduled and expired ones from a visitor; the filters are repeated because a signed-in member (or a
 * content manager, who can read drafts) must see exactly what the public sees in this section.
 */
export function usePublicAnnouncements() {
  return useQuery({
    queryKey: ['public', 'announcements'],
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<PublicAnnouncement[]> => {
      const nowIso = new Date().toISOString();
      const { data, error } = await supabase
        .from('announcements')
        .select('id, title, body, is_pinned, published_at, expires_at')
        .eq('audience', 'public')
        .eq('is_published', true)
        .lte('published_at', nowIso)
        .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
        .order('is_pinned', { ascending: false })
        .order('published_at', { ascending: false })
        .limit(12);
      if (error) throw error;
      return data;
    },
  });
}
