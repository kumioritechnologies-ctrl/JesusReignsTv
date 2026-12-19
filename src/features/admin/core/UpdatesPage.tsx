import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AdminPageHeader, DataTable, type Column } from '@/components/admin/AdminKit';
import { Badge, Button, CheckboxField, Dialog, FormMessage, Seo, TextAreaField, TextField, useToast } from '@/components/ui';
import { formatDate } from '@/lib/utils';
import { useSingleFlight } from '../ops/shared/SafeConfirmDialog';
import { Detail, useBeforeUnload } from './components';
import { adminErrorMessage } from './lib';
import {
  AUDIENCE_INFO,
  BODY_MAX,
  SUBJECT_MAX,
  UPDATE_AUDIENCES,
  audienceSummary,
  deliverySummary,
  inProgress,
  normaliseAudiences,
  peopleLabel,
  sendProblem,
  updateSchema,
  type UpdateAudience,
  type UpdateForm,
} from './updates';
import { useRecipientCount, useSendUpdate, useUpdateHistory, type UpdateHistoryRow } from './updatesQueries';

const defaults: UpdateForm = { subject: '', body: '', audiences: [] };
const WHEN: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' };

/** What the sender checked and is about to confirm. The id makes a retry safe: the same review can only send once. */
interface Review {
  updateId: string;
  values: UpdateForm;
  count: number;
}

