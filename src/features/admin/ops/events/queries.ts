import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { Database } from '@/integrations/supabase/types';
import { fetchAllRows, OPS } from '../shared/data';
import { ilikeAny, pageRange, PAGE_SIZE } from '../shared/logic';

type Tables = Database['public']['Tables'];
export type EventRow = Omit<Tables['events']['Row'], 'created_by'>;
export type EventInsert = Tables['events']['Insert'];
export type Registration = Tables['event_registrations']['Row'];
export type EventStatus = Database['public']['Enums']['event_status'];
export type EventType = Database['public']['Enums']['event_type'];
export type RegistrationStatus = Database['public']['Enums']['registration_status'];

export type EventWhen = 'upcoming' | 'past' | 'all';

export interface EventFilters {
  search: string;
  status: EventStatus | '';
  type: EventType | '';
  when: EventWhen;
  page: number;
}

const EVENT_COLUMNS =
  'id, slug, title, event_type, status, summary, description, starts_at, ends_at, timezone, is_online, online_url, venue_name, address, city, country, poster_url, registration_url, registration_enabled, capacity, contact_name, contact_email, contact_phone, is_featured, is_placeholder, created_at, updated_at';

const keys = {
  events: [OPS, 'events'] as const,
  registrations: [OPS, 'event-registrations'] as const,
};

export function useEvents(f: EventFilters) {
  return useQuery({
    queryKey: [...keys.events, f],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const [from, to] = pageRange(f.page);
      const now = new Date().toISOString();
      let q = supabase.from('events').select(EVENT_COLUMNS, { count: 'exact' });
      if (f.status) q = q.eq('status', f.status);
      if (f.type) q = q.eq('event_type', f.type);
      // An event is "upcoming" until it ends (or, without an end time, until it starts).
      if (f.when === 'upcoming') q = q.or(`ends_at.gte.${now},and(ends_at.is.null,starts_at.gte.${now})`);
      if (f.when === 'past') q = q.or(`ends_at.lt.${now},and(ends_at.is.null,starts_at.lt.${now})`);
      const or = ilikeAny(['title', 'venue_name', 'city', 'slug'], f.search);
      if (or) q = q.or(or);
      const { data, error, count } = await q.order('starts_at', { ascending: f.when === 'upcoming' }).range(from, to);
      if (error) throw error;
      return { rows: (data ?? []) as EventRow[], total: count ?? 0, pageSize: PAGE_SIZE };
    },
  });
}

export function useSaveEvent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, values }: { id?: string; values: EventInsert }) => {
      const q = id ? supabase.from('events').update(values).eq('id', id) : supabase.from('events').insert(values);
      const { data, error } = await q.select(EVENT_COLUMNS).single();
      if (error) throw error;
      return data as EventRow;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.events }),
  });
}

export function useDeleteEvent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error, count } = await supabase.from('events').delete({ count: 'exact' }).eq('id', id);
      if (error) throw error;
      if (count === 0) throw new Error('The event was not deleted. It may already have been removed.');
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.events }),
  });
}

export function useRegistrationCounts(eventId: string | null) {
  return useQuery({
    queryKey: [...keys.registrations, 'counts', eventId],
    enabled: !!eventId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_event_registration_counts', { target_event_id: eventId! }).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}

export interface RegistrationFilters {
  eventId: string;
  status: RegistrationStatus | '';
  search: string;
  page: number;
}

function registrationQuery(f: Omit<RegistrationFilters, 'page'>) {
  let q = supabase.from('event_registrations').select('*', { count: 'exact' }).eq('event_id', f.eventId);
  if (f.status) q = q.eq('status', f.status);
  const or = ilikeAny(['full_name', 'email', 'phone'], f.search);
  if (or) q = q.or(or);
  return q.order('created_at', { ascending: true }).order('id');
}

export function useRegistrations(f: RegistrationFilters) {
  return useQuery({
    queryKey: [...keys.registrations, f],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const [from, to] = pageRange(f.page);
      const { data, error, count } = await registrationQuery(f).range(from, to);
      if (error) throw error;
      return { rows: data ?? [], total: count ?? 0 };
    },
  });
}

export function fetchAllRegistrations(f: Omit<RegistrationFilters, 'page'>) {
  return fetchAllRows<Registration>((from, to) => registrationQuery(f).range(from, to));
}

export function useSetRegistrationStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, status }: { id: string; status: RegistrationStatus }) => {
      const { error } = await supabase.from('event_registrations').update({ status }).eq('id', id).select('id').single();
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.registrations }),
  });
}
