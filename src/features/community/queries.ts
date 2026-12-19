/**
 * Data access for prayer, testimonies and events. Every read/write goes through
 * these hooks; row-level security decides what each caller may see or do.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { ensureCaptchaPass } from '@/lib/captcha';
import type { Database } from '@/integrations/supabase/types';
import type { EventListFilter } from './lib/schemas';
import { imageExtension } from './lib/schemas';
import { fetchPage } from './lib/page';
import { predictRegistrationStatus, type RegistrationCounts } from './lib/registration';

type Tables = Database['public']['Tables'];
type Views = Database['public']['Views'];

export type PrayerInsert = Pick<
  Tables['prayer_requests']['Insert'],
  'name' | 'email' | 'category' | 'request' | 'follow_up_permitted' | 'is_confidential' | 'privacy_consent'
>;
export type TestimonyInsert = Pick<
  Tables['testimonies']['Insert'],
  'submitter_name' | 'email' | 'title' | 'body' | 'video_url' | 'consent_to_publish' | 'name_display' | 'image_path'
>;
export type RegistrationInsert = Pick<
  Tables['event_registrations']['Insert'],
  'event_id' | 'full_name' | 'email' | 'phone' | 'attendees_count' | 'notes'
>;

export const EVENT_COLUMNS =
  'id, slug, title, event_type, status, summary, description, starts_at, ends_at, timezone, is_online, online_url, ' +
  'venue_name, address, city, country, poster_url, registration_url, registration_enabled, capacity, ' +
  'contact_name, contact_email, contact_phone, is_featured, is_placeholder';

export type PublicEvent = Pick<
  Tables['events']['Row'],
  | 'id'
  | 'slug'
  | 'title'
  | 'event_type'
  | 'status'
  | 'summary'
  | 'description'
  | 'starts_at'
  | 'ends_at'
  | 'timezone'
  | 'is_online'
  | 'online_url'
  | 'venue_name'
  | 'address'
  | 'city'
  | 'country'
  | 'poster_url'
  | 'registration_url'
  | 'registration_enabled'
  | 'capacity'
  | 'contact_name'
  | 'contact_email'
  | 'contact_phone'
  | 'is_featured'
  | 'is_placeholder'
>;

export type PublicTestimony = Views['public_testimonies']['Row'];

const keys = {
  events: (f: EventListFilter, pageSize: number) => ['community', 'events', f.when, f.type, f.page, pageSize] as const,
  event: (slug: string) => ['community', 'event', slug] as const,
  counts: (eventId: string) => ['community', 'event-counts', eventId] as const,
  testimonies: (page: number, pageSize: number) => ['community', 'testimonies', page, pageSize] as const,
  testimonyImage: (path: string) => ['community', 'testimony-image', path] as const,
  myPrayer: (uid: string) => ['community', 'my-prayer', uid] as const,
  myTestimonies: (uid: string) => ['community', 'my-testimonies', uid] as const,
  myRegistrations: (uid: string) => ['community', 'my-registrations', uid] as const,
};

/** PostgREST filter value, quoted so the timestamp's punctuation is never mis-parsed. */
function quoted(value: string) {
  return `"${value}"`;
}

// ─────────────────────────────────────────────────────────────── events

export function useEventsList(filter: EventListFilter, pageSize = 10) {
  return useQuery({
    queryKey: keys.events(filter, pageSize),
    placeholderData: keepPreviousData,
    queryFn: () => {
      const now = quoted(new Date().toISOString());
      const from = (filter.page - 1) * pageSize;
      // "Over" means its end has passed (or its start, when no end was given).
      const when =
        filter.when === 'upcoming'
          ? `ends_at.gte.${now},and(ends_at.is.null,starts_at.gte.${now})`
          : `ends_at.lt.${now},and(ends_at.is.null,starts_at.lt.${now})`;
      let rows = supabase.from('events').select(EVENT_COLUMNS).or(when);
      let total = supabase.from('events').select('id', { count: 'exact', head: true }).or(when);
      if (filter.type) {
        rows = rows.eq('event_type', filter.type);
        total = total.eq('event_type', filter.type);
      }
      return fetchPage(
        rows
          .order('starts_at', { ascending: filter.when === 'upcoming' })
          .order('id')
          .range(from, from + pageSize - 1)
          .returns<PublicEvent[]>(),
        total,
      );
    },
  });
}

export function useEvent(slug: string | undefined) {
  return useQuery({
    queryKey: keys.event(slug ?? ''),
    enabled: !!slug,
    queryFn: async () => {
      const { data, error } = await supabase.from('events').select(EVENT_COLUMNS).eq('slug', slug!).maybeSingle<PublicEvent>();
      if (error) throw error;
      return data;
    },
  });
}

