import { useEffect, useRef, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { createPortal } from 'react-dom';
import { Printer } from 'lucide-react';
import { Button, ButtonLink } from '@/components/ui';
import { formatDate, formatMoney } from '@/lib/utils';
import { FREQUENCY_LABEL, STATUS_LABEL } from '../money';
import type { DonationRow } from '../queries';

const PRINT_CSS = `
@media print {
  body > *:not(#giving-receipt-print) { display: none !important; }
  #giving-receipt-print { position: static !important; inset: auto !important; overflow: visible !important; background: #fff !important; }
  #giving-receipt-print::backdrop { display: none !important; }
  #giving-receipt-print .no-print { display: none !important; }
  @page { margin: 18mm; }
}`;

const PROVIDER_LABEL: Record<string, string> = {
  payfast: 'Online payment (PayFast)',
  yoco: 'Card (Yoco)',
  peach_payments: 'Card (Peach Payments)',
  paypal: 'PayPal',
  eft: 'Bank transfer (EFT)',
  manual: 'Recorded by the ministry',
};

/**
 * A printable receipt for one gift, shown full-screen over the page as a native modal <dialog> (showModal): the
 * browser makes the rest of the page inert, keeps keyboard focus inside, and Escape closes it (back to `backTo`).
 * Focus returns to whatever opened it. Rendered in a portal so that printing shows only the receipt.
 * Every figure comes from the donation row the database holds; nothing is computed here except formatting.
 */
export function ReceiptView({ donation: d, backTo }: { donation: DonationRow; backTo: string }) {
  const refunded = d.refunded_amount_cents > 0;
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    const el = dialog.current;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (el && !el.open) el.showModal();
    heading.current?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
      if (el?.open) el.close();
      // The opener (the "View receipt" link) normally stays mounted: put the keyboard user back where they were.
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  const close = () => navigate(backTo);

  return createPortal(
    <dialog
      ref={dialog}
      id="giving-receipt-print"
      className="on-light fixed inset-0 m-0 h-full max-h-none w-full max-w-none overflow-y-auto border-0 bg-ivory p-0 text-ink backdrop:bg-ink/60"
      aria-labelledby="receipt-title"
      onCancel={(e) => {
        // Escape: leave the receipt the same way as "Back to my giving" (the route owns whether it is shown).
        e.preventDefault();
        close();
      }}
    >
      <style>{PRINT_CSS}</style>
      <div className="mx-auto max-w-2xl px-5 py-10 md:py-16">
        <div className="no-print mb-10 flex flex-wrap gap-3">
          <Button onClick={() => window.print()}>
            <Printer className="h-4 w-4" aria-hidden="true" />
            Print or save as PDF
          </Button>
          <ButtonLink to={backTo} variant="outline">
            Back to my giving
          </ButtonLink>
        </div>

        <article className="rounded-frame border border-ink/15 bg-white p-6 md:p-10">
          <header className="flex flex-col gap-1 border-b border-ink/10 pb-6">
            <p className="font-display text-xl">Jesus Reigns TV</p>
            <h1 id="receipt-title" ref={heading} tabIndex={-1} className="text-3xl focus:outline-none">
              Donation receipt
            </h1>
            <p className="text-sm text-mist-600">Receipt number {d.receipt_number}</p>
          </header>
          <dl className="divide-y divide-ink/10 text-sm">
            <Row term="Received from">{d.donor_name ?? '—'}</Row>
            {d.donor_email && <Row term="Email">{d.donor_email}</Row>}
            <Row term="Date received">{formatDate(d.paid_at)}</Row>
            <Row term="Amount">
              <span className="font-semibold">{formatMoney(d.amount_cents, d.currency)}</span>
            </Row>
            <Row term="Type of gift">{d.subscription_id ? `${FREQUENCY_LABEL[d.frequency]} partnership` : 'Once-off gift'}</Row>
            <Row term="Partnership category">{d.partnership_categories?.name ?? '—'}</Row>
            {d.projects?.name && <Row term="Project">{d.projects.name}</Row>}
            <Row term="Payment method">{PROVIDER_LABEL[d.provider] ?? d.provider}</Row>
            {refunded && (
              <Row term="Refunded">
                {formatMoney(d.refunded_amount_cents, d.currency)}
                {d.refunded_at ? ` on ${formatDate(d.refunded_at)}` : ''}
              </Row>
            )}
            <Row term="Status">{STATUS_LABEL[d.status]}</Row>
          </dl>
          <p className="mt-8 text-xs leading-5 text-mist-600">
            Thank you for your gift. This is a donation: no goods or services were provided in return. This receipt is generated from the
            ministry’s records. [Placeholder] Ministry registration details and any tax-deductibility information will appear here once
            confirmed by the ministry.
          </p>
        </article>
      </div>
    </dialog>,
    document.body,
  );
}

function Row({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-4 py-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
      <dt className="text-mist-600">{term}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}
