import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import type { Database } from '@/integrations/supabase/types';
import type { PreferencesValues, ProfileOutput } from './lib/schemas';

type Tables = Database['public']['Tables'];
export type Announcement = Tables['announcements']['Row'];
export type MemberResource = Tables['member_resources']['Row'];

/**
 * Every query here filters to the signed-in member's own rows explicitly. RLS already limits
 * members to their own rows, but staff can read everyone's (prayer, testimonies, giving…),
 * and a staff member's dashboard must still show only their own.
 */
export const memberKeys = {
  all: ['member'] as const,
  privacyVersion: ['member', 'privacy-version'] as const,
  saved: (uid: string) => ['member', uid, 'saved-summary'] as const,
  prayer: (uid: string) => ['member', uid, 'prayer-summary'] as const,
  testimonies: (uid: string) => ['member', uid, 'testimony-summary'] as const,
  registrations: (uid: string) => ['member', uid, 'registrations-summary'] as const,
  upcomingEvents: ['member', 'upcoming-events'] as const,
  partnership: (uid: string) => ['member', uid, 'partnership-summary'] as const,
  announcements: (uid: string, page: number, pageSize: number) => ['member', uid, 'announcements', page, pageSize] as const,
  resources: (uid: string) => ['member', uid, 'resources'] as const,
};

function useUid() {
  const { user } = useAuth();
  return user?.id ?? null;
}

// ─── Privacy policy version (recorded on the profile at sign-up) ─────────────────────────
/**
 * The version string staff set on `policies.privacy`. While none is set, the date the policy
 * text was last saved identifies which revision the person agreed to.
 */
export function usePrivacyPolicyVersion() {
  return useQuery({
    queryKey: memberKeys.privacyVersion,
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('site_content')
        .select('value, updated_at')
        .eq('key', 'policies.privacy')
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const value = data.value as Record<string, unknown> | null;
      const v = value && typeof value.version === 'string' && value.version.trim() ? value.version.trim() : null;
      return v ?? `revised-${data.updated_at.slice(0, 10)}`;
    },
  });
}

// ─── Profile and settings mutations ──────────────────────────────────────────────────────
export function useUpdateProfile() {
  const qc = useQueryClient();
  const uid = useUid();
  return useMutation({
    mutationFn: async (v: ProfileOutput) => {
      if (!uid) throw new Error('Please sign in again.');
      const row = { first_name: v.first_name, last_name: v.last_name, country: v.country, phone: v.phone || null };
      const { data, error } = await supabase.from('profiles').update(row).eq('id', uid).select('id');
      if (error) throw error;
      if (data.length === 0) {
        // The profile row is normally created at sign-up. If it is missing, create it (allowed by RLS).
        const { error: insertError } = await supabase.from('profiles').insert({ id: uid, ...row });
        if (insertError) throw insertError;
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['profile', uid] }),
  });
}

export function useUpdatePreferences() {
  const qc = useQueryClient();
  const uid = useUid();
  return useMutation({
    mutationFn: async (v: PreferencesValues) => {
      if (!uid) throw new Error('Please sign in again.');
      const { data, error } = await supabase.from('profiles').update(v).eq('id', uid).select('id');
      if (error) throw error;
      if (data.length === 0) {
        const { error: insertError } = await supabase.from('profiles').insert({ id: uid, ...v });
        if (insertError) throw insertError;
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['profile', uid] }),
  });
}

export function useRequestDeletion() {
  const qc = useQueryClient();
  const uid = useUid();
  return useMutation({
    mutationFn: async (reason: string) => {
      const { data, error } = await supabase.rpc('request_account_deletion', reason ? { reason } : {});
      if (error) throw error;
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['profile', uid] }),
  });
}

export function useCancelDeletion() {
  const qc = useQueryClient();
  const uid = useUid();
  return useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('cancel_account_deletion');
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['profile', uid] }),
  });
}

// ─── Dashboard summaries (read-only) ─────────────────────────────────────────────────────
const SUMMARY_LIMIT = 3;

export function useSavedSummary() {
  const uid = useUid();
  return useQuery({
    queryKey: memberKeys.saved(uid ?? ''),
    enabled: !!uid,
    queryFn: async () => {
      const { data, error, count } = await supabase
        .from('video_favourites')
        // !inner: favourites whose video this member can no longer see (unpublished, or moved to a
        // partners-only audience) are left out by the server, so the limit and the count both
        // apply to the same, visible set.
        .select('created_at, video:videos!inner(id, slug, title, thumbnail_url, youtube_video_id, published_at)', { count: 'exact' })
        .eq('user_id', uid!)
        .order('created_at', { ascending: false })
        .limit(SUMMARY_LIMIT);
      if (error) throw error;
      const items = data.flatMap((r) => (r.video ? [{ savedAt: r.created_at, ...r.video }] : []));
      return { items, total: count ?? items.length };
    },
  });
}

export function usePrayerSummary() {
  const uid = useUid();
  return useQuery({
    queryKey: memberKeys.prayer(uid ?? ''),
    enabled: !!uid,
    queryFn: async () => {
      const { data, error, count } = await supabase
        .from('prayer_requests')
        .select('id, category, status, created_at', { count: 'exact' })
        .eq('user_id', uid!)
        .order('created_at', { ascending: false })
        .limit(SUMMARY_LIMIT);
      if (error) throw error;
      return { items: data, total: count ?? data.length };
    },
  });
}