export function useRegistrationCounts(eventId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: keys.counts(eventId ?? ''),
    enabled: !!eventId && enabled,
    queryFn: () => fetchRegistrationCounts(eventId!),
  });
}

async function fetchRegistrationCounts(eventId: string): Promise<RegistrationCounts | null> {
  const { data, error } = await supabase.rpc('get_event_registration_counts', { target_event_id: eventId });
  if (error) throw error;
  const row = data?.[0];
  if (!row) return null;
  return {
    registered_attendees: Number(row.registered_attendees),
    waitlisted_attendees: Number(row.waitlisted_attendees),
    capacity: row.capacity ?? null,
  };
}

export interface RegistrationResult {
  status: 'registered' | 'waitlisted';
  /** True when the status was read back from the database (members); false when predicted (guests). */
  confirmed: boolean;
}

export function useRegisterForEvent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      row,
      signedIn,
      captchaToken,
    }: {
      row: RegistrationInsert;
      signedIn: boolean;
      /** Turnstile token for this attempt, when the CAPTCHA is on (guests only). */
      captchaToken?: string;
    }): Promise<RegistrationResult> => {
      if (signedIn) {
        // Members can read their own registration back, so we report the stored status. No row comes back when the
        // address was already registered by someone else (the database accepts it silently so it cannot be used to
        // find out who is attending; the address's owner already has a confirmation email).
        const { data, error } = await supabase.from('event_registrations').insert(row).select('status').maybeSingle();
        if (error) throw error;
        if (!data) return { status: predictRegistrationStatus(null, row.attendees_count ?? 1), confirmed: false };
        return { status: data.status === 'waitlisted' ? 'waitlisted' : 'registered', confirmed: true };
      }
      // Guests cannot read rows back (SCHEMA.md §11): predict from fresh counts, then insert without .select().
      const counts = await fetchRegistrationCounts(row.event_id).catch(() => null);
      await ensureCaptchaPass(captchaToken, { form: 'event_registration', email: row.email, eventId: row.event_id });
      const { error } = await supabase.from('event_registrations').insert(row);
      if (error) throw error;
      return { status: predictRegistrationStatus(counts, row.attendees_count ?? 1), confirmed: false };
    },
    onSuccess: (_r, { row }) => {
      void qc.invalidateQueries({ queryKey: keys.counts(row.event_id) });
      void qc.invalidateQueries({ queryKey: ['community', 'my-registrations'] });
    },
  });
}

// ─────────────────────────────────────────────────────────────── prayer

export function useSubmitPrayerRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ captchaToken, ...row }: PrayerInsert & { captchaToken?: string }) => {
      await ensureCaptchaPass(captchaToken, { form: 'prayer_request', email: row.email, body: row.request });
      // Anonymous insert: never .select() — anon has no read access (and must not have any).
      const { error } = await supabase.from('prayer_requests').insert(row);
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['community', 'my-prayer'] }),
  });
}

export type MyPrayerRequest = Pick<
  Tables['prayer_requests']['Row'],
  'id' | 'category' | 'request' | 'status' | 'is_confidential' | 'follow_up_permitted' | 'created_at' | 'updated_at'
>;

export function useMyPrayerRequests(userId: string | undefined) {
  return useQuery({
    queryKey: keys.myPrayer(userId ?? ''),
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('prayer_requests')
        .select('id, category, request, status, is_confidential, follow_up_permitted, created_at, updated_at')
        .eq('user_id', userId!)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data as MyPrayerRequest[];
    },
  });
}

export function useWithdrawPrayerRequest(userId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error, count } = await supabase.from('prayer_requests').delete({ count: 'exact' }).eq('id', id);
      if (error) throw error;
      if (count === 0) throw new Error('This prayer request could not be withdrawn. It may already have been removed.');
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: keys.myPrayer(userId ?? '') }),
  });
}

// ─────────────────────────────────────────────────────────────── testimonies

export function usePublicTestimonies(page: number, pageSize: number) {
  return useQuery({
    queryKey: keys.testimonies(page, pageSize),
    placeholderData: keepPreviousData,
    queryFn: () => {
      const from = (page - 1) * pageSize;
      return fetchPage(
        supabase
          .from('public_testimonies')
          .select('id, display_name, title, body, image_path, video_url, is_featured, published_at')
          .order('is_featured', { ascending: false })
          .order('published_at', { ascending: false })
          .order('id')
          .range(from, from + pageSize - 1),
        supabase.from('public_testimonies').select('id', { count: 'exact', head: true }),
      );
    },
  });
}

