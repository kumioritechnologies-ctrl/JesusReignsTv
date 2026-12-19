import { formatDate, formatMoney, SITE_NAME } from '@/lib/utils';

export interface ReceiptData {
  receipt_number: string | null;
  status: string;
  paid_at: string | null;
  donor_name: string | null;
  donor_email: string | null;
  amount_cents: number;
  refunded_amount_cents: number;
  currency: string;
  frequency: string;
  provider: string;
  provider_payment_id: string | null;
  category_name: string | null;
  project_name: string | null;
  id: string;
}

function esc(value: string) {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

const PROVIDER_LABEL: Record<string, string> = {
  payfast: 'Card (PayFast)',
  yoco: 'Card (Yoco)',
  peach_payments: 'Card (Peach Payments)',
  paypal: 'PayPal',
  eft: 'EFT / bank transfer',
  manual: 'Recorded manually',
};

export function providerLabel(p: string) {
  return PROVIDER_LABEL[p] ?? p;
}

export function frequencyLabel(f: string) {
  return f === 'once' ? 'Once-off' : f === 'monthly' ? 'Monthly' : f === 'annual' ? 'Annual' : f;
}

/** Rows shown on a receipt, in order. Pure, so the dialog and the printed copy agree. */
export function receiptRows(d: ReceiptData): [string, string][] {
  const rows: [string, string][] = [
    ['Receipt number', d.receipt_number ?? 'Not issued (gift not paid)'],
    ['Date received', d.paid_at ? formatDate(d.paid_at) : '—'],
    ['Received from', d.donor_name ?? '—'],
    ['Email', d.donor_email ?? '—'],
    ['Amount', formatMoney(d.amount_cents, d.currency)],
    ['Type of gift', frequencyLabel(d.frequency)],
    ['Partnership category', d.category_name ?? '—'],
    ['Project', d.project_name ?? '—'],
    ['Payment method', providerLabel(d.provider)],
    ['Payment reference', d.provider_payment_id ?? d.id],
  ];
  if (d.refunded_amount_cents > 0) rows.push(['Refunded', formatMoney(d.refunded_amount_cents, d.currency)]);
  return rows;
}

/** A standalone, printable HTML receipt. Every value is escaped. */
export function receiptHtml(d: ReceiptData): string {
  const rows = receiptRows(d)
    .map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`)
    .join('');
  const title = `${SITE_NAME} receipt ${d.receipt_number ?? ''}`.trim();
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>body{font:15px/1.6 system-ui,sans-serif;color:#10131C;max-width:640px;margin:40px auto;padding:0 20px}
h1{font:400 28px Georgia,serif;margin:0 0 4px}p{color:#5F6370;margin:0 0 24px}
table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:8px 0;border-bottom:1px solid #E2DFD5;vertical-align:top}
th{width:40%;font-weight:600}.note{margin-top:24px;font-size:13px}</style></head>
<body><h1>${esc(SITE_NAME)}</h1><p>Receipt for a voluntary gift${d.status === 'refunded' ? ' (refunded)' : ''}</p>
<table>${rows}</table>
<p class="note">Thank you for partnering with the ministry.</p></body></html>`;
}
