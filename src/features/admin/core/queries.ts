/**
 * Data access for the admin core screens. Every query relies on row-level security: the UI hides
 * what a role cannot use, but whatever the database refuses surfaces here as an error or no rows.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { Database } from '@/integrations/supabase/types';
import { SITE_CONTENT_QUERY_KEY } from '@/lib/content';
import type { AppRole } from '@/lib/auth';
import { isUuid, PAGE_SIZE, pageRange, safeFileName, searchFilter } from './lib';

type Tables = Database['public']['Tables'];
type Enums = Database['public']['Enums'];
export type ProfileRow = Tables['profiles']['Row'];
export type AnnouncementRow = Tables['announcements']['Row'];
export type ResourceRow = Tables['member_resources']['Row'];
export type SubscriberRow = Tables['newsletter_subscribers']['Row'];
export type ContactRow = Tables['contact_submissions']['Row'];
export type AuditRow = Tables['audit_log']['Row'];
export type Audience = Enums['content_audience'];
export type ContactStatus = Enums['contact_status'];
export type ResourceType = Enums['resource_type'];

export interface Paged<T> {
  rows: T[];
  total: number;
}

/** Throw `{ code: '42501' }`-shaped errors through untouched so the UI can explain them. */
function check<T>(res: { data: T | null; error: unknown }): T {
  if (res.error) throw res.error;
  if (res.data === null) throw new Error('The server returned no data.');
  return res.data;
}

/** Like check, for single-row reads where "no row" is a valid answer. */
function checkMaybe<T>(res: { data: T | null; error: unknown }): T | null {
  if (res.error) throw res.error;
  return res.data;
}

// ═══════════════════════════════════════════════════════════════ overview

/** The stats RPCs return null for any figure the caller's role does not cover. */
export interface Overview {
  total_members: number | null;
  new_members: number | null;
  members_pending_deletion: number | null;
  upcoming_events: number | null;
  new_event_registrations: number | null;
  new_prayer_requests: number | null;
  pending_testimonies: number | null;
  new_contact_submissions: number | null;
  newsletter_subscribers: number | null;
  published_videos: number | null;
}

export function useAdminOverview(since: string) {
  return useQuery({
    queryKey: ['admin', 'overview', since],
    queryFn: async () => {
      const res = await supabase.rpc('get_admin_overview', { since }).single();
      return check(res) as unknown as Overview;
    },
  });
}

export function useFinanceSummary(start: string, end: string, enabled: boolean) {
  return useQuery({
    queryKey: ['admin', 'finance-summary', start, end],
    enabled,
    queryFn: async () => check(await supabase.rpc('get_finance_summary', { period_start: start, period_end: end })),
  });
}

export type PartnerStats = Database['public']['Functions']['get_partner_stats']['Returns'][number];

export function usePartnerStats(enabled: boolean) {
  return useQuery({
    queryKey: ['admin', 'partner-stats'],
    enabled,
    queryFn: async () => check(await supabase.rpc('get_partner_stats').single()) as unknown as PartnerStats,
  });
}

export function useContributionsByCategory(start: string, end: string, enabled: boolean) {
  return useQuery({
    queryKey: ['admin', 'contributions-by-category', start, end],
    enabled,
    queryFn: async () => check(await supabase.rpc('get_contributions_by_category', { period_start: start, period_end: end })),
  });
}

export function useRecentActivity(limit = 15) {
  return useQuery({
    queryKey: ['admin', 'activity', limit],
    queryFn: async () => {
      const rows = check(await supabase.from('audit_log').select('*').order('occurred_at', { ascending: false }).limit(limit));
      // Names for the people involved, as far as this role may read profiles (RLS filters the rest).
      const ids = [...new Set(rows.map((r) => r.actor_id).filter((v): v is string => !!v))];
      const names = new Map<string, string>();
      if (ids.length) {
        const { data } = await supabase.from('profiles').select('id, first_name, last_name, email').in('id', ids);
        for (const p of data ?? []) {
          const n = [p.first_name, p.last_name].filter(Boolean).join(' ').trim() || p.email || '';
          if (n) names.set(p.id, n);
        }
      }
      return { rows, names };
    },
  });
}

// ═══════════════════════════════════════════════════════════════ site content

export interface SiteContentRow {
  key: string;
  value: unknown;
  updated_at: string;
  is_placeholder: boolean;
}

