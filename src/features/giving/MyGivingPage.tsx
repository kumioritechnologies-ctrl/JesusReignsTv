import { useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Badge,
  Button,
  ButtonLink,
  CheckboxField,
  ConfirmDialog,
  Dialog,
  EmptyState,
  ErrorState,
  FormMessage,
  Seo,
  Skeleton,
  TextAreaField,
  useToast,
} from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { errorMessage, formatDate, formatMoney } from '@/lib/utils';
import { PaymentApiError } from './api';
import { ChoiceGroup } from './components/ChoiceGroup';
import { ReceiptView } from './components/ReceiptView';
import {
  describeGift,
  partitionSubscriptions,
  readLeftAtGateway,
  STATUS_LABEL,
  STATUS_TONE,
  SUBSCRIPTION_LABEL,
  SUBSCRIPTION_TONE,
  totalsByCurrency,
  visibleHistory,
} from './money';
import {
  type DonationRow,
  type PartnerRow,
  type RefundRequestRow,
  type SubscriptionRow,
  useCancelRecurringGift,
  useMyGiving,
  useRequestRefund,
  useUpdatePartnerPreferences,
} from './queries';

const link = 'text-gold-700 underline underline-offset-4';

export default function MyGivingPage() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const q = useMyGiving(user?.id);
  const receiptId = params.get('receipt');
  const [leftAtGateway] = useState(readLeftAtGateway);

  if (q.isLoading) {
    return (
      <div aria-busy="true" className="space-y-6">
        <Seo title="Partnership and giving" noindex />
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-40" />
        <Skeleton className="h-64" />
      </div>
    );
  }
  if (q.isError || !q.data) {
    return (
      <>
        <Seo title="Partnership and giving" noindex />
        <ErrorState title="Your giving did not load" onRetry={() => q.refetch()}>
          We could not load your partnership and giving details. Check your connection and try again.
        </ErrorState>
      </>
    );
  }

  const { partner, donations, subscriptions, refunds } = q.data;
  const receipt = receiptId ? donations.find((d) => d.id === receiptId && d.receipt_number) : undefined;
  // "Now" is when this data was loaded, so the view is stable across re-renders and refreshes with the data.
  const now = q.dataUpdatedAt;
  const history = visibleHistory(donations, now, leftAtGateway);
  const recurring = partitionSubscriptions(subscriptions, donations, now, leftAtGateway);
  const totals = totalsByCurrency(donations);
  const nothingYet = !partner && history.length === 0 && recurring.current.length === 0 && recurring.ended.length === 0;

  return (
    <>
      <Seo title="Partnership and giving" noindex />
      {receipt && <ReceiptView donation={receipt} backTo="/member/giving" />}

      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl">Partnership and giving</h1>
          <p className="mt-2 text-mist-600">Your gifts, receipts and regular giving. Giving is always voluntary.</p>
        </div>
        <ButtonLink to="/give" variant="primary" className="self-start sm:self-auto">
          Give
        </ButtonLink>
      </div>

      {receiptId && !receipt && (
        <div className="mt-6">
          <FormMessage tone="info">That receipt is not available. Receipts appear once a payment has been confirmed.</FormMessage>
        </div>
      )}

      {nothingYet ? (
        <EmptyState
          title="You have not given through the website yet"
          action={
            <ButtonLink to="/partner" variant="outline">
              Learn about partnership
            </ButtonLink>
          }
        >
          When you give while signed in, your receipts, regular gifts and partner details appear here. Gifts made without signing in are not
          linked to your account automatically; contact the ministry if you would like them added.
        </EmptyState>
      ) : (
        <div className="mt-10 flex flex-col gap-14">
          {partner && (
            <PartnerProfile
              key={`${partner.receive_updates}-${partner.display_preference}`}
              partner={partner}
              totals={totals}
              userId={user?.id}
            />
          )}
          <RecurringGifts current={recurring.current} ended={recurring.ended} userId={user?.id} />
          <History donations={history} refunds={refunds} userId={user?.id} />
        </div>
      )}
    </>
  );
}

function SectionTitle({ id, children, lede }: { id: string; children: ReactNode; lede?: ReactNode }) {
  return (
    <div className="mb-5">
      <h2 id={id} className="text-2xl">
        {children}
      </h2>
      {lede && <p className="mt-1 text-sm text-mist-600">{lede}</p>}
    </div>
  );
}