export function useTestimonySummary() {
  const uid = useUid();
  return useQuery({
    queryKey: memberKeys.testimonies(uid ?? ''),
    enabled: !!uid,
    queryFn: async () => {
      const { data, error, count } = await supabase
        .from('testimonies')
        .select('id, title, status, created_at', { count: 'exact' })
        .eq('user_id', uid!)
        .order('created_at', { ascending: false })
        .limit(SUMMARY_LIMIT);
      if (error) throw error;
      return { items: data, total: count ?? data.length };
    },
  });
}

/**
 * Events the member is registered for (not cancelled) that have not finished yet, soonest first.
 * "Finished" follows the database's rule: coalesce(ends_at, starts_at) < now(), so an event that
 * is already under way stays listed until it ends. Queried from `events` so that the server
 * orders and limits by the event's own start time.
 */
export function useRegistrationsSummary() {
  const uid = useUid();
  return useQuery({
    queryKey: memberKeys.registrations(uid ?? ''),
    enabled: !!uid,
    queryFn: async () => {
      const nowIso = new Date().toISOString();
      const { data, error } = await supabase
        .from('events')
        .select(
          'id, slug, title, starts_at, ends_at, timezone, status, is_online, venue_name, city, event_registrations!inner(id, status, attendees_count)',
        )
        .eq('event_registrations.user_id', uid!)
        .neq('event_registrations.status', 'cancelled')
        .or(`ends_at.gte.${nowIso},and(ends_at.is.null,starts_at.gte.${nowIso})`)
        .order('starts_at', { ascending: true })
        .limit(SUMMARY_LIMIT);
      if (error) throw error;
      const items = data.flatMap(({ event_registrations: regs, ...event }) => {
        const reg = regs[0];
        return reg ? [{ ...reg, event }] : [];
      });
      return { items };
    },
  });
}

export function useUpcomingEvents() {
  return useQuery({
    queryKey: memberKeys.upcomingEvents,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('events')
        .select('id, slug, title, starts_at, timezone, status, is_online, venue_name, city')
        .in('status', ['published', 'postponed'])
        .gte('starts_at', new Date().toISOString())
        .order('starts_at', { ascending: true })
        .limit(SUMMARY_LIMIT);
      if (error) throw error;
      return data;
    },
  });
}

export function usePartnershipSummary() {
  const uid = useUid();
  return useQuery({
    queryKey: memberKeys.partnership(uid ?? ''),
    enabled: !!uid,
    queryFn: async () => {
      const [partner, subs, gifts] = await Promise.all([
        supabase
          .from('partners')
          .select('id, status, started_at, partnership_category:partnership_categories(name)')
          .eq('user_id', uid!)
          .maybeSingle(),
        supabase
          .from('subscriptions')
          .select('id, amount_cents, currency, frequency, status, next_billing_date, cancel_requested_at')
          .eq('user_id', uid!)
          .in('status', ['active', 'past_due', 'paused', 'pending'])
          .order('created_at', { ascending: false }),
        supabase
          .from('donations')
          .select('id, amount_cents, currency, frequency, status, created_at, paid_at, receipt_number')
          .eq('user_id', uid!)
          .in('status', ['paid', 'refunded'])
          .order('created_at', { ascending: false })
          .limit(SUMMARY_LIMIT),
      ]);
      if (partner.error) throw partner.error;
      if (subs.error) throw subs.error;
      if (gifts.error) throw gifts.error;
      return { partner: partner.data, subscriptions: subs.data, donations: gifts.data };
    },
  });
}

// ─── Announcements and resources ─────────────────────────────────────────────────────────
/**
 * Published announcements this member's audience can see. RLS already applies the audience
 * rule (public / members / partners); the published + date filters are repeated here because
 * content managers can read drafts through RLS and must not see them in the member area.
 */
export function useAnnouncements(page = 1, pageSize = 10) {
  const uid = useUid();
  return useQuery({
    queryKey: memberKeys.announcements(uid ?? '', page, pageSize),
    enabled: !!uid,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const nowIso = new Date().toISOString();
      const from = (page - 1) * pageSize;
      const { data, error, count } = await supabase
        .from('announcements')
        .select('id, title, body, audience, is_pinned, published_at, expires_at', { count: 'exact' })
        .eq('is_published', true)
        .lte('published_at', nowIso)
        .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
        .order('is_pinned', { ascending: false })
        .order('published_at', { ascending: false })
        .range(from, from + pageSize - 1);
      if (error) throw error;
      return { items: data, total: count ?? data.length };
    },
  });
}

export function useResources() {
  const uid = useUid();
  return useQuery({
    queryKey: memberKeys.resources(uid ?? ''),
    enabled: !!uid,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('member_resources')
        .select('id, title, description, resource_type, url, storage_path, audience, sort_order, created_at')
        .eq('is_published', true)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data;
    },
  });
}

/** A short-lived link to a private resource file. RLS on storage checks the audience again. */
export async function openResourceFile(storagePath: string) {
  const { data, error } = await supabase.storage.from('member-resources').createSignedUrl(storagePath, 300);
  if (error) throw error;
  return data.signedUrl;
}