export const ADMIN_CONTENT_KEY = ['admin', 'site-content'] as const;

export function useSiteContentRows() {
  return useQuery({
    queryKey: ADMIN_CONTENT_KEY,
    queryFn: async () => {
      const rows = check(await supabase.from('site_content').select('key, value, updated_at, is_placeholder'));
      return new Map<string, SiteContentRow>(rows.map((r) => [r.key, r]));
    },
  });
}

/** Thrown when somebody else saved the same block after this editor loaded it. */
export class ContentConflictError extends Error {
  constructor() {
    super('Someone else saved this section while you were editing it. Reload it to see their version, then make your changes again.');
  }
}

export function useSaveContentBlock() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      key: string;
      value: Record<string, unknown>;
      isPlaceholder: boolean;
      description: string;
      /** updated_at of the row this editor loaded; null when the row did not exist yet. */
      loadedUpdatedAt: string | null;
    }) => {
      const value = input.value as Database['public']['Tables']['site_content']['Insert']['value'];
      if (input.loadedUpdatedAt) {
        const res = await supabase
          .from('site_content')
          .update({ value, is_placeholder: input.isPlaceholder })
          .eq('key', input.key)
          .eq('updated_at', input.loadedUpdatedAt)
          .select('updated_at');
        const rows = check(res);
        if (!rows[0]) throw new ContentConflictError();
        return rows[0].updated_at;
      }
      const res = await supabase
        .from('site_content')
        .insert({ key: input.key, value, is_placeholder: input.isPlaceholder, description: input.description.slice(0, 500) })
        .select('updated_at')
        .single();
      if (res.error && (res.error as { code?: string }).code === '23505') throw new ContentConflictError();
      return check(res).updated_at;
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ADMIN_CONTENT_KEY });
      void qc.invalidateQueries({ queryKey: SITE_CONTENT_QUERY_KEY });
    },
  });
}

/** Upload an image to the public-media bucket and return its public URL. */
export async function uploadPublicImage(path: string, file: File): Promise<string> {
  const { error } = await supabase.storage.from('public-media').upload(path, file, {
    contentType: file.type,
    cacheControl: '31536000',
    upsert: false,
  });
  if (error) throw error;
  return supabase.storage.from('public-media').getPublicUrl(path).data.publicUrl;
}

export function storagePublicBase(): string {
  // e.g. https://<ref>.supabase.co/storage/v1/object/public/
  return supabase.storage.from('public-media').getPublicUrl('x').data.publicUrl.replace(/public-media\/x$/, '');
}

// ═══════════════════════════════════════════════════════════════ members

export type MemberFilter = 'all' | 'deletion';
const MEMBER_LIST_COLUMNS = 'id, email, first_name, last_name, country, created_at, deletion_requested_at';
const MEMBER_SEARCH = ['email', 'first_name', 'last_name'];

function membersQuery(columns: string, filter: MemberFilter, search: string) {
  let q = supabase.from('profiles').select(columns, { count: 'exact' });
  if (filter === 'deletion') q = q.not('deletion_requested_at', 'is', null);
  const f = searchFilter(MEMBER_SEARCH, search);
  if (f) q = q.or(f);
  return q;
}

export type MemberListRow = Pick<ProfileRow, 'id' | 'email' | 'first_name' | 'last_name' | 'country' | 'created_at' | 'deletion_requested_at'>;

export function useMembers(page: number, filter: MemberFilter, search: string) {
  return useQuery({
    queryKey: ['admin', 'members', { page, filter, search }],
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<Paged<MemberListRow>> => {
      const [from, to] = pageRange(page);
      const order = filter === 'deletion' ? 'deletion_requested_at' : 'created_at';
      const res = await membersQuery(MEMBER_LIST_COLUMNS, filter, search)
        .order(order, { ascending: filter === 'deletion' })
        .range(from, to);
      if (res.error) throw res.error;
      return { rows: (res.data ?? []) as unknown as MemberListRow[], total: res.count ?? 0 };
    },
  });
}

/** Every matching member, fetched in pages of 1000, for a CSV export (capped at 50 000 rows). */
export async function fetchMembersForExport(filter: MemberFilter, search: string): Promise<ProfileRow[]> {
  const out: ProfileRow[] = [];
  for (let from = 0; from < 50_000; from += 1000) {
    const res = await membersQuery('*', filter, search).order('created_at', { ascending: false }).range(from, from + 999);
    if (res.error) throw res.error;
    const batch = (res.data ?? []) as unknown as ProfileRow[];
    out.push(...batch);
    if (batch.length < 1000) break;
  }
  return out;
}

