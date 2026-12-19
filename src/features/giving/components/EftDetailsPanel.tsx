import type { EftDetails } from '../queries';

/** Bank-transfer details from admin-editable site content. Rendered only when finance has enabled them. */
export function EftDetailsPanel({ details, className }: { details: EftDetails; className?: string }) {
  const rows: Array<[string, string]> = [
    ['Bank', details.bank_name],
    ['Account name', details.account_name],
    ['Account number', details.account_number],
    ['Branch code', details.branch_code],
  ];
  return (
    <section aria-labelledby="eft-heading" className={className}>
      <h2 id="eft-heading" className="text-xl">
        Give by bank transfer (EFT)
      </h2>
      <p className="mt-2 text-sm text-mist-600 [.surface-dark_&]:text-mist-400">
        You can also give directly from your bank. Bank transfers are recorded by the ministry’s finance team when they arrive. If you would
        like a receipt, send your name, email address and the transfer reference through the contact page.
      </p>
      <dl className="mt-4 border-t hairline text-sm">
        {rows
          .filter(([, v]) => v.trim() !== '')
          .map(([k, v]) => (
            <div key={k} className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-3 border-b hairline py-2.5">
              <dt className="font-semibold">{k}</dt>
              <dd className="min-w-0 break-words">{v}</dd>
            </div>
          ))}
      </dl>
      {details.reference_hint && <p className="mt-3 text-sm">Reference: {details.reference_hint}</p>}
    </section>
  );
}
