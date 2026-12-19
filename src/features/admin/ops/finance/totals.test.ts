import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase', () => ({ supabase: {} }));

const { dropEmpty, toDonationTotals, toSubscriptionTotals } = await import('./totals');
const { fetchAllRows, TooManyRowsError } = await import('../shared/data');

describe('toDonationTotals', () => {
  it('adds up only money that arrived, but still counts every matching row', () => {
    const t = toDonationTotals([
      { currency: 'ZAR', matching_count: 5, received_count: 2, received_gross_cents: 30000, refunded_cents: 5000, received_net_cents: 25000 },
      // A currency with only unpaid rows must not show as an amount of 0 received.
      { currency: 'USD', matching_count: 3, received_count: 0, received_gross_cents: 0, refunded_cents: 0, received_net_cents: 0 },
    ]);
    expect(t.matching).toBe(8);
    expect(t.received).toEqual([{ currency: 'ZAR', gross_cents: 30000, refunded_cents: 5000, net_cents: 25000, count: 2 }]);
  });

  it('accepts bigint values sent as strings', () => {
    const t = toDonationTotals([
      { currency: 'ZAR', matching_count: '1' as unknown as number, received_count: '1' as unknown as number, received_gross_cents: '100' as unknown as number, refunded_cents: '0' as unknown as number, received_net_cents: '100' as unknown as number },
    ]);
    expect(t.received[0]?.net_cents).toBe(100);
    expect(t.matching).toBe(1);
  });
});

describe('toSubscriptionTotals', () => {
  it('splits active monthly and annual giving per currency', () => {
    const t = toSubscriptionTotals([
      { currency: 'ZAR', matching_count: 4, active_monthly_count: 2, active_monthly_cents: 50000, active_annual_count: 0, active_annual_cents: 0 },
    ]);
    expect(t.count).toBe(4);
    expect(t.monthly).toEqual([{ currency: 'ZAR', gross_cents: 50000, refunded_cents: 0, net_cents: 50000, count: 2 }]);
    expect(t.annual).toEqual([]);
  });
});

describe('dropEmpty', () => {
  it('drops unset filters so the database uses its defaults', () => {
    expect(dropEmpty({ p_status: '', p_search: 'ann', p_category: null, p_project_id: undefined })).toEqual({ p_search: 'ann' });
  });
});

describe('fetchAllRows', () => {
  const source = (n: number) => {
    const calls: [number, number][] = [];
    const build = (from: number, to: number) => {
      calls.push([from, to]);
      const rows = Array.from({ length: Math.max(0, Math.min(to, n - 1) - from + 1) }, (_, i) => from + i);
      return Promise.resolve({ data: rows, error: null });
    };
    return { build, calls };
  };

  it('reads every page until a short one', async () => {
    const s = source(2500);
    const rows = await fetchAllRows(s.build, 50_000);
    expect(rows).toHaveLength(2500);
    expect(rows[2499]).toBe(2499);
  });

  it('returns exactly maxRows rows when that is all there is', async () => {
    const s = source(2000);
    await expect(fetchAllRows(s.build, 2000)).resolves.toHaveLength(2000);
  });

  it('fails loudly instead of truncating when there are more rows than the cap', async () => {
    const s = source(2001);
    await expect(fetchAllRows(s.build, 2000)).rejects.toBeInstanceOf(TooManyRowsError);
  });
});