export function useMember(id: string | null) {
  return useQuery({
    queryKey: ['admin', 'member', id],
    enabled: !!id,
    queryFn: async () => {
      // A malformed id (hand-edited URL) is "not found", not a failed request: never send it to PostgREST (22P02).
      if (!isUuid(id)) return { profile: null, newsletter: null };
      const profile = checkMaybe<ProfileRow>(await supabase.from('profiles').select('*').eq('id', id!).maybeSingle());
      let newsletter: Pick<SubscriberRow, 'status' | 'created_at' | 'unsubscribed_at'> | null = null;
      if (profile?.email) {
        const { data } = await supabase
          .from('newsletter_subscribers')
          .select('status, created_at, unsubscribed_at')
          .eq('email', profile.email)
          .maybeSingle();
        newsletter = data ?? null;
      }
      return { profile, newsletter };
    },
  });
}

/** Deletes the member's sign-in account through the admin-delete-member edge function. */
export function useDeleteMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { userId: string; confirmEmail: string }) => {
      const { data, error } = await supabase.functions.invoke('admin-delete-member', {
        body: { user_id: input.userId, confirm_email: input.confirmEmail },
      });
      if (error) {
        // FunctionsHttpError carries the Response; surface the function's own message.
        const ctx = (error as { context?: Response }).context;
        if (ctx && typeof ctx.json === 'function') {
          const body = (await ctx.json().catch(() => null)) as { error?: string } | null;
          if (body?.error) throw new Error(body.error);
        }
        throw error;
      }
      return data as { deleted: boolean };
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'members'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'overview'] });
    },
  });
}

// ═══════════════════════════════════════════════════════════════ roles

export interface StaffMember {
  userId: string;
  name: string;
  email: string | null;
  roles: { id: string; role: AppRole; created_at: string }[];
}

export function useStaff() {
  return useQuery({
    queryKey: ['admin', 'staff'],
    queryFn: async (): Promise<StaffMember[]> => {
      const roles = check(
        await supabase.from('user_roles').select('id, user_id, role, created_at').order('created_at', { ascending: true }).limit(1000),
      );
      const ids = [...new Set(roles.map((r) => r.user_id))];
      const profiles = ids.length
        ? check(await supabase.from('profiles').select('id, email, first_name, last_name').in('id', ids))
        : [];
      const byId = new Map(profiles.map((p) => [p.id, p]));
      const staff = new Map<string, StaffMember>();
      for (const r of roles) {
        const p = byId.get(r.user_id);
        const s =
          staff.get(r.user_id) ??
          {
            userId: r.user_id,
            name: [p?.first_name, p?.last_name].filter(Boolean).join(' ').trim(),
            email: p?.email ?? null,
            roles: [],
          };
        s.roles.push({ id: r.id, role: r.role, created_at: r.created_at });
        staff.set(r.user_id, s);
      }
      return [...staff.values()].sort((a, b) => (a.name || a.email || '').localeCompare(b.name || b.email || ''));
    },
  });
}

export async function findMemberByEmail(email: string) {
  const res = await supabase
    .from('profiles')
    .select('id, email, first_name, last_name')
    .eq('email', email.trim().toLowerCase())
    .maybeSingle();
  return checkMaybe(res);
}

export function useGrantRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { userId: string; role: AppRole }) => {
      const res = await supabase.from('user_roles').insert({ user_id: input.userId, role: input.role });
      if (res.error) throw res.error;
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'staff'] });
      void qc.invalidateQueries({ queryKey: ['roles'] });
    },
  });
}

export function useRevokeRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (roleRowId: string) => {
      const rows = check(await supabase.from('user_roles').delete().eq('id', roleRowId).select('id'));
      if (rows.length === 0) throw new Error('That role was not removed. It may already have been removed, or your role does not allow it.');
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'staff'] });
      void qc.invalidateQueries({ queryKey: ['roles'] });
    },
  });
}

// ═══════════════════════════════════════════════════════════════ announcements

export type PublishFilter = 'all' | 'draft' | 'scheduled' | 'live' | 'expired';

