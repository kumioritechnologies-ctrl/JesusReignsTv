import { describe, expect, it } from 'vitest';
import { receiptHtml, receiptRows, type ReceiptData } from './receipt';

const base: ReceiptData = {
  id: '6f0c0c1e-4d1a-4f55-9a7a-1f7a6d6f7e21',
  receipt_number: 'JRTV-2026-000012',
  status: 'paid',
  paid_at: '2026-12-18T10:00:00Z',
  donor_name: 'Thandi Nkosi',
  donor_email: 'thandi@example.test',
  amount_cents: 25050,
  refunded_amount_cents: 0,
  currency: 'ZAR',
  frequency: 'once',
  provider: 'eft',
  provider_payment_id: 'JRTV 0821',
  category_name: 'Prayer Partner',
  project_name: null,
};

describe('receipt', () => {
  it('lists the key facts with money from integer cents', () => {
    const rows = Object.fromEntries(receiptRows(base));
    expect(rows['Receipt number']).toBe('JRTV-2026-000012');
    expect(rows['Amount']).toMatch(/250[.,]50/);
    expect(rows['Payment method']).toBe('EFT / bank transfer');
    expect(rows['Refunded']).toBeUndefined();
  });
  it('shows refunds when there are any', () => {
    expect(Object.fromEntries(receiptRows({ ...base, refunded_amount_cents: 5000 }))['Refunded']).toMatch(/50/);
  });
  it('escapes donor-supplied text in the printable copy', () => {
    const html = receiptHtml({ ...base, donor_name: '<img src=x onerror=alert(1)>' });
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });
});