/** Short-lived signed URL for a private testimony image the caller is allowed to see. */
export function useTestimonyImageUrl(path: string | null | undefined) {
  return useQuery({
    queryKey: keys.testimonyImage(path ?? ''),
    enabled: !!path,
    staleTime: 50 * 60_000, // URLs live for an hour
    retry: 1,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from('testimony-images').createSignedUrl(path!, 3600);
      if (error) throw error;
      return data.signedUrl;
    },
  });
}

export function useSubmitTestimony() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      row,
      image,
      userId,
      captchaToken,
    }: {
      row: Omit<TestimonyInsert, 'image_path'>;
      image: File | null;
      userId: string | null;
      /** Turnstile token for this attempt, when the CAPTCHA is on (guests only). */
      captchaToken?: string;
    }) => {
      let imagePath: string | null = null;
      if (image) {
        // Uploads need an account (bucket policy: own folder <uid>/…). The form only offers it when signed in.
        if (!userId) throw new Error('Sign in to add a photo to your testimony.');
        imagePath = `${userId}/${crypto.randomUUID()}.${imageExtension(image.type)}`;
        const { error: uploadError } = await supabase.storage
          .from('testimony-images')
          .upload(imagePath, image, { contentType: image.type, upsert: false, cacheControl: '3600' });
        if (uploadError) {
          throw Object.assign(new Error('Your photo could not be uploaded. Try a different photo, or send your testimony without one.'), {
            code: 'upload',
          });
        }
      }
      await ensureCaptchaPass(captchaToken, { form: 'testimony', email: row.email, body: row.body });
      const { error } = await supabase.from('testimonies').insert({ ...row, image_path: imagePath });
      if (error) {
        // Do not leave an orphaned upload behind.
        if (imagePath) await supabase.storage.from('testimony-images').remove([imagePath]);
        throw error;
      }
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['community', 'my-testimonies'] }),
  });
}

export type MyTestimony = Pick<
  Tables['testimonies']['Row'],
  | 'id'
  | 'title'
  | 'body'
  | 'status'
  | 'review_note'
  | 'consent_to_publish'
  | 'name_display'
  | 'image_path'
  | 'video_url'
  | 'published_at'
  | 'created_at'
>;

export function useMyTestimonies(userId: string | undefined) {
  return useQuery({
    queryKey: keys.myTestimonies(userId ?? ''),
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('testimonies')
        .select('id, title, body, status, review_note, consent_to_publish, name_display, image_path, video_url, published_at, created_at')
        .eq('user_id', userId!)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data as MyTestimony[];
    },
  });
}

export function useWithdrawTestimony(userId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (t: Pick<MyTestimony, 'id' | 'image_path'>) => {
      const { error, count } = await supabase.from('testimonies').delete({ count: 'exact' }).eq('id', t.id);
      if (error) throw error;
      if (count === 0) throw new Error('This testimony could not be withdrawn. It may already have been removed.');
      // Best effort: the row is gone, so the photo is no longer reachable publicly either way.
      if (t.image_path) await supabase.storage.from('testimony-images').remove([t.image_path]);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.myTestimonies(userId ?? '') });
      void qc.invalidateQueries({ queryKey: ['community', 'testimonies'] });
    },
  });
}

// ─────────────────────────────────────────────────────────────── my event registrations

export type MyRegistration = Pick<
  Tables['event_registrations']['Row'],
  'id' | 'status' | 'attendees_count' | 'full_name' | 'email' | 'created_at' | 'cancelled_at'
> & {
  event: Pick<
    PublicEvent,
    'id' | 'slug' | 'title' | 'event_type' | 'status' | 'starts_at' | 'ends_at' | 'timezone' | 'is_online' | 'online_url' | 'venue_name' | 'address' | 'city' | 'country'
  > | null;
};

export function useMyRegistrations(userId: string | undefined) {
  return useQuery({
    queryKey: keys.myRegistrations(userId ?? ''),
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('event_registrations')
        .select(
          'id, status, attendees_count, full_name, email, created_at, cancelled_at, ' +
            'event:events(id, slug, title, event_type, status, starts_at, ends_at, timezone, is_online, online_url, venue_name, address, city, country)',
        )
        .eq('user_id', userId!)
        .order('created_at', { ascending: false })
        .returns<MyRegistration[]>();
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useCancelRegistration(userId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (reg: { id: string; eventId: string | null }) => {
      const { data, error } = await supabase
        .from('event_registrations')
        .update({ status: 'cancelled' })
        .eq('id', reg.id)
        .select('id');
      if (error) throw error;
      if (!data || data.length === 0) throw new Error('This registration could not be cancelled. Refresh the page and try again.');
    },
    onSuccess: (_d, reg) => {
      void qc.invalidateQueries({ queryKey: keys.myRegistrations(userId ?? '') });
      if (reg.eventId) void qc.invalidateQueries({ queryKey: keys.counts(reg.eventId) });
    },
  });
}
