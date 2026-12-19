import { useMutation, useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { VideoSummary } from '@/components/media';
import {
  contactSchema,
  isBot,
  newsletterSchema,
  nullIfEmpty,
  prayerSchema,
  type ContactForm,
  type NewsletterForm,
  type PrayerForm,
} from './lib/schemas';

/**
 * Data access for the public marketing site. Every read filters to public rows
 * explicitly — RLS already does this for visitors, but staff can read drafts,
 * and the public site must never show a draft to anyone.
 */

export const siteKeys = {
  latestMessage: ['site', 'latest-message'] as const,
  homeCategories: ['site', 'home-categories'] as const,
  partnershipCategories: ['site', 'partnership-categories'] as const,
  testimonies: ['site', 'home-testimonies'] as const,
  upcomingEvents: ['site', 'upcoming-events'] as const,
};

export interface LatestMessage extends VideoSummary {
  summary: string | null;
  category_slug: string | null;
}

/**
 * The featured message if there is one, otherwise the most recently published.
 * Seed rows marked `is_placeholder` are never offered: they stand in for content the
 * ministry has not supplied yet, and the homepage must not present them as real.
 * With no real message published, the homepage shows its "messages will appear here" state.
 */
export async function fetchLatestMessage(): Promise<LatestMessage | null> {
  const { data, error } = await supabase
    .from('videos')
    .select('slug, title, summary, description, youtube_video_id, thumbnail_url, published_at, category:video_categories(name, slug)')
    .eq('is_published', true)
    .eq('is_placeholder', false)
    .lte('published_at', new Date().toISOString())
    .order('is_featured', { ascending: false })
    .order('published_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    slug: data.slug,
    title: data.title,
    youtube_id: data.youtube_video_id,
    thumbnail_url: data.thumbnail_url,
    published_at: data.published_at,
    category_name: data.category?.name ?? null,
    category_slug: data.category?.slug ?? null,
    description: data.description,
    summary: data.summary,
  };
}

export function useLatestMessage() {
  return useQuery({ queryKey: siteKeys.latestMessage, queryFn: fetchLatestMessage });
}

/** The curated "Watch and grow" categories (show_on_home). */
export function useHomeCategories() {
  return useQuery({
    queryKey: siteKeys.homeCategories,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('video_categories')
        .select('id, slug, name, description')
        .eq('is_active', true)
        .eq('show_on_home', true)
        .order('sort_order');
      if (error) throw error;
      return data;
    },
    staleTime: 10 * 60_000,
  });
}

export function usePartnershipCategories() {
  return useQuery({
    queryKey: siteKeys.partnershipCategories,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('partnership_categories')
        .select('id, slug, name, description')
        .eq('is_active', true)
        .order('sort_order');
      if (error) throw error;
      return data;
    },
    staleTime: 10 * 60_000,
  });
}

/** Approved, consented testimonies (the public view does the filtering). */
export function useHomeTestimonies(limit = 3) {
  return useQuery({
    queryKey: [...siteKeys.testimonies, limit],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('public_testimonies')
        .select('id, display_name, title, body, image_path, video_url, published_at')
        .order('is_featured', { ascending: false })
        .order('published_at', { ascending: false })
        .limit(limit);
      if (error) throw error;
      return data;
    },
  });
}

/**
 * The next few events that have not finished. Placeholder seed events are excluded:
 * presenting them with dates and a registration button would invent events (spec §2).
 */
export async function fetchUpcomingEvents(limit: number) {
  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from('events')
    .select(
      'id, slug, title, summary, event_type, status, starts_at, ends_at, timezone, is_online, venue_name, city, country, registration_url, registration_enabled, contact_email, contact_phone',
    )
    .in('status', ['published', 'postponed', 'cancelled'])
    .eq('is_placeholder', false)
    .or(`ends_at.gte.${now},and(ends_at.is.null,starts_at.gte.${now})`)
    .order('starts_at')
    .limit(limit);
  if (error) throw error;
  return data;
}

export function useUpcomingEvents(limit = 3) {
  return useQuery({
    queryKey: [...siteKeys.upcomingEvents, limit],
    queryFn: () => fetchUpcomingEvents(limit),
  });
}

/** Short-lived signed URL for a published testimony's photo (the bucket is private; SCHEMA.md §10). */
export function useTestimonyImageUrl(path: string | null | undefined) {
  return useQuery({
    queryKey: ['site', 'testimony-image', path ?? ''],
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

// ── Anonymous submissions. Inserted WITHOUT .select(): visitors cannot read rows back (SCHEMA.md §11).

export function useSubmitPrayerRequest() {
  return useMutation({
    mutationFn: async (input: PrayerForm) => {
      const v = prayerSchema.parse(input);
      if (isBot(v.website)) return; // Spam trap: pretend success, store nothing.
      const { error } = await supabase.from('prayer_requests').insert({
        name: nullIfEmpty(v.name),
        email: nullIfEmpty(v.email),
        category: v.category,
        request: v.request,
        follow_up_permitted: v.follow_up_permitted,
        is_confidential: v.is_confidential,
        privacy_consent: v.privacy_consent,
      });
      if (error) throw error;
    },
  });
}

export function useSubscribeNewsletter() {
  return useMutation({
    mutationFn: async ({ input, source }: { input: NewsletterForm; source: string }) => {
      const v = newsletterSchema.parse(input);
      if (isBot(v.website)) return;
      const args: { email: string; source: string; full_name?: string } = { email: v.email, source };
      const name = nullIfEmpty(v.full_name);
      if (name) args.full_name = name;
      const { error } = await supabase.rpc('subscribe_newsletter', args);
      if (error) throw error;
    },
  });
}

export function useSubmitContact() {
  return useMutation({
    mutationFn: async (input: ContactForm) => {
      const v = contactSchema.parse(input);
      if (isBot(v.website)) return;
      const { error } = await supabase.from('contact_submissions').insert({
        full_name: v.full_name,
        email: v.email,
        phone: nullIfEmpty(v.phone),
        subject: nullIfEmpty(v.subject),
        message: v.message,
      });
      if (error) throw error;
    },
  });
}

export function useUnsubscribeNewsletter() {
  return useMutation({
    mutationFn: async (token: string) => {
      const { data, error } = await supabase.rpc('unsubscribe_newsletter', { token });
      if (error) throw error;
      return data;
    },
  });
}

/** Turn a database/network error from a public form into a sentence a visitor can act on. */
export function submissionErrorMessage(err: unknown) {
  const e = err as { code?: string; message?: string } | null;
  if (e?.code === '22023' || e?.code === '23514') return 'Some details were not accepted. Check the form and try again.';
  if (e?.message && /fetch|network/i.test(e.message)) return 'We could not reach the server. Check your connection and try again.';
  return 'Something went wrong and your details were not sent. Please try again in a moment.';
}
