import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { Database } from '@/integrations/supabase/types';
import { OPS } from '../shared/data';
import { ilikeAny, pageRange, PAGE_SIZE } from '../shared/logic';

type Tables = Database['public']['Tables'];
export type PrayerRequest = Tables['prayer_requests']['Row'];
export type PrayerNote = Tables['prayer_request_notes']['Row'];
export type PrayerStatus = Database['public']['Enums']['prayer_status'];
export type PrayerCategory = Database['public']['Enums']['prayer_category'];

export interface PrayerFilters {
  status: PrayerStatus | 'open' | '';
  category: PrayerCategory | '';
  assignment: '' | 'mine' | 'unassigned';
  confidential: '' | 'only' | 'exclude';
  search: string;
  page: number;
  userId: string;
}

const keys = {
  list: [OPS, 'prayer'] as const,
  notes: [OPS, 'prayer-notes'] as const,
  people: [OPS, 'people'] as const,
};

/**
 * Row-level security returns only what the caller may see: the prayer team never
 * receives confidential requests, whatever filter is sent.
 */
export function usePrayerRequests(f: PrayerFilters) {
  return useQuery({
    queryKey: [...keys.list, f],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const [from, to] = pageRange(f.page);
      let q = supabase.from('prayer_requests').select('*', { count: 'exact' });
      if (f.status === 'open') q = q.in('status', ['pending', 'praying']);
      else if (f.status) q = q.eq('status', f.status);
      if (f.category) q = q.eq('category', f.category);
      if (f.assignment === 'mine') q = q.eq('assigned_to', f.userId);
      if (f.assignment === 'unassigned') q = q.is('assigned_to', null);
      if (f.confidential === 'only') q = q.eq('is_confidential', true);
      if (f.confidential === 'exclude') q = q.eq('is_confidential', false);
      const or = ilikeAny(['request', 'name'], f.search);
      if (or) q = q.or(or);
      const { data, error, count } = await q.order('created_at', { ascending: false }).order('id').range(from, to);
      if (error) throw error;
      return { rows: data ?? [], total: count ?? 0, pageSize: PAGE_SIZE };
    },
  });
}

export function useUpdatePrayerRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Pick<Tables['prayer_requests']['Update'], 'status' | 'assigned_to' | 'is_confidential'> }) => {
      const { data, error } = await supabase.from('prayer_requests').update(patch).eq('id', id).select('*').maybeSingle();
      if (error) throw error;
      // Made confidential by leadership while a team member had it open: it is no longer visible to them.
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.list }),
  });
}

export function useDeletePrayerRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error, count } = await supabase.from('prayer_requests').delete({ count: 'exact' }).eq('id', id);
      if (error) throw error;
      if (count === 0) throw new Error('The request was not deleted. Only ministry leadership can delete prayer requests.');
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.list }),
  });
}

export function usePrayerNotes(requestId: string | null) {
  return useQuery({
    queryKey: [...keys.notes, requestId],
    enabled: !!requestId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('prayer_request_notes')
        .select('*')
        .eq('prayer_request_id', requestId!)
        .order('created_at', { ascending: true });
      if (error) throw error;
      return data;
    },
  });
}

export function useAddPrayerNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ requestId, note }: { requestId: string; note: string }) => {
      const { error } = await supabase.from('prayer_request_notes').insert({ prayer_request_id: requestId, note }).select('id').single();
      if (error) throw error;
    },
    onSuccess: (_d, v) => qc.invalidateQueries({ queryKey: [...keys.notes, v.requestId] }),
  });
}

export function useDeletePrayerNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id }: { id: string; requestId: string }) => {
      const { error, count } = await supabase.from('prayer_request_notes').delete({ count: 'exact' }).eq('id', id);
      if (error) throw error;
      if (count === 0) throw new Error('This note was not deleted. You can delete only your own notes.');
    },
    onSuccess: (_d, v) => qc.invalidateQueries({ queryKey: [...keys.notes, v.requestId] }),
  });
}

/**
 * Names for staff user ids. Profiles are readable only by roles that manage members
 * (leadership); for everyone else this returns what RLS allows (their own profile),
 * and the screen falls back to "another team member".
 */
export function useStaffNames(ids: (string | null | undefined)[]) {
  const unique = Array.from(new Set(ids.filter((x): x is string => !!x))).sort();
  return useQuery({
    queryKey: [...keys.people, unique],
    enabled: unique.length > 0,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('profiles').select('id, first_name, last_name, email').in('id', unique);
      if (error) throw error;
      const map = new Map<string, string>();
      for (const p of data ?? []) map.set(p.id, [p.first_name, p.last_name].filter(Boolean).join(' ') || p.email || 'Staff member');
      return map;
    },
  });
}