function PartnerProfile({ partner, totals, userId }: { partner: PartnerRow; totals: Map<string, number>; userId: string | undefined }) {
  const update = useUpdatePartnerPreferences(userId);
  const toast = useToast();
  const [receive, setReceive] = useState(partner.receive_updates);
  const [display, setDisplay] = useState<'public_name' | 'anonymous'>(partner.display_preference);
  const dirty = receive !== partner.receive_updates || display !== partner.display_preference;

  return (
    <section aria-labelledby="partner-heading">
      <SectionTitle id="partner-heading">Partner profile</SectionTitle>
      <div className="grid gap-10 md:grid-cols-2">
        <dl className="border-t hairline text-sm">
          <Detail term="Name">{partner.full_name}</Detail>
          <Detail term="Email">{partner.email}</Detail>
          <Detail term="Category">{partner.partnership_categories?.name ?? 'Not chosen'}</Detail>
          <Detail term="Partner since">{formatDate(partner.started_at)}</Detail>
          <Detail term="Status">
            <Badge tone={partner.status === 'active' ? 'success' : 'neutral'}>
              {partner.status === 'active' ? 'Active' : partner.status === 'paused' ? 'Paused' : 'Inactive'}
            </Badge>
          </Detail>
          {[...totals.entries()].map(([currency, cents]) => (
            <Detail key={currency} term={totals.size > 1 ? `Given (${currency})` : 'Given in total'}>
              {formatMoney(cents, currency)}
            </Detail>
          ))}
        </dl>

        <form
          className="flex flex-col gap-6"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await update.mutateAsync({
                partnerId: partner.id,
                receive_updates: receive,
                display_preference: display,
              });
              toast.success('Your partner preferences have been saved.');
            } catch {
              /* shown below */
            }
          }}
        >
          <h3 className="font-sans text-base font-semibold">Communication and acknowledgement</h3>
          <CheckboxField label="Send me partner updates by email" checked={receive} onChange={(e) => setReceive(e.target.checked)} />
          <ChoiceGroup
            legend="How should my gifts be acknowledged?"
            name="display_preference"
            layout="stack"
            value={display}
            onChange={setDisplay}
            choices={[
              { value: 'anonymous', label: 'Anonymously' },
              { value: 'public_name', label: 'With my name' },
            ]}
          />
          <div aria-live="polite">
            {update.isError && (
              <FormMessage tone="error">{errorMessage(update.error, 'We could not save your preferences. Please try again.')}</FormMessage>
            )}
          </div>
          <div>
            <Button type="submit" loading={update.isPending} disabled={!dirty}>
              Save preferences
            </Button>
          </div>
        </form>
      </div>
    </section>
  );
}

