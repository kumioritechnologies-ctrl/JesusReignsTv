import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { ensureCaptchaPass } from '@/lib/captcha';
import type { Database } from '@/integrations/supabase/types';
import { cancelRecurringGift } from './api';
import type { GivingOption } from './money';

type Tables = Database['public']['Tables'];
export type Category = Pick<Tables['partnership_categories']['Row'], 'id' | 'slug' | 'name' | 'description' | 'sort_order'>;
export type Project = Pick<Tables['projects']['Row'], 'id' | 'slug' | 'name' | 'summary' | 'is_placeholder'>;
export type PartnerRow = Tables['partners']['Row'] & {
  partnership_categories: { name: string } | null;
};
export type DonationRow = Tables['donations']['Row'] & {
  partnership_categories: { name: string } | null;
  projects: { name: string } | null;
};
export type SubscriptionRow = Tables['subscriptions']['Row'] & {
  partnership_categories: { name: string } | null;
  projects: { name: string } | null;
};

export type RefundRequestRow = Pick<
  Tables['refund_requests']['Row'],
  'id' | 'donation_id' | 'status' | 'reason' | 'review_note' | 'created_at'
>;

export const givingKeys = {
  reference: ['giving', 'reference'] as const,
  content: (key: string) => ['giving', 'content', key] as const,
  mine: (userId: string | undefined) => ['giving', 'mine', userId] as const,
};

/** Categories, projects and suggested amounts — public reference data (RLS: active rows only). */
export function useGivingReference() {
  return useQuery({
    queryKey: givingKeys.reference,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const [cats, projects, options] = await Promise.all([
        supabase.from('partnership_categories').select('id, slug, name, description, sort_order').eq('is_active', true).order('sort_order'),
        supabase.from('projects').select('id, slug, name, summary, is_placeholder').eq('is_active', true).order('sort_order'),
        supabase
          .from('giving_options')
          .select('id, label, amount_cents, currency, frequency, sort_order, is_default')
          .eq('is_active', true)
          .order('sort_order'),
      ]);
      if (cats.error) throw cats.error;
      if (projects.error) throw projects.error;
      if (options.error) throw options.error;
      return {
        categories: cats.data as Category[],
        projects: projects.data as Project[],
        options: options.data as GivingOption[],
      };
    },
  });
}

export interface PartnershipPageCopy {
  title: string;
  intro: string;
  non_financial_intro: string;
}

export interface EftDetails {
  enabled: boolean;
  bank_name: string;
  account_name: string;
  account_number: string;
  branch_code: string;
  reference_hint: string;
}

function asString(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

/** site_content rows owned by this feature (docs/SCHEMA.md §7). Public read. */
export function usePartnershipCopy() {
  return useQuery({
    queryKey: givingKeys.content('partnership.page'),
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<PartnershipPageCopy> => {
      const { data, error } = await supabase.from('site_content').select('value').eq('key', 'partnership.page').maybeSingle();
      if (error) throw error;
      const v = (data?.value ?? {}) as Record<string, unknown>;
      return {
        title: asString(v.title) || 'Partner with the vision',
        intro: asString(v.intro),
        non_financial_intro: asString(v.non_financial_intro),
      };
    },
  });
}

export function useEftDetails() {
  return useQuery({
    queryKey: givingKeys.content('giving.eft_details'),
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<EftDetails | null> => {
      const { data, error } = await supabase.from('site_content').select('value').eq('key', 'giving.eft_details').maybeSingle();
      if (error) throw error;
      const v = (data?.value ?? null) as Record<string, unknown> | null;
      if (!v || v.enabled !== true) return null;
      return {
        enabled: true,
        bank_name: asString(v.bank_name),
        account_name: asString(v.account_name),
        account_number: asString(v.account_number),
        branch_code: asString(v.branch_code),
        reference_hint: asString(v.reference_hint),
      };
    },
  });
}

/** The signed-in member's partner record, gifts and recurring gifts (RLS: own rows only). */
export function useMyGiving(userId: string | undefined) {
  return useQuery({
    queryKey: givingKeys.mine(userId),
    enabled: !!userId,
    queryFn: async () => {
      const [partner, donations, subscriptions, refunds] = await Promise.all([
        supabase.from('partners').select('*, partnership_categories(name)').eq('user_id', userId!).maybeSingle(),
        supabase
          .from('donations')
          .select('*, partnership_categories(name), projects(name)')
          .eq('user_id', userId!)
          .order('created_at', { ascending: false })
          .limit(500),
        supabase
          .from('subscriptions')
          .select('*, partnership_categories(name), projects(name)')
          .eq('user_id', userId!)
          .order('created_at', { ascending: false }),
        supabase
          .from('refund_requests')
          .select('id, donation_id, status, reason, review_note, created_at')
          .eq('requested_by', userId!)
          .order('created_at', { ascending: false }),
      ]);
      if (partner.error) throw partner.error;
      if (donations.error) throw donations.error;
      if (subscriptions.error) throw subscriptions.error;
      if (refunds.error) throw refunds.error;
      return {
        refunds: refunds.data as RefundRequestRow[],
        partner: partner.data as PartnerRow | null,
        donations: donations.data as DonationRow[],
        subscriptions: subscriptions.data as SubscriptionRow[],
      };
    },
  });
}

export function useUpdatePartnerPreferences(userId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { partnerId: string; receive_updates: boolean; display_preference: 'public_name' | 'anonymous' }) => {
      const { error } = await supabase
        .from('partners')
        .update({
          receive_updates: v.receive_updates,
          display_preference: v.display_preference,
        })
        .eq('id', v.partnerId);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: givingKeys.mine(userId) }),
  });
}

export function useCancelRecurringGift(userId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { subscriptionId: string; reason?: string }) => cancelRecurringGift(v.subscriptionId, v.reason),
    onSettled: () => qc.invalidateQueries({ queryKey: givingKeys.mine(userId) }),
  });
}

export function useSubmitPartnershipOffer() {
  return useMutation({
    mutationFn: async ({ captchaToken, ...row }: Tables['partnership_offers']['Insert'] & { captchaToken?: string }) => {
      // When the CAPTCHA is on, the token is exchanged for a server-side pass for this exact offer (src/lib/captcha).
      await ensureCaptchaPass(captchaToken, { form: 'partnership_offer', email: row.email, body: row.message });
      // Anonymous insert: no .select() (anon cannot read rows back). Status/user/handler are forced server-side.
      const { error } = await supabase.from('partnership_offers').insert(row);
      if (error) throw error;
    },
  });
}

export function useRequestRefund(userId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { donationId: string; reason: string }) => {
      // RLS allows this only for the member's own paid donation; status is forced to 'requested'.
      const { error } = await supabase.from('refund_requests').insert({ donation_id: v.donationId, reason: v.reason });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: givingKeys.mine(userId) }),
  });
}
