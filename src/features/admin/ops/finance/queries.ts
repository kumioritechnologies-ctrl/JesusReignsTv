import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { Database } from '@/integrations/supabase/types';
import { fetchAllRows, OPS } from '../shared/data';
import { dayRangeToIso, ilikeAny, pageRange, PAGE_SIZE } from '../shared/logic';
import { fetchDonationTotals, fetchSubscriptionTotals } from './totals';

type Tables = Database['public']['Tables'];
type Enums = Database['public']['Enums'];
export type Donation = Tables['donations']['Row'];
export type Subscription = Tables['subscriptions']['Row'];
export type RefundRequest = Tables['refund_requests']['Row'];
export type PartnershipCategory = Tables['partnership_categories']['Row'];
export type Project = Tables['projects']['Row'];
export type DonationStatus = Enums['donation_status'];
export type SubscriptionStatus = Enums['subscription_status'];
export type Frequency = Enums['donation_frequency'];
export type Provider = Enums['payment_provider'];
export type RefundStatus = Enums['refund_status'];

export const FIN = [OPS, 'finance'] as const;

/** Finance reports use the ministry's time zone for day boundaries. */
export const FINANCE_TZ = 'Africa/Johannesburg';

// ───────────────────────────────────────────────────────────── reference data

export function usePartnershipCategories() {
  return useQuery({
    queryKey: [...FIN, 'categories'],
    queryFn: async () => {
      const { data, error } = await supabase.from('partnership_categories').select('*').order('sort_order').order('name');
      if (error) throw error;
      return data;
    },
  });
}

export function useProjects() {
  return useQuery({
    queryKey: [...FIN, 'projects'],
    queryFn: async () => {
      const { data, error } = await supabase.from('projects').select('*').order('sort_order').order('name');
      if (error) throw error;
      return data;
    },
  });
}

// ───────────────────────────────────────────────────────────── donations

/** 'abandoned' = a checkout nobody paid: status `cancelled` with `abandoned_at` set by the reconcile job (docs/PAYMENTS.md §6.2). */
export type ReceivedStatus = DonationStatus | 'received' | 'abandoned' | '';

export interface DonationFilters {
  status: ReceivedStatus;
  from: string;
  to: string;
  categoryId: string;
  projectId: string;
  frequency: Frequency | '';
  provider: Provider | '';
  search: string;
  page: number;
}

/** "received" = paid or refunded: money that actually arrived. Dates then mean the payment date. */
export function donationDateColumn(status: ReceivedStatus) {
  return status === 'received' || status === 'paid' || status === 'refunded' ? 'paid_at' : 'created_at';
}

function donationQuery(f: Omit<DonationFilters, 'page'>, columns: string, count = false) {
  let q = supabase.from('donations').select(columns, count ? { count: 'exact' } : undefined);
  if (f.status === 'received') q = q.in('status', ['paid', 'refunded']);
  else if (f.status === 'abandoned') q = q.eq('status', 'cancelled').not('abandoned_at', 'is', null);
  else if (f.status) q = q.eq('status', f.status);
  const range = dayRangeToIso(f.from, f.to, FINANCE_TZ);
  const col = donationDateColumn(f.status);
  if (range.gte) q = q.gte(col, range.gte);
  if (range.lt) q = q.lt(col, range.lt);
  if (f.categoryId === 'none') q = q.is('partnership_category_id', null);
  else if (f.categoryId) q = q.eq('partnership_category_id', f.categoryId);
  if (f.projectId) q = q.eq('project_id', f.projectId);
  if (f.frequency) q = q.eq('frequency', f.frequency);
  if (f.provider) q = q.eq('provider', f.provider);
  const or = ilikeAny(['donor_name', 'donor_email', 'receipt_number', 'provider_payment_id'], f.search);
  if (or) q = q.or(or);
  return q.order(col, { ascending: false, nullsFirst: false }).order('id');
}

export function useDonations(f: DonationFilters) {
  return useQuery({
    queryKey: [...FIN, 'donations', f],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const [from, to] = pageRange(f.page);
      const { data, error, count } = await donationQuery(f, '*', true).range(from, to);
      if (error) throw error;
      return { rows: (data ?? []) as unknown as Donation[], total: count ?? 0, pageSize: PAGE_SIZE };
    },
  });
}

/**
 * Totals across every row matching the filters (not just the current page), per
 * currency, added up by the database. Amounts only ever include money that arrived
 * (paid or refunded gifts), whatever the status filter is.
 */
export function useDonationTotals(f: Omit<DonationFilters, 'page'>) {
  return useQuery({
    queryKey: [...FIN, 'donation-totals', f],
    placeholderData: keepPreviousData,
    queryFn: () => {
      const range = dayRangeToIso(f.from, f.to, FINANCE_TZ);
      return fetchDonationTotals({
        p_status: f.status,
        p_date_from: range.gte,
        p_date_to: range.lt,
        p_category: f.categoryId,
        p_project_id: f.projectId,
        p_frequency: f.frequency,
        p_provider: f.provider,
        p_search: f.search,
      });
    },
  });
}

export function fetchAllDonations(f: Omit<DonationFilters, 'page'>) {
  return fetchAllRows<Donation>((a, b) =>
    donationQuery(f, '*')
      .range(a, b)
      .then((r) => ({ data: r.data as unknown as Donation[] | null, error: r.error })),
  );
}

export function useDonation(id: string | null) {
  return useQuery({
    queryKey: [...FIN, 'donation', id],
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('donations')
        .select('*, category:partnership_categories(name), project:projects(name), refunds:refund_requests(id, status, amount_cents, reason, created_at)')
        .eq('id', id!)
        .single();
      if (error) throw error;
      return data;
    },
  });
}

