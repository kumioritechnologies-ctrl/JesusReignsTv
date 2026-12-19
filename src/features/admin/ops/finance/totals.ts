// Server-side totals for the finance screens: the admin_donation_totals and
// admin_subscription_totals functions (migration 20261218170000_admin_ops_finance_totals.sql).
// They are newer than the generated database types, so their shapes live here.
import { supabase } from '@/lib/supabase';
import type { CurrencyTotal } from '../shared/logic';

export interface DonationTotalsArgs {
  p_status?: string | null;
  p_date_from?: string | null;
  p_date_to?: string | null;
  p_category?: string | null;
  p_project_id?: string | null;
  p_frequency?: string | null;
  p_provider?: string | null;
  p_search?: string | null;
  p_partner_id?: string | null;
}

export interface DonationTotalsRow {
  currency: string;
  matching_count: number;
  received_count: number;
  received_gross_cents: number;
  refunded_cents: number;
  received_net_cents: number;
}

export interface SubscriptionTotalsArgs {
  p_status?: string | null;
  p_frequency?: string | null;
  p_category?: string | null;
  p_created_from?: string | null;
  p_created_to?: string | null;
  p_search?: string | null;
}

export interface SubscriptionTotalsRow {
  currency: string;
  matching_count: number;
  active_monthly_count: number;
  active_monthly_cents: number;
  active_annual_count: number;
  active_annual_cents: number;
}

/** Money received (paid or refunded gifts only) per currency, plus how many rows matched in all. */
export interface DonationTotals {
  received: CurrencyTotal[];
  /** Every row matching the filters, whatever its status. */
  matching: number;
}

type Untyped = { rpc: (fn: string, args: object) => PromiseLike<{ data: unknown; error: unknown }> };

async function callTotals<T>(fn: string, args: object): Promise<T[]> {
  // Called on the client object (not a detached method) so supabase-js keeps its `this`.
  const { data, error } = await (supabase as unknown as Untyped).rpc(fn, dropEmpty(args));
  if (error) throw error;
  return (data ?? []) as T[];
}

/** Leave out unset filters so the database applies its "any" default. */
export function dropEmpty(args: object): Record<string, unknown> {
  return Object.fromEntries(Object.entries(args).filter(([, v]) => v !== undefined && v !== null && v !== ''));
}

/**
 * Only money that arrived is ever added up: pending, failed and cancelled gifts are
 * counted in `matching` but never in an amount.
 */
export function toDonationTotals(rows: DonationTotalsRow[]): DonationTotals {
  return {
    matching: rows.reduce((n, r) => n + Number(r.matching_count), 0),
    received: rows
      .filter((r) => Number(r.received_count) > 0)
      .map((r) => ({
        currency: r.currency,
        gross_cents: Number(r.received_gross_cents),
        refunded_cents: Number(r.refunded_cents),
        net_cents: Number(r.received_net_cents),
        count: Number(r.received_count),
      })),
  };
}

export function toSubscriptionTotals(rows: SubscriptionTotalsRow[]) {
  const pick = (count: keyof SubscriptionTotalsRow, cents: keyof SubscriptionTotalsRow): CurrencyTotal[] =>
    rows
      .filter((r) => Number(r[count]) > 0)
      .map((r) => ({ currency: r.currency, gross_cents: Number(r[cents]), refunded_cents: 0, net_cents: Number(r[cents]), count: Number(r[count]) }));
  return {
    count: rows.reduce((n, r) => n + Number(r.matching_count), 0),
    monthly: pick('active_monthly_count', 'active_monthly_cents'),
    annual: pick('active_annual_count', 'active_annual_cents'),
  };
}

export async function fetchDonationTotals(args: DonationTotalsArgs) {
  return toDonationTotals(await callTotals<DonationTotalsRow>('admin_donation_totals', args));
}

export async function fetchSubscriptionTotals(args: SubscriptionTotalsArgs) {
  return toSubscriptionTotals(await callTotals<SubscriptionTotalsRow>('admin_subscription_totals', args));
}