export default function UpdatesPage() {
  const toast = useToast();
  const history = useUpdateHistory();
  const send = useSendUpdate();
  const [review, setReview] = useState<Review | null>(null);
  const [notice, setNotice] = useState<{ tone: 'error' | 'info'; text: string } | null>(null);
  const [viewing, setViewing] = useState<UpdateHistoryRow | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors, isDirty },
  } = useForm<UpdateForm>({ resolver: zodResolver(updateSchema), defaultValues: defaults });
  useBeforeUnload(isDirty);

  const audiences = normaliseAudiences(useWatch({ control, name: 'audiences' }));
  const bodyLength = (useWatch({ control, name: 'body' }) ?? '').length;
  const count = useRecipientCount(audiences);

  // Step 1: validate, then fetch the number of recipients afresh for the review.
  const [openReview, checking] = useSingleFlight(
    handleSubmit(async (values) => {
      setNotice(null);
      const res = await count.refetch();
      if (res.error || typeof res.data !== 'number') {
        setNotice({ tone: 'error', text: adminErrorMessage(res.error, 'We could not count the recipients. Please try again.') });
        return;
      }
      if (res.data === 0) {
        setNotice({ tone: 'error', text: 'Nobody in the chosen groups can be emailed right now, so there is nothing to send.' });
        return;
      }
      setReview({ updateId: crypto.randomUUID(), values, count: res.data });
    }),
  );

  // Step 2: the explicit confirmation. The server sends only if the number still matches.
  const [confirmSend, sending] = useSingleFlight(async () => {
    if (!review) return;
    setNotice(null);
    try {
      const sent = await send.mutateAsync({
        updateId: review.updateId,
        subject: review.values.subject,
        body: review.values.body,
        audiences: review.values.audiences,
        expectedRecipients: review.count,
      });
      setReview(null);
      reset(defaults);
      toast.success(`Your update is queued for ${peopleLabel(sent.recipient_count)}. The emails go out over the next few minutes.`);
    } catch (err) {
      const problem = sendProblem(err);
      if (problem === 'count_changed') {
        const res = await count.refetch();
        if (typeof res.data === 'number' && res.data > 0) {
          setReview({ ...review, count: res.data });
          setNotice({
            tone: 'info',
            text: `The number of recipients changed while you were writing: this update would now go to ${peopleLabel(res.data)}. Nothing has been sent. Check the new number and confirm again.`,
          });
          return;
        }
      }
      if (problem === 'count_changed' || problem === 'no_recipients') {
        setReview(null);
        setNotice({ tone: 'error', text: 'Nobody in the chosen groups can be emailed right now. Nothing has been sent.' });
        return;
      }
      setNotice({ tone: 'error', text: adminErrorMessage(err, 'The update was not sent. Please try again.') });
    }
  });

  const columns: Column<UpdateHistoryRow>[] = [
    {
      header: 'Update',
      cell: (u) => (
        <div className="min-w-0">
          <p className="break-words font-semibold">{u.subject}</p>
          <p className="text-mist-600">{audienceSummary(u.audiences)}</p>
        </div>
      ),
    },
    {
      header: 'Sent by',
      cell: (u) => (
        <>
          {u.sender}
          <span className="block text-xs text-mist-600">{formatDate(u.created_at, WHEN)}</span>
        </>
      ),
      hideOnMobile: true,
    },
    { header: 'Recipients', cell: (u) => u.recipient_count.toLocaleString('en-GB') },
    {
      header: 'Delivery',
      cell: (u) => (
        <>
          {inProgress(u.status, u.delivery) ? <Badge>In progress</Badge> : u.delivery?.failed ? <Badge tone="danger">Finished with failures</Badge> : <Badge tone="success">Finished</Badge>}
          <span className="mt-1 block text-xs text-mist-600">{deliverySummary(u.status, u.recipient_count, u.queued_count, u.delivery)}</span>
        </>
      ),
      hideOnMobile: true,
    },
    {
      header: 'Actions',
      className: 'text-right',
      cell: (u) => (
        <Button size="sm" variant="ghost" onClick={() => setViewing(u)} aria-label={`View ${u.subject}`}>
          View
        </Button>
      ),
    },
  ];

  return (
    <>
      <Seo title="Ministry updates" noindex />
      <AdminPageHeader
        title="Ministry updates"
        description="Write an email update and send it to people who asked to hear from the ministry. Only people who opted in receive it, nobody receives it twice, and every email carries a link to unsubscribe."
      />

      <section aria-labelledby="compose-heading" className="rounded-control border border-ink/10 bg-white p-5 sm:p-6">
        <h2 id="compose-heading" className="text-xl">
          Write an update
        </h2>
        <form onSubmit={(e) => void openReview(e)} noValidate className="mt-5 grid max-w-3xl gap-5">
          <TextField label="Subject" maxLength={SUBJECT_MAX} autoComplete="off" error={errors.subject?.message} {...register('subject')} />
          <TextAreaField
            label="Message"
            rows={12}
            maxLength={BODY_MAX}
            hint={`Plain text only: formatting and HTML are not applied, and web addresses appear exactly as typed. Leave an empty line between paragraphs. The greeting, the ministry footer and the unsubscribe link are added for you. ${bodyLength.toLocaleString('en-GB')} of ${BODY_MAX.toLocaleString('en-GB')} characters.`}
            error={errors.body?.message}
            {...register('body')}
          />
          <fieldset aria-describedby={errors.audiences ? 'audiences-error' : undefined}>
            <legend className="text-sm font-semibold">Send to</legend>
            <p className="mt-1 text-xs text-mist-600">Someone who is in more than one group receives one email.</p>
            <div className="mt-3 grid gap-3">
              {UPDATE_AUDIENCES.map((a: UpdateAudience) => (
                <CheckboxField
                  key={a}
                  value={a}
                  label={
                    <>
                      <span className="font-semibold">{AUDIENCE_INFO[a].label}</span>
                      <span className="block text-mist-600">{AUDIENCE_INFO[a].description}</span>
                    </>
                  }
                  {...register('audiences')}
                />
              ))}
            </div>
            {errors.audiences && (
              <p id="audiences-error" role="alert" className="mt-2 text-sm font-medium text-danger">
                {errors.audiences.message}
              </p>
            )}
          </fieldset>

          <div aria-live="polite" className="grid gap-3">
            <p className="text-sm" data-testid="recipient-count">
              {audiences.length === 0 ? (
                <span className="text-mist-600">Choose who to send to and the number of recipients will show here.</span>
              ) : count.isError ? (
                <span className="text-danger">{adminErrorMessage(count.error, 'We could not count the recipients.')}</span>
              ) : typeof count.data !== 'number' ? (
                <span className="text-mist-600">Counting recipients…</span>
              ) : (
                <>
                  This update will go to <strong>{peopleLabel(count.data)}</strong>
                  {count.isFetching ? ' (checking…)' : '.'}
                </>
              )}
            </p>
            {notice && !review && <FormMessage tone={notice.tone}>{notice.text}</FormMessage>}
          </div>

          <div>
            <Button type="submit" variant="primary" loading={checking}>
              Review and send
            </Button>
          </div>
        </form>
      </section>

      <h2 className="mb-4 mt-12 text-xl">Sent updates</h2>
      <DataTable
        caption="Sent ministry updates"
        columns={columns}
        rows={history.data}
        rowKey={(u) => u.id}
        loading={history.isLoading}
        error={history.error}
        onRetry={() => void history.refetch()}
        empty={{ title: 'No updates sent yet', body: 'Updates you send will be listed here with who sent them and how many people received them.' }}
      />
      {history.data && history.data.length >= 25 && <p className="mt-3 text-xs text-mist-600">Showing the 25 most recent updates.</p>}

      <Dialog
        open={!!review}
        onClose={() => {
          if (!sending) setReview(null);
        }}
        title="Check this update before it goes out"
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setReview(null)} disabled={sending}>
              Go back and edit
            </Button>
            <Button variant="primary" onClick={() => void confirmSend()} loading={sending}>
              {review ? `Send to ${peopleLabel(review.count)}` : 'Send'}
            </Button>
          </>
        }
      >
        {review && (
          <div className="grid gap-4 text-sm">
            <p className="text-mist-600">
              Sending cannot be undone. This update will be emailed to <strong className="text-ink">{peopleLabel(review.count)}</strong>.
            </p>
            <dl className="grid gap-4">
              <Detail label="Send to">{review.values.audiences.map((a) => AUDIENCE_INFO[a].label).join('; ')}</Detail>
              <Detail label="Subject">{review.values.subject}</Detail>
              <Detail label="Message">
                <span className="block max-h-64 overflow-y-auto whitespace-pre-wrap break-words rounded-control border border-ink/10 bg-ink/[0.03] p-3">
                  {review.values.body}
                </span>
              </Detail>
            </dl>
            <div aria-live="polite">{notice && <FormMessage tone={notice.tone}>{notice.text}</FormMessage>}</div>
          </div>
        )}
      </Dialog>

      <Dialog open={!!viewing} onClose={() => setViewing(null)} title={viewing?.subject ?? 'Update'} size="lg">
        {viewing && (
          <dl className="grid gap-4 text-sm">
            <Detail label="Sent by">
              {viewing.sender}, {formatDate(viewing.created_at, WHEN)}
            </Detail>
            <Detail label="Sent to">
              {normaliseAudiences(viewing.audiences).map((a) => AUDIENCE_INFO[a].label).join('; ')} ({peopleLabel(viewing.recipient_count)})
            </Detail>
            <Detail label="Delivery">{deliverySummary(viewing.status, viewing.recipient_count, viewing.queued_count, viewing.delivery)}</Detail>
            <Detail label="Message">
              <span className="block max-h-80 overflow-y-auto whitespace-pre-wrap break-words rounded-control border border-ink/10 bg-ink/[0.03] p-3">{viewing.body}</span>
            </Detail>
          </dl>
        )}
      </Dialog>
    </>
  );
}
