import { describe, expect, it } from 'vitest';
import { submitHostedCheckout } from './api';
import { centsToInput, resolveInitialSelection } from './give';
import {
  amountError,
  calmTitle,
  defaultOption,
  describeGift,
  MAX_GIFT_CENTS,
  MIN_GIFT_CENTS,
  optionsFor,
  returnPhase,
  totalsByCurrency,
  visibleHistory,
  partitionSubscriptions,
  readLeftAtGateway,
  rememberLeftAtGateway,
  type GivingOption,
} from './money';
import { giveSchema, offerSchema, toCheckoutRequest } from './schemas';

const opt = (o: Partial<GivingOption>): GivingOption => ({
  id: crypto.randomUUID(),
  label: null,
  amount_cents: 10000,
  currency: 'ZAR',
  frequency: null,
  sort_order: 0,
  is_default: false,
  ...o,
});

describe('suggested amounts', () => {
  const options = [
    opt({ amount_cents: 50000, sort_order: 3 }),
    opt({ amount_cents: 10000, sort_order: 1 }),
    opt({ amount_cents: 25000, sort_order: 2, is_default: true }),
    opt({ amount_cents: 2500, sort_order: 0, frequency: 'monthly' }),
    opt({ amount_cents: 10000, sort_order: 5, frequency: 'monthly' }), // duplicate amount
    opt({ amount_cents: 999, currency: 'USD' }),
  ];
  it('filters by frequency and currency, sorts, and removes duplicate amounts', () => {
    expect(optionsFor(options, 'once').map((o) => o.amount_cents)).toEqual([10000, 25000, 50000]);
    expect(optionsFor(options, 'monthly').map((o) => o.amount_cents)).toEqual([2500, 10000, 25000, 50000]);
  });
  it('picks the default option, else the first', () => {
    expect(defaultOption(optionsFor(options, 'once'))?.amount_cents).toBe(25000);
    expect(defaultOption([opt({ amount_cents: 7000 })])?.amount_cents).toBe(7000);
    expect(defaultOption([])).toBeUndefined();
  });
});

describe('amounts', () => {
  it('validates online limits', () => {
    expect(amountError(null)).toMatch(/Enter an amount/);
    expect(amountError(MIN_GIFT_CENTS - 1)).toMatch(/minimum/);
    expect(amountError(MIN_GIFT_CENTS)).toBeNull();
    expect(amountError(MAX_GIFT_CENTS)).toBeNull();
    expect(amountError(MAX_GIFT_CENTS + 1)).toMatch(/maximum/);
  });
  it('round-trips cents to the input format', () => {
    expect(centsToInput(25000)).toBe('250');
    expect(centsToInput(25050)).toBe('250.50');
    expect(centsToInput(5)).toBe('0.05');
    expect(centsToInput(null)).toBe('');
  });
  it('describes gifts', () => {
    expect(describeGift(25000, 'ZAR', 'monthly')).toMatch(/250.*a month/);
    expect(describeGift(25000, 'ZAR', 'annual')).toMatch(/a year/);
    expect(describeGift(25000, 'ZAR', 'once')).toMatch(/once/);
  });
});

describe('give form', () => {
  const base = {
    frequency: 'monthly' as const,
    category_id: '0ccda8fa-b781-43fe-b62c-52c372a5ba88',
    project_id: '',
    amount: '250.50',
    first_name: ' Thandi ',
    last_name: 'Nkosi',
    email: 'Thandi@Example.com',
    phone: '',
    country: '',
    display: 'public_name' as const,
    receive_updates: true,
  };
  it('produces the exact create-checkout request in integer cents', () => {
    const v = giveSchema.parse(base);
    expect(toCheckoutRequest(v)).toEqual({
      amount_cents: 25050,
      currency: 'ZAR',
      frequency: 'monthly',
      category_id: base.category_id,
      donor: {
        first_name: 'Thandi',
        last_name: 'Nkosi',
        email: 'thandi@example.com',
      },
      display_publicly: true,
      receive_updates: true,
    });
  });
  it('includes optional fields only when given', () => {
    const v = giveSchema.parse({
      ...base,
      project_id: '00000000-0000-4000-a000-000000000101',
      phone: '+27 82 000 0000',
      country: 'Kenya',
    });
    const r = toCheckoutRequest(v);
    expect(r.project_id).toBe('00000000-0000-4000-a000-000000000101');
    expect(r.donor).toMatchObject({
      phone: '+27 82 000 0000',
      country: 'Kenya',
    });
  });
  it('rejects bad amounts, a missing category and invalid contact details', () => {
    for (const amount of ['', 'abc', '9.99', '250.555', '-5', '1e3', '600000']) {
      expect(giveSchema.safeParse({ ...base, amount }).success, amount).toBe(false);
    }
    expect(giveSchema.safeParse({ ...base, category_id: '' }).success).toBe(false);
    expect(giveSchema.safeParse({ ...base, email: 'nope' }).success).toBe(false);
    expect(giveSchema.safeParse({ ...base, phone: 'call me' }).success).toBe(false);
    expect(giveSchema.safeParse({ ...base, frequency: 'weekly' }).success).toBe(false);
  });
});

