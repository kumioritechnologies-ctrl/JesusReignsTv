import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { Database } from '@/integrations/supabase/types';
import { fetchAllRows } from '../shared/data';
import { dayRangeToIso, ilikeAny, pageRange } from '../shared/logic';
import { FIN, FINANCE_TZ } from '../finance/queries';

type Tables = Database['public']['Tables'];
type Enums = Database['public']['Enums'];
export type Partner = Tables['partners']['Row'];
export type Offer = Tables['partnership_offers']['Row'];
export type PartnerStatus = Enums['partner_status'];
export type OfferStatus = Enums['offer_status'];
export type OfferType = Enums['partnership_offer_type'];

export interface PartnerFilters {
  status: PartnerStatus | '';
  categoryId: string;
  search: string;
  from: string;
  to: string;
  page: number;
}

function partnerQuery(f: Omit<PartnerFilters, 'page'>, count = false) {
  let q = supabase.from('partners').select('*', count ? { count: 'exact' } : undefined);
  if (f.status) q = q.eq('status', f.status);
  if (f.categoryId === 'none') q = q.is('partnership_category_id', null);
  else if (f.categoryId) q = q.eq('partnership_category_id', f.categoryId);
  const range = dayRangeToIso(f.from, f.to, FINANCE_TZ);
  if (range.gte) q = q.gte('started_at', range.gte);
  if (range.lt) q = q.lt('started_at', range.lt);
  const or = ilikeAny(['full_name', 'email', 'phone', 'country'], f.search);
  if (or) q = q.or(or);
  return q.order('started_at', { ascending: false }).order('id');
}

export function usePartners(f: PartnerFilters) {
  return useQuery({
    queryKey: [...FIN, 'partners', f],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const [from, to] = pageRange(f.page);
      const { data, error, count } = await partnerQuery(f, true).range(from, to);
      if (error) throw error;
      return { rows: data ?? [], total: count ?? 0 };
    },
  });
}

export function fetchAllPartners(f: Omit<PartnerFilters, 'page'>) {
  return fetchAllRows<Partner>((a, b) => partnerQuery(f).range(a, b));
}

/** The giving-history list in the partner panel shows this many of the latest gifts. */
export const PARTNER_HISTORY_LIMIT = 50;

export function usePartnerGiving(partnerId: string | null) {
  return useQuery({
    queryKey: [...FIN, 'partner-giving', partnerId],
    enabled: !!partnerId,
    queryFn: async () => {
      const [donations, subs] = await Promise.all([
        supabase
          .from('donations')
          .select('id, status, amount_cents, currency, refunded_amount_cents, frequency, receipt_number, paid_at, created_at')
          .eq('partner_id', partnerId!)
          .order('created_at', { ascending: false })
          .limit(PARTNER_HISTORY_LIMIT),
        supabase.from('subscriptions').select('id, status, amount_cents, currency, frequency, next_billing_date').eq('partner_id', partnerId!).order('created_at', { ascending: false }),
      ]);
      if (donations.error) throw donations.error;
      if (subs.error) throw subs.error;
      return { donations: donations.data, subscriptions: subs.data };
    },
  });
}

export function useUpdatePartner() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Pick<Tables['partners']['Update'], 'status' | 'partnership_category_id'> }) => {
      const { data, error } = await supabase.from('partners').update(patch).eq('id', id).select('*').single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: [...FIN, 'partners'] }),
  });
}

// ───────────────────────────────────────────────────────────── non-financial offers

export interface OfferFilters {
  status: OfferStatus | '';
  type: OfferType | '';
  search: string;
  from: string;
  to: string;
  page: number;
}

function offerQuery(f: Omit<OfferFilters, 'page'>, count = false) {
  let q = supabase.from('partnership_offers').select('*', count ? { count: 'exact' } : undefined);
  if (f.status) q = q.eq('status', f.status);
  if (f.type) q = q.eq('offer_type', f.type);
  const range = dayRangeToIso(f.from, f.to, FINANCE_TZ);
  if (range.gte) q = q.gte('created_at', range.gte);
  if (range.lt) q = q.lt('created_at', range.lt);
  const or = ilikeAny(['full_name', 'email', 'organisation', 'message'], f.search);
  if (or) q = q.or(or);
  return q.order('created_at', { ascending: false }).order('id');
}

export function useOffers(f: OfferFilters) {
  return useQuery({
    queryKey: [...FIN, 'offers', f],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const [from, to] = pageRange(f.page);
      const { data, error, count } = await offerQuery(f, true).range(from, to);
      if (error) throw error;
      return { rows: data ?? [], total: count ?? 0 };
    },
  });
}

export function fetchAllOffers(f: Omit<OfferFilters, 'page'>) {
  return fetchAllRows<Offer>((a, b) => offerQuery(f).range(a, b));
}

export function useUpdateOffer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, status }: { id: string; status: OfferStatus }) => {
      // The database stamps handled_by / handled_at when the status changes.
      const { data, error } = await supabase.from('partnership_offers').update({ status }).eq('id', id).select('*').single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: [...FIN, 'offers'] }),
  });
}
