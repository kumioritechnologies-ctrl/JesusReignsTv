import { useState } from 'react';
import { AdminPageHeader, DataTable, Toolbar } from '@/components/admin/AdminKit';
import { Button, Dialog, FormMessage, Pagination, Seo, TextAreaField, useToast } from '@/components/ui';
import { formatDate, formatMoney, formatTime } from '@/lib/utils';
import { DetailList, FilterChips, FormErrorMessage, PanelHeading, ResultSummary, StatusBadge } from './shared/components';
import { useFinanceAction } from './finance/api';
import { DonationDialog } from './finance/components';
import {
  AUTO_RETRY_DAYS,
  canMarkHandled,
  canRetry,
  EVENT_STATE_LABEL,
  EVENT_STATE_TONE,
  eventFacts,
  explainProblem,
  PAYMENT_EVENT_PAGE_SIZE,
  paymentEventState,
  useOpenPaymentEventCount,
  usePaymentEvents,
  type PaymentEvent,
  type PaymentEventView,
} from './finance/paymentEvents';

const when = (iso: string) => `${formatDate(iso)}, ${formatTime(iso)}`;

function EventDetail({ event, onChanged, onOpenDonation }: { event: PaymentEvent; onChanged: (e: PaymentEvent) => void; onOpenDonation: (id: string) => void }) {
  const toast = useToast();
  const action = useFinanceAction();
  const [e, setE] = useState(event);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState<string | undefined>();
  const [busy, setBusy] = useState<'retry' | 'handle' | null>(null);
  const state = paymentEventState(e);
  const problem = explainProblem(e);
  const facts = eventFacts(e.payload);
  const update = (next: PaymentEvent) => {
    setE(next);
    onChanged(next);
  };

  async function retry() {
    setError(null);
    setBusy('retry');
    try {
      const res = await action.mutateAsync({ action: 'reprocess_payment_events', event_row_id: e.id });
      const still = 'needs_attention' in res ? res.needs_attention.find((n) => n.event_row_id === e.id) : undefined;
      if (still) {
        update({ ...e, processing_error: still.error });
        setError('The retry ran, but the notification still could not be processed. The reason is shown below.');
      } else {
        update({ ...e, processed_at: new Date().toISOString(), processing_error: null });
        toast.success('Notification processed. The gift has been updated.');
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function markHandled() {
    const text = note.trim();
    if (text.length < 5) {
      setNoteError('Say briefly what was done, in at least 5 characters.');
      return;
    }
    setNoteError(undefined);
    setError(null);
    setBusy('handle');
    try {
      const res = await action.mutateAsync({ action: 'mark_payment_event_handled', event_row_id: e.id, note: text });
      update({ ...e, handled_at: 'handled_at' in res ? res.handled_at : new Date().toISOString(), handled_note: text });
      toast.success('Marked as handled.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <StatusBadge value={state} tones={EVENT_STATE_TONE} label={EVENT_STATE_LABEL[state]} />
      </div>
      <FormErrorMessage message={error} />
      {state !== 'processed' && state !== 'handled' && (
        <FormMessage tone="info">
          <p className="font-semibold">{problem.summary}</p>
          <p className="mt-1">{problem.advice}</p>
        </FormMessage>
      )}
      <DetailList
        items={[
          { label: 'Received', value: when(e.received_at) },
          { label: 'Payment provider says', value: facts.gatewayStatus },
          { label: 'Amount in the notification', value: facts.amountCents === null ? null : formatMoney(facts.amountCents, 'ZAR'), hidden: facts.amountCents === null },
          { label: 'PayFast payment ID', value: facts.gatewayPaymentId, hidden: !facts.gatewayPaymentId },
          { label: 'Gift reference', value: facts.reference, hidden: !facts.reference },
          {
            label: 'Gift',
            value: e.donation_id ? (
              <button type="button" className="text-left font-semibold text-gold-700 underline" onClick={() => onOpenDonation(e.donation_id!)}>
                View the gift
              </button>
            ) : (
              'No gift matched'
            ),
          },
          { label: 'Processed', value: e.processed_at ? when(e.processed_at) : 'Not processed' },
          { label: 'Technical detail', value: e.processing_error ? <span className="break-all font-mono text-xs">{e.processing_error}</span> : null, hidden: !e.processing_error },
          { label: 'Finance alerted', value: e.attention_notified_at ? when(e.attention_notified_at) : null, hidden: !e.attention_notified_at },
          { label: 'Handled', value: e.handled_at ? when(e.handled_at) : null, hidden: !e.handled_at },
          { label: 'Handling note', value: e.handled_note ? <span className="whitespace-pre-wrap">{e.handled_note}</span> : null, hidden: !e.handled_note },
          { label: 'Notification ID', value: <span className="break-all font-mono text-xs">{e.event_id}</span> },
        ]}
      />

      {canRetry(e) && !e.handled_at && (
        <div className="border-t border-ink/10 pt-5">
          <PanelHeading>Retry</PanelHeading>
          <p className="mb-3 text-sm text-mist-600">
            Checks the notification with the payment provider again and applies it to the gift. Retrying is safe: a gift is never marked paid twice.
          </p>
          <Button onClick={retry} loading={busy === 'retry'} disabled={busy !== null}>
            Retry this notification
          </Button>
        </div>
      )}

      {canMarkHandled(e) && (
        <div className="border-t border-ink/10 pt-5">
          <PanelHeading>Mark as handled</PanelHeading>
          <p className="mb-3 text-sm text-mist-600">
            Use this once you have dealt with it another way, for example by refunding the payment in the PayFast dashboard. It only removes the notification from this
            list; it does not change any gift.
          </p>
          <TextAreaField
            label="What was done"
            hint="Kept on the record."
            rows={2}
            maxLength={1000}
            value={note}
            error={noteError}
            onChange={(ev) => setNote(ev.target.value)}
          />
          <div className="mt-3">
            <Button variant="outline" onClick={markHandled} loading={busy === 'handle'} disabled={busy !== null}>
              Mark as handled
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function PaymentEventsPage() {
  const [view, setView] = useState<PaymentEventView>('open');
  const [page, setPage] = useState(1);
  const list = usePaymentEvents({ view, page });
  const open = useOpenPaymentEventCount();
  const [selected, setSelected] = useState<PaymentEvent | null>(null);
  const [donationId, setDonationId] = useState<string | null>(null);

  return (
    <>
      <Seo title="Payment notifications" noindex />
      <AdminPageHeader
        title="Payment notifications"
        description={`Notifications from the payment provider that could not be applied to a gift. Most problems clear on their own: failed notifications are retried automatically for ${AUTO_RETRY_DAYS} days. The ones listed as needing attention will not be retried and need a person to look.`}
      />

      <p className="mb-4 text-sm text-mist-600" aria-live="polite">
        {open.error
          ? 'The number of notifications waiting could not be loaded.'
          : open.data === undefined
            ? 'Checking for notifications…'
            : open.data === 0
              ? 'Nothing is waiting for you.'
              : `${open.data} ${open.data === 1 ? 'notification is' : 'notifications are'} open.`}
      </p>

      <Toolbar>
        <FilterChips
          label="Show"
          value={view}
          onChange={(v) => {
            setView(v);
            setPage(1);
          }}
          options={[
            { value: 'open', label: 'Open' },
            { value: 'handled', label: 'Handled' },
            { value: 'all', label: 'All' },
          ]}
        />
      </Toolbar>

      <DataTable
        caption="Payment notifications"
        rows={list.data?.rows}
        loading={list.isLoading}
        error={list.error}
        onRetry={() => list.refetch()}
        rowKey={(e) => e.id}
        empty={
          view === 'open'
            ? { title: 'No payment notifications need attention', body: 'When the payment provider sends a notification that cannot be applied to a gift, it appears here and finance staff are emailed.' }
            : { title: 'No payment notifications in this view', body: 'Notifications you mark as handled are kept here.' }
        }
        columns={[
          {
            header: 'Notification',
            cell: (e) => {
              const facts = eventFacts(e.payload);
              const state = paymentEventState(e);
              return (
                <div className="min-w-[11rem]">
                  <button type="button" onClick={() => setSelected(e)} className="text-left font-semibold underline-offset-4 hover:underline focus-visible:underline">
                    {facts.gatewayStatus ? `${facts.gatewayStatus.charAt(0)}${facts.gatewayStatus.slice(1).toLowerCase()}` : 'Notification'}
                    {facts.amountCents === null ? '' : ` · ${formatMoney(facts.amountCents, 'ZAR')}`}
                  </button>
                  <p className="text-xs text-mist-600">{when(e.received_at)}</p>
                  {/* On a phone the status and problem columns are hidden; show them here instead. */}
                  <div className="mt-1.5 md:hidden">
                    <StatusBadge value={state} tones={EVENT_STATE_TONE} label={EVENT_STATE_LABEL[state]} />
                    <p className="mt-1 text-xs text-mist-600">{explainProblem(e).summary}</p>
                  </div>
                </div>
              );
            },
          },
          {
            header: 'Status',
            hideOnMobile: true,
            cell: (e) => {
              const state = paymentEventState(e);
              return <StatusBadge value={state} tones={EVENT_STATE_TONE} label={EVENT_STATE_LABEL[state]} />;
            },
          },
          {
            header: 'Problem',
            hideOnMobile: true,
            cell: (e) => <span className="text-xs">{e.handled_at ? (e.handled_note ?? 'Handled') : explainProblem(e).summary}</span>,
          },
          {
            header: 'Action',
            className: 'text-right',
            cell: (e) => (
              <Button variant="outline" size="sm" onClick={() => setSelected(e)} aria-label={`Review notification received ${when(e.received_at)}`}>
                Review
              </Button>
            ),
          },
        ]}
      />
      <ResultSummary page={page} pageSize={PAYMENT_EVENT_PAGE_SIZE} total={list.data?.total} noun="notifications" />
      <Pagination page={page} pageSize={PAYMENT_EVENT_PAGE_SIZE} total={list.data?.total ?? 0} onPageChange={setPage} />

      <Dialog open={!!selected} onClose={() => setSelected(null)} title="Payment notification" size="lg">
        {selected && <EventDetail key={selected.id} event={selected} onChanged={setSelected} onOpenDonation={setDonationId} />}
      </Dialog>
      <DonationDialog donationId={donationId} onClose={() => setDonationId(null)} />
    </>
  );
}