describe('initial selection from the URL', () => {
  const categories = [
    { id: 'c1', slug: 'media-broadcast' },
    { id: 'c2', slug: 'prayer' },
  ];
  const projects = [{ id: 'p1', slug: 'general-ministry-support' }];
  it('accepts slugs or ids and ignores unknown values', () => {
    expect(
      resolveInitialSelection({
        categoryParam: 'prayer',
        projectParam: 'p1',
        frequencyParam: 'monthly',
        categories,
        projects,
      }),
    ).toEqual({
      categoryId: 'c2',
      projectId: 'p1',
      frequency: 'monthly',
    });
    expect(
      resolveInitialSelection({
        categoryParam: 'x',
        projectParam: 'y',
        frequencyParam: 'weekly',
        categories,
        projects,
      }),
    ).toEqual({
      categoryId: '',
      projectId: '',
      frequency: 'once',
    });
  });
});

describe('return page phases', () => {
  it('only shows paid when the server says paid; times out to "delayed", never to paid', () => {
    expect(returnPhase(undefined, 0, 45000)).toBe('confirming');
    expect(returnPhase('pending', 44999, 45000)).toBe('confirming');
    expect(returnPhase('pending', 45000, 45000)).toBe('delayed');
    expect(returnPhase(undefined, 90000, 45000)).toBe('delayed');
    expect(returnPhase('paid', 1, 45000)).toBe('paid');
    expect(returnPhase('failed', 1, 45000)).toBe('failed');
    expect(returnPhase('refunded', 1, 45000)).toBe('other');
  });
});

describe('history', () => {
  const now = Date.parse('2026-12-18T12:00:00Z');
  it('hides abandoned checkouts but keeps recent pending and settled gifts', () => {
    const rows = [
      {
        id: 'a',
        status: 'pending' as const,
        created_at: '2026-12-18T11:00:00Z',
      },
      {
        id: 'b',
        status: 'pending' as const,
        created_at: '2026-12-16T10:00:00Z',
      },
      { id: 'c', status: 'paid' as const, created_at: '2026-01-01T10:00:00Z' },
      {
        id: 'd',
        status: 'failed' as const,
        created_at: '2026-01-01T10:00:00Z',
      },
    ];
    expect(visibleHistory(rows, now).map((r) => r.id)).toEqual(['a', 'c', 'd']);
    // A checkout the donor left at the gateway in this browser is hidden at once, but only while it is pending.
    expect(visibleHistory(rows, now, new Set(['a', 'c'])).map((r) => r.id)).toEqual(['c', 'd']);
    expect(visibleHistory([{ id: 'x', status: 'pending' as const, created_at: '2026-12-18T09:59:00Z' }], now)).toEqual([]);
    // Closed unpaid by the reconcile job: hidden. Cancelled for any other reason: shown. Paid late: shown.
    const closed = [
      { id: 'e', status: 'cancelled' as const, created_at: '2026-12-01T10:00:00Z', abandoned_at: '2026-12-08T10:00:00Z' },
      { id: 'f', status: 'cancelled' as const, created_at: '2026-12-01T10:00:00Z', abandoned_at: null },
      { id: 'g', status: 'paid' as const, created_at: '2026-12-01T10:00:00Z', abandoned_at: '2026-12-08T10:00:00Z' },
    ];
    expect(visibleHistory(closed, now).map((r) => r.id)).toEqual(['f', 'g']);
  });

  describe('regular gifts', () => {
    const sub = (id: string, status: 'pending' | 'active' | 'past_due' | 'paused' | 'cancelled', started_at: string | null = null) => ({
      id,
      status,
      created_at: '2026-12-18T11:00:00Z',
      started_at,
    });
    const don = (id: string, subscription_id: string, status: 'pending' | 'paid' | 'failed', created_at = '2026-12-18T11:00:00Z') => ({
      id,
      subscription_id,
      status,
      created_at,
    });
    it('does not list an abandoned, failed or left-at-gateway monthly checkout as a regular gift', () => {
      const subs = [
        sub('active', 'active', '2026-12-18T11:01:00Z'),
        sub('fresh', 'pending'),
        sub('stale', 'pending'),
        sub('failedFirst', 'pending'),
        sub('left', 'pending'),
        sub('orphan', 'pending'),
      ];
      const dons = [
        don('d-active', 'active', 'paid'),
        don('d-fresh', 'fresh', 'pending'),
        don('d-stale', 'stale', 'pending', '2026-12-18T08:00:00Z'),
        don('d-failed', 'failedFirst', 'failed'),
        don('d-left', 'left', 'pending'),
      ];
      const r = partitionSubscriptions(subs, dons, now, new Set(['d-left']));
      expect(r.current.map((s) => s.id)).toEqual(['active', 'fresh']);
      expect(r.ended).toEqual([]);
    });
    it('uses the first charge, not a later failed renewal, and keeps past-due gifts visible', () => {
      const r = partitionSubscriptions(
        [sub('s', 'past_due', '2026-11-18T11:00:00Z')],
        [don('renewal', 's', 'failed', '2026-12-18T11:00:00Z'), don('first', 's', 'paid', '2026-11-18T11:00:00Z')],
        now,
      );
      expect(r.current.map((s) => s.id)).toEqual(['s']);
    });
    it('lists cancelled gifts as ended only if they ever started', () => {
      const r = partitionSubscriptions(
        [sub('started', 'cancelled', '2026-11-18T11:00:00Z'), sub('never', 'cancelled')],
        [don('a', 'started', 'paid'), don('b', 'never', 'pending')],
        now,
      );
      expect(r.ended.map((s) => s.id)).toEqual(['started']);
      expect(r.current).toEqual([]);
    });
  });

  it('remembers checkouts left at the gateway (bounded, de-duplicated, tolerant of bad storage)', () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    rememberLeftAtGateway('r1', storage);
    rememberLeftAtGateway('r1', storage);
    for (let i = 0; i < 60; i++) rememberLeftAtGateway(`x${i}`, storage);
    const set = readLeftAtGateway(storage);
    expect(set.size).toBe(50);
    expect(set.has('x59')).toBe(true);
    expect(set.has('r1')).toBe(false);
    expect(readLeftAtGateway({ getItem: () => '{not json' }).size).toBe(0);
    expect(readLeftAtGateway(null).size).toBe(0);
  });
  it('totals paid gifts net of refunds, per currency', () => {
    const t = totalsByCurrency([
      {
        status: 'paid',
        amount_cents: 25000,
        refunded_amount_cents: 5000,
        currency: 'ZAR',
      },
      {
        status: 'refunded',
        amount_cents: 1000,
        refunded_amount_cents: 1000,
        currency: 'ZAR',
      },
      {
        status: 'pending',
        amount_cents: 99999,
        refunded_amount_cents: 0,
        currency: 'ZAR',
      },
      {
        status: 'failed',
        amount_cents: 99999,
        refunded_amount_cents: 0,
        currency: 'ZAR',
      },
      {
        status: 'paid',
        amount_cents: 300,
        refunded_amount_cents: 0,
        currency: 'USD',
      },
    ]);
    expect(Object.fromEntries(t)).toEqual({ ZAR: 20000, USD: 300 });
  });
});