export function useAnnouncements(page: number, filter: PublishFilter, search: string) {
  return useQuery({
    queryKey: ['admin', 'announcements', { page, filter, search }],
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<Paged<AnnouncementRow>> => {
      const [from, to] = pageRange(page);
      const now = new Date().toISOString();
      let q = supabase.from('announcements').select('*', { count: 'exact' });
      if (filter === 'draft') q = q.eq('is_published', false);
      if (filter === 'scheduled') q = q.eq('is_published', true).gt('published_at', now);
      if (filter === 'live') q = q.eq('is_published', true).lte('published_at', now).or(`expires_at.is.null,expires_at.gt.${now}`);
      if (filter === 'expired') q = q.eq('is_published', true).lte('expires_at', now);
      const f = searchFilter(['title'], search);
      if (f) q = q.or(f);
      const res = await q
        .order('is_pinned', { ascending: false })
        .order('created_at', { ascending: false })
        .range(from, to);
      if (res.error) throw res.error;
      return { rows: res.data ?? [], total: res.count ?? 0 };
    },
  });
}

export type AnnouncementInput = Pick<
  Tables['announcements']['Insert'],
  'title' | 'body' | 'audience' | 'is_published' | 'published_at' | 'expires_at' | 'is_pinned'
>;

export function useSaveAnnouncement() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, values }: { id: string | null; values: AnnouncementInput }) => {
      if (id) {
        const rows = check(await supabase.from('announcements').update(values).eq('id', id).select('id'));
        if (rows.length === 0) throw new Error('This announcement no longer exists, or your role cannot change it.');
      } else {
        check(await supabase.from('announcements').insert(values).select('id').single());
      }
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ['admin', 'announcements'] }),
  });
}

export function useDeleteAnnouncement() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const rows = check(await supabase.from('announcements').delete().eq('id', id).select('id'));
      if (rows.length === 0) throw new Error('This announcement was not deleted. It may already be gone, or your role cannot delete it.');
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ['admin', 'announcements'] }),
  });
}

// ═══════════════════════════════════════════════════════════════ member resources

export function useResources(page: number, filter: 'all' | 'published' | 'draft', search: string) {
  return useQuery({
    queryKey: ['admin', 'resources', { page, filter, search }],
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<Paged<ResourceRow>> => {
      const [from, to] = pageRange(page);
      let q = supabase.from('member_resources').select('*', { count: 'exact' });
      if (filter !== 'all') q = q.eq('is_published', filter === 'published');
      const f = searchFilter(['title', 'description'], search);
      if (f) q = q.or(f);
      const res = await q.order('sort_order', { ascending: true }).order('created_at', { ascending: false }).range(from, to);
      if (res.error) throw res.error;
      return { rows: res.data ?? [], total: res.count ?? 0 };
    },
  });
}

export type ResourceInput = Pick<
  Tables['member_resources']['Insert'],
  'title' | 'description' | 'resource_type' | 'url' | 'storage_path' | 'audience' | 'is_published' | 'sort_order'
>;

export function useSaveResource() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, values, file, previousPath }: { id: string | null; values: ResourceInput; file: File | null; previousPath: string | null }) => {
      let uploaded: string | null = null;
      const row = { ...values };
      if (file) {
        uploaded = `${crypto.randomUUID()}/${safeFileName(file.name)}`;
        const up = await supabase.storage.from('member-resources').upload(uploaded, file, {
          contentType: file.type || 'application/octet-stream',
          upsert: false,
        });
        if (up.error) throw up.error;
        row.storage_path = uploaded;
        row.url = null;
      }
      try {
        if (id) {
          const rows = check(await supabase.from('member_resources').update(row).eq('id', id).select('id'));
          if (rows.length === 0) throw new Error('This resource no longer exists, or your role cannot change it.');
        } else {
          check(await supabase.from('member_resources').insert(row).select('id').single());
        }
      } catch (err) {
        // Do not leave an orphaned file behind when the row could not be saved.
        if (uploaded) await supabase.storage.from('member-resources').remove([uploaded]);
        throw err;
      }
      // The row no longer points at the old file: remove it (best effort).
      if (previousPath && previousPath !== row.storage_path) {
        await supabase.storage.from('member-resources').remove([previousPath]);
      }
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ['admin', 'resources'] }),
  });
}