// ───────────────────────────────────────────────────────────── subscriptions

export interface SubscriptionFilters {
  status: SubscriptionStatus | 'cancel_requested' | 'abandoned' | '';
  frequency: Frequency | '';
  categoryId: string;
  from: string;
  to: string;
  search: string;
  page: number;
}

function subscriptionQuery(f: Omit<SubscriptionFilters, 'page'>, columns: string, count = false) {
  let q = supabase.from('subscriptions').select(columns, count ? { count: 'exact' } : undefined);
  if (f.status === 'cancel_requested') q = q.not('cancel_requested_at', 'is', null).neq('status', 'cancelled');
  else if (f.status === 'abandoned') q = q.eq('status', 'cancelled').not('abandoned_at', 'is', null);
  else if (f.status) q = q.eq('status', f.status);
  if (f.frequency) q = q.eq('frequency', f.frequency);
  if (f.categoryId === 'none') q = q.is('partnership_category_id', null);
  else if (f.categoryId) q = q.eq('partnership_category_id', f.categoryId);
  const range = dayRangeToIso(f.from, f.to, FINANCE_TZ);
  if (range.gte) q = q.gte('created_at', range.gte);
  if (range.lt) q = q.lt('created_at', range.lt);
  const or = ilikeAny(['donor_name', 'donor_email', 'provider_subscription_id'], f.search);
  if (or) q = q.or(or);
  return q.order('created_at', { ascending: false }).order('id');
}

export function useSubscriptions(f: SubscriptionFilters) {
  return useQuery({
    queryKey: [...FIN, 'subscriptions', f],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const [from, to] = pageRange(f.page);
      const { data, error, count } = await subscriptionQuery(f, '*', true).range(from, to);
      if (error) throw error;
      return { rows: (data ?? []) as unknown as Subscription[], total: count ?? 0 };
    },
  });
}

/** Active monthly/annual giving across every subscription matching the filters, added up by the database. */
export function useSubscriptionTotals(f: Omit<SubscriptionFilters, 'page'>) {
  return useQuery({
    queryKey: [...FIN, 'subscription-totals', f],
    placeholderData: keepPreviousData,
    queryFn: () => {
      const range = dayRangeToIso(f.from, f.to, FINANCE_TZ);
      return fetchSubscriptionTotals({
        p_status: f.status,
        p_frequency: f.frequency,
        p_category: f.categoryId,
        p_created_from: range.gte,
        p_created_to: range.lt,
        p_search: f.search,
      });
    },
  });
}

/** Lifetime money received from one partner (all of it, not just the gifts listed). */
export function usePartnerTotals(partnerId: string | null) {
  return useQuery({
    queryKey: [...FIN, 'partner-totals', partnerId],
    enabled: !!partnerId,
    queryFn: () => fetchDonationTotals({ p_partner_id: partnerId }),
  });
}

export function fetchAllSubscriptions(f: Omit<SubscriptionFilters, 'page'>) {
  return fetchAllRows<Subscription>((a, b) =>
    subscriptionQuery(f, '*')
      .range(a, b)
      .then((r) => ({ data: r.data as unknown as Subscription[] | null, error: r.error })),
  );
}

export function useSubscriptionCharges(subscriptionId: string | null) {
  return useQuery({
    queryKey: [...FIN, 'subscription-charges', subscriptionId],
    enabled: !!subscriptionId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('donations')
        .select('id, status, amount_cents, currency, refunded_amount_cents, receipt_number, paid_at, failed_at, failure_reason, created_at, abandoned_at')
        .eq('subscription_id', subscriptionId!)
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      return data;
    },
  });
}

// ───────────────────────────────────────────────────────────── refunds

export interface RefundFilters {
  status: RefundStatus | 'open' | '';
  from: string;
  to: string;
  page: number;
}

const REFUND_COLUMNS =
  '*, donation:donations(id, receipt_number, donor_name, donor_email, amount_cents, currency, refunded_amount_cents, status, provider, paid_at)';

export type RefundWithDonation = RefundRequest & {
  donation: Pick<Donation, 'id' | 'receipt_number' | 'donor_name' | 'donor_email' | 'amount_cents' | 'currency' | 'refunded_amount_cents' | 'status' | 'provider' | 'paid_at'> | null;
};

function refundQuery(f: Omit<RefundFilters, 'page'>, count = false) {
  let q = supabase.from('refund_requests').select(REFUND_COLUMNS, count ? { count: 'exact' } : undefined);
  if (f.status === 'open') q = q.in('status', ['requested', 'approved']);
  else if (f.status) q = q.eq('status', f.status);
  const range = dayRangeToIso(f.from, f.to, FINANCE_TZ);
  if (range.gte) q = q.gte('created_at', range.gte);
  if (range.lt) q = q.lt('created_at', range.lt);
  return q.order('created_at', { ascending: false }).order('id');
}

export function useRefundRequests(f: RefundFilters) {
  return useQuery({
    queryKey: [...FIN, 'refunds', f],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const [from, to] = pageRange(f.page);
      const { data, error, count } = await refundQuery(f, true).range(from, to);
      if (error) throw error;
      return { rows: (data ?? []) as unknown as RefundWithDonation[], total: count ?? 0 };
    },
  });
}

export function fetchAllRefunds(f: Omit<RefundFilters, 'page'>) {
  return fetchAllRows<RefundWithDonation>((a, b) =>
    refundQuery(f)
      .range(a, b)
      .then((r) => ({ data: r.data as unknown as RefundWithDonation[] | null, error: r.error })),
  );
}

export function useFinanceSummary() {
  return useQuery({
    queryKey: [...FIN, 'partner-stats'],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_partner_stats').single();
      if (error) throw error;
      return data;
    },
  });
}