describe('copy helpers', () => {
  it('calms an all-caps title, leaves mixed case alone', () => {
    expect(calmTitle('PARTNER WITH THE VISION')).toBe('Partner with the vision');
    expect(calmTitle('Partner with the vision')).toBe('Partner with the vision');
    expect(calmTitle('TV')).toBe('TV');
  });
});

describe('partnership offer form', () => {
  it('requires a message and a valid type', () => {
    const ok = {
      full_name: 'A',
      email: 'a@b.co',
      phone: '',
      organisation: '',
      offer_type: 'equipment',
      partnership_category_id: '',
      message: 'A camera',
      receive_updates: false,
    };
    expect(offerSchema.safeParse(ok).success).toBe(true);
    expect(offerSchema.safeParse({ ...ok, message: 'hi' }).success).toBe(false);
    expect(offerSchema.safeParse({ ...ok, offer_type: 'money' }).success).toBe(false);
  });
});

describe('hosted checkout form', () => {
  it('posts every signed field, in order, without interpreting markup', () => {
    const submitted: HTMLFormElement[] = [];
    const origSubmit = HTMLFormElement.prototype.submit;
    HTMLFormElement.prototype.submit = function (this: HTMLFormElement) {
      submitted.push(this);
    };
    try {
      const form = submitHostedCheckout({
        url: 'https://sandbox.payfast.co.za/eng/process',
        method: 'POST',
        fields: {
          merchant_id: '1',
          item_name: '"><img src=x onerror=alert(1)>',
          signature: 'abc',
        },
      });
      expect(submitted).toHaveLength(1);
      expect(form.method).toBe('post');
      expect(form.action).toBe('https://sandbox.payfast.co.za/eng/process');
      const inputs = [...form.querySelectorAll('input')];
      expect(inputs.map((i) => [i.name, i.value])).toEqual([
        ['merchant_id', '1'],
        ['item_name', '"><img src=x onerror=alert(1)>'],
        ['signature', 'abc'],
      ]);
      expect(form.querySelector('img')).toBeNull();
    } finally {
      HTMLFormElement.prototype.submit = origSubmit;
    }
  });
});
