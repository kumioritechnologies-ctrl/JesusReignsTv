import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { SITE_CONTENT_QUERY_KEY } from '@/lib/content';
import type { Database, Json } from '@/integrations/supabase/types';
import { FIN } from '../finance/queries';

type Tables = Database['public']['Tables'];
export type GivingOption = Tables['giving_options']['Row'];

const invalidateFinance = (qc: ReturnType<typeof useQueryClient>) => qc.invalidateQueries({ queryKey: FIN });

export function useSaveCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, values }: { id?: string; values: Tables['partnership_categories']['Insert'] }) => {
      const q = id ? supabase.from('partnership_categories').update(values).eq('id', id) : supabase.from('partnership_categories').insert(values);
      const { error } = await q.select('id').single();
      if (error) throw error;
    },
    onSuccess: () => invalidateFinance(qc),
  });
}

export function useSaveProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, values }: { id?: string; values: Tables['projects']['Insert'] }) => {
      const q = id ? supabase.from('projects').update(values).eq('id', id) : supabase.from('projects').insert(values);
      const { error } = await q.select('id').single();
      if (error) throw error;
    },
    onSuccess: () => invalidateFinance(qc),
  });
}

export function useGivingOptions() {
  return useQuery({
    queryKey: [...FIN, 'giving-options'],
    queryFn: async () => {
      const { data, error } = await supabase.from('giving_options').select('*').order('currency').order('sort_order').order('amount_cents');
      if (error) throw error;
      return data;
    },
  });
}

export function useSaveGivingOption() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, values }: { id?: string; values: Tables['giving_options']['Insert'] }) => {
      const q = id ? supabase.from('giving_options').update(values).eq('id', id) : supabase.from('giving_options').insert(values);
      const { data, error } = await q.select('*').single();
      if (error) throw error;
      // Only one suggested amount is pre-selected per currency and frequency.
      if (data.is_default) {
        let others = supabase.from('giving_options').update({ is_default: false }).eq('currency', data.currency).eq('is_default', true).neq('id', data.id);
        others = data.frequency === null ? others.is('frequency', null) : others.eq('frequency', data.frequency);
        const { error: e2 } = await others;
        if (e2) throw e2;
      }
    },
    onSuccess: () => invalidateFinance(qc),
  });
}

export function useDeleteGivingOption() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error, count } = await supabase.from('giving_options').delete({ count: 'exact' }).eq('id', id);
      if (error) throw error;
      if (count === 0) throw new Error('The amount was not removed. It may already have been deleted.');
    },
    onSuccess: () => invalidateFinance(qc),
  });
}

// ───────────────────────────────────────────────────────────── bank transfer details (site_content)

export const EFT_KEY = 'giving.eft_details';

export interface EftDetails {
  enabled: boolean;
  bank_name: string;
  account_name: string;
  account_number: string;
  branch_code: string;
  reference_hint: string;
}

export function parseEft(value: Json | undefined | null): EftDetails {
  const v = (value && typeof value === 'object' && !Array.isArray(value) ? value : {}) as Record<string, unknown>;
  const s = (k: string) => (typeof v[k] === 'string' ? (v[k] as string) : '');
  return {
    enabled: v.enabled === true,
    bank_name: s('bank_name'),
    account_name: s('account_name'),
    account_number: s('account_number'),
    branch_code: s('branch_code'),
    reference_hint: s('reference_hint'),
  };
}

export function useEftDetails() {
  return useQuery({
    queryKey: [...FIN, 'eft'],
    queryFn: async () => {
      const { data, error } = await supabase.from('site_content').select('value, is_placeholder, updated_at').eq('key', EFT_KEY).maybeSingle();
      if (error) throw error;
      return { details: parseEft(data?.value), isPlaceholder: data?.is_placeholder ?? true, exists: !!data, updatedAt: data?.updated_at ?? null };
    },
  });
}

/** Content managers only (RLS): finance roles see the details read-only. */
export function useSaveEftDetails() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (details: EftDetails) => {
      const isPlaceholder = Object.values(details).some((v) => typeof v === 'string' && v.startsWith('[Placeholder]'));
      const { error } = await supabase
        .from('site_content')
        .upsert({ key: EFT_KEY, value: details as unknown as Json, is_placeholder: isPlaceholder }, { onConflict: 'key' })
        .select('key')
        .single();
      if (error) throw error;
    },
    onSuccess: () => {
      void invalidateFinance(qc);
      void qc.invalidateQueries({ queryKey: SITE_CONTENT_QUERY_KEY });
    },
  });
}