export function useDeleteResource() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (row: Pick<ResourceRow, 'id' | 'storage_path'>) => {
      const rows = check(await supabase.from('member_resources').delete().eq('id', row.id).select('id'));
      if (rows.length === 0) throw new Error('This resource was not deleted. It may already be gone, or your role cannot delete it.');
      if (row.storage_path) await supabase.storage.from('member-resources').remove([row.storage_path]);
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ['admin', 'resources'] }),
  });
}

export async function resourceDownloadUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from('member-resources').createSignedUrl(path, 300);
  if (error) throw error;
  return data.signedUrl;
}

// ═══════════════════════════════════════════════════════════════ newsletter

export type SubscriberFilter = 'all' | 'subscribed' | 'pending' | 'unsubscribed';

function subscribersQuery(columns: string, filter: SubscriberFilter, search: string) {
  let q = supabase.from('newsletter_subscribers').select(columns, { count: 'exact' });
  if (filter !== 'all') q = q.eq('status', filter);
  const f = searchFilter(['email', 'full_name'], search);
  if (f) q = q.or(f);
  return q;
}

export function useSubscribers(page: number, filter: SubscriberFilter, search: string) {
  return useQuery({
    queryKey: ['admin', 'newsletter', { page, filter, search }],
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<Paged<SubscriberRow>> => {
      const [from, to] = pageRange(page);
      const res = await subscribersQuery('*', filter, search).order('created_at', { ascending: false }).range(from, to);
      if (res.error) throw res.error;
      return { rows: (res.data ?? []) as unknown as SubscriberRow[], total: res.count ?? 0 };
    },
  });
}

export async function fetchSubscribersForExport(filter: SubscriberFilter, search: string): Promise<SubscriberRow[]> {
  const out: SubscriberRow[] = [];
  for (let from = 0; from < 100_000; from += 1000) {
    const res = await subscribersQuery('*', filter, search).order('created_at', { ascending: false }).range(from, from + 999);
    if (res.error) throw res.error;
    const batch = (res.data ?? []) as unknown as SubscriberRow[];
    out.push(...batch);
    if (batch.length < 1000) break;
  }
  return out;
}

export function useUnsubscribe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const rows = check(
        await supabase.from('newsletter_subscribers').update({ status: 'unsubscribed' }).eq('id', id).in('status', ['subscribed', 'pending']).select('id'),
      );
      if (rows.length === 0) throw new Error('This address was already unsubscribed, or your role cannot change it.');
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'newsletter'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'overview'] });
    },
  });
}

export function useDeleteSubscriber() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const rows = check(await supabase.from('newsletter_subscribers').delete().eq('id', id).select('id'));
      if (rows.length === 0) throw new Error('This subscriber was not deleted. They may already be gone, or your role cannot delete them.');
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'newsletter'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'overview'] });
    },
  });
}

// ═══════════════════════════════════════════════════════════════ contact submissions

export type ContactFilter = 'open' | ContactStatus | 'all';

export function useContactSubmissions(page: number, filter: ContactFilter, search: string) {
  return useQuery({
    queryKey: ['admin', 'contact', { page, filter, search }],
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<Paged<ContactRow>> => {
      const [from, to] = pageRange(page);
      let q = supabase.from('contact_submissions').select('*', { count: 'exact' });
      if (filter === 'open') q = q.in('status', ['new', 'in_progress']);
      else if (filter !== 'all') q = q.eq('status', filter);
      const f = searchFilter(['full_name', 'email', 'subject'], search);
      if (f) q = q.or(f);
      const res = await q.order('created_at', { ascending: false }).range(from, to);
      if (res.error) throw res.error;
      return { rows: res.data ?? [], total: res.count ?? 0 };
    },
  });
}

export function useUpdateContact() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, status, staff_notes }: { id: string; status: ContactStatus; staff_notes: string | null }) => {
      const rows = check(await supabase.from('contact_submissions').update({ status, staff_notes }).eq('id', id).select('*'));
      const row = rows[0];
      if (!row) throw new Error('This message no longer exists, or your role cannot change it.');
      return row;
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'contact'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'overview'] });
    },
  });
}

export function useDeleteContact() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const rows = check(await supabase.from('contact_submissions').delete().eq('id', id).select('id'));
      if (rows.length === 0) throw new Error('This message was not deleted. It may already be gone, or your role cannot delete it.');
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'contact'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'overview'] });
    },
  });
}

export { PAGE_SIZE };