function Detail({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-3 border-b hairline py-3">
      <dt className="text-mist-600">{term}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

function RecurringGifts({ current, ended, userId }: { current: SubscriptionRow[]; ended: SubscriptionRow[]; userId: string | undefined }) {
  const cancel = useCancelRecurringGift(userId);
  const toast = useToast();
  const [target, setTarget] = useState<SubscriptionRow | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  // Ignore a second confirm that arrives before the button re-renders as busy (double-click): one gateway call.
  const cancelling = useRef(false);

  async function confirmCancel() {
    if (!target || cancelling.current) return;
    cancelling.current = true;
    setError(null);
    try {
      await cancel.mutateAsync({
        subscriptionId: target.id,
        reason: reason.trim() || undefined,
      });
      toast.success('Your regular gift has been cancelled. No further payments will be taken.');
      setTarget(null);
      setReason('');
    } catch (e) {
      setError(e instanceof PaymentApiError ? e.message : 'We could not cancel this gift. Please try again.');
    } finally {
      cancelling.current = false;
    }
  }

  return (
    <section aria-labelledby="recurring-heading">
      <SectionTitle id="recurring-heading" lede="Monthly and annual gifts. Cancel at any time; there is no fee.">
        Regular giving
      </SectionTitle>
      {current.length === 0 ? (
        <p className="text-mist-600">
          You have no active regular gifts.{' '}
          <Link to="/give?frequency=monthly" className={link}>
            Set up monthly giving
          </Link>
        </p>
      ) : (
        <ul className="border-t hairline">
          {current.map((s) => (
            <li key={s.id} className="flex flex-col gap-4 border-b hairline py-5 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <p className="text-lg font-semibold">{describeGift(s.amount_cents, s.currency, s.frequency)}</p>
                <p className="mt-1 text-sm text-mist-600">
                  {s.partnership_categories?.name ?? 'Partnership'}
                  {s.projects?.name ? ` · ${s.projects.name}` : ''}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                  <Badge tone={SUBSCRIPTION_TONE[s.status]}>{SUBSCRIPTION_LABEL[s.status]}</Badge>
                  {s.started_at && <span className="text-mist-600">Since {formatDate(s.started_at)}</span>}
                  {s.next_billing_date && s.status !== 'pending' && (
                    <span className="text-mist-600">Next payment around {formatDate(s.next_billing_date)}</span>
                  )}
                </div>
                {s.status === 'past_due' && (
                  <p className="mt-2 text-sm text-danger">
                    The last payment did not go through. The payment provider will try again, or you can cancel and set up a new gift.
                  </p>
                )}
                {s.cancel_requested_at && (
                  <p className="mt-2 text-sm text-warning">
                    You asked to cancel this gift on {formatDate(s.cancel_requested_at)}. We are confirming it with the payment provider.
                  </p>
                )}
              </div>
              <Button variant="outline" size="sm" className="shrink-0 self-start" onClick={() => setTarget(s)}>
                {s.cancel_requested_at ? 'Try cancelling again' : 'Cancel this gift'}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {ended.length > 0 && (
        <details className="mt-6 text-sm">
          <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold">Ended regular gifts ({ended.length})</summary>
          <ul className="mt-2 space-y-2 text-mist-600">
            {ended.map((s) => (
              <li key={s.id}>
                {describeGift(s.amount_cents, s.currency, s.frequency)}, {s.partnership_categories?.name ?? 'Partnership'}: cancelled{' '}
                {formatDate(s.cancelled_at)}
              </li>
            ))}
          </ul>
        </details>
      )}

      <ConfirmDialog
        open={!!target}
        title="Cancel this regular gift?"
        confirmLabel={target?.frequency === 'annual' ? 'Cancel annual giving' : 'Cancel monthly giving'}
        cancelLabel="Keep giving"
        destructive
        loading={cancel.isPending}
        onConfirm={confirmCancel}
        onClose={() => {
          if (cancel.isPending) return;
          setTarget(null);
          setError(null);
        }}
      >
        {target && (
          <div className="flex flex-col gap-4">
            <p>
              No further payments of {describeGift(target.amount_cents, target.currency, target.frequency)} will be taken. Gifts already
              made are not affected. You can start a new gift at any time.
            </p>
            <TextAreaField
              label="Would you like to tell us why?"
              optional
              rows={3}
              maxLength={1000}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <div aria-live="polite">{error && <FormMessage tone="error">{error}</FormMessage>}</div>
          </div>
        )}
      </ConfirmDialog>
    </section>
  );
}

function History({ donations, refunds, userId }: { donations: DonationRow[]; refunds: RefundRequestRow[]; userId: string | undefined }) {
  const [refundFor, setRefundFor] = useState<DonationRow | null>(null);
  const refundByDonation = new Map<string, RefundRequestRow>();
  for (const r of refunds) if (!refundByDonation.has(r.donation_id)) refundByDonation.set(r.donation_id, r);

  return (
    <section aria-labelledby="history-heading">
      <SectionTitle id="history-heading" lede="Receipts are available once the payment provider has confirmed a payment.">
        Giving history
      </SectionTitle>
      {donations.length === 0 ? (
        <p className="text-mist-600">Your gifts will be listed here.</p>
      ) : (
        <>
          <ul className="border-t hairline md:hidden" aria-label="Your gifts, newest first">
            {donations.map((d) => {
              const rr = refundByDonation.get(d.id);
              return (
                <li key={d.id} className="border-b hairline py-4 text-sm">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold">{formatMoney(d.amount_cents, d.currency)}</p>
                      <p className="text-mist-600">{formatDate(d.paid_at ?? d.created_at)}</p>
                    </div>
                    <Badge tone={STATUS_TONE[d.status]}>{STATUS_LABEL[d.status]}</Badge>
                  </div>
                  <p className="mt-1">{d.partnership_categories?.name ?? 'Gift'}</p>
                  <p className="text-xs text-mist-600">{giftMeta(d)}</p>
                  {rr && (
                    <p className="mt-1 text-xs text-warning">
                      Refund request: {rr.status}
                      {rr.review_note ? ` (${rr.review_note})` : ''}
                    </p>
                  )}
                  <GiftActions d={d} rr={rr} onRefund={setRefundFor} />
                </li>
              );
            })}
          </ul>
          <div className="hidden md:block">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Your gifts, newest first</caption>
              <thead>
                <tr className="border-b border-ink/15 text-mist-600">
                  <th scope="col" className="py-3 pr-4 font-semibold">
                    Date
                  </th>
                  <th scope="col" className="py-3 pr-4 font-semibold">
                    Gift
                  </th>
                  <th scope="col" className="py-3 pr-4 text-right font-semibold">
                    Amount
                  </th>
                  <th scope="col" className="py-3 pr-4 font-semibold">
                    Status
                  </th>
                  <th scope="col" className="py-3 font-semibold">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {donations.map((d) => {
                  const rr = refundByDonation.get(d.id);
                  return (
                    <tr key={d.id} className="border-b hairline align-top">
                      <td className="whitespace-nowrap py-3.5 pr-4">{formatDate(d.paid_at ?? d.created_at)}</td>
                      <td className="py-3.5 pr-4">
                        <span className="block">{d.partnership_categories?.name ?? 'Gift'}</span>
                        <span className="block text-xs text-mist-600">{giftMeta(d)}</span>
                        {rr && (
                          <span className="mt-1 block text-xs text-warning">
                            Refund request: {rr.status}
                            {rr.review_note ? ` (${rr.review_note})` : ''}
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap py-3.5 pr-4 text-right tabular-nums">{formatMoney(d.amount_cents, d.currency)}</td>
                      <td className="py-3.5 pr-4">
                        <Badge tone={STATUS_TONE[d.status]}>{STATUS_LABEL[d.status]}</Badge>
                      </td>
                      <td className="py-3.5">
                        <GiftActions d={d} rr={rr} onRefund={setRefundFor} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
      <RefundDialog donation={refundFor} userId={userId} onClose={() => setRefundFor(null)} />
    </section>
  );
}

function giftMeta(d: DonationRow) {
  return [
    d.subscription_id ? (d.frequency === 'annual' ? 'Annual gift' : 'Monthly gift') : 'Once-off',
    d.projects?.name,
    d.receipt_number,
    d.refunded_amount_cents > 0 && d.status === 'paid' ? `${formatMoney(d.refunded_amount_cents, d.currency)} refunded` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

function GiftActions({ d, rr, onRefund }: { d: DonationRow; rr: RefundRequestRow | undefined; onRefund: (d: DonationRow) => void }) {
  const canReceipt = !!d.receipt_number && (d.status === 'paid' || d.status === 'refunded');
  const canRefund = d.status === 'paid' && d.refunded_amount_cents === 0 && !rr;
  if (!canReceipt && !canRefund) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-5">
      {canReceipt && (
        <Link to={`?receipt=${d.id}`} className={`${link} inline-flex min-h-11 items-center whitespace-nowrap`}>
          View receipt<span className="sr-only"> {d.receipt_number}</span>
        </Link>
      )}
      {canRefund && (
        <button
          type="button"
          onClick={() => onRefund(d)}
          className="inline-flex min-h-11 items-center whitespace-nowrap text-mist-600 underline underline-offset-4 hover:text-ink"
        >
          Ask about a refund
        </button>
      )}
    </div>
  );
}

function RefundDialog({ donation, userId, onClose }: { donation: DonationRow | null; userId: string | undefined; onClose: () => void }) {
  const request = useRequestRefund(userId);
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  // Ignore a second send that arrives before the button re-renders as busy (double-click): one request.
  const sending = useRef(false);
  const close = () => {
    if (request.isPending) return;
    setReason('');
    setError(null);
    onClose();
  };

  async function send() {
    if (!donation || sending.current) return;
    if (reason.trim().length < 5) {
      setError('Please tell us briefly why you are asking for a refund.');
      return;
    }
    sending.current = true;
    setError(null);
    try {
      await request.mutateAsync({
        donationId: donation.id,
        reason: reason.trim(),
      });
      toast.success('Your refund request has been sent to the finance team.');
      setReason('');
      onClose();
    } catch (e) {
      setError(errorMessage(e, 'We could not send your request. Please try again.'));
    } finally {
      sending.current = false;
    }
  }

  return (
    <Dialog
      open={!!donation}
      onClose={close}
      title="Ask about a refund"
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={close} disabled={request.isPending}>
            Close
          </Button>
          <Button onClick={send} loading={request.isPending}>
            Send refund request
          </Button>
        </>
      }
    >
      {donation && (
        <div className="flex flex-col gap-4 text-sm">
          <p className="text-mist-600">
            Gift of {formatMoney(donation.amount_cents, donation.currency)} on {formatDate(donation.paid_at)} ({donation.receipt_number}).
            The finance team reviews each request and replies by email. See the{' '}
            <Link to="/donation-policy" className={link}>
              donation policy
            </Link>{' '}
            for how refunds work.
          </p>
          <TextAreaField
            label="Reason"
            rows={4}
            maxLength={2000}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            error={error ?? undefined}
          />
        </div>
      )}
    </Dialog>
  );
}
