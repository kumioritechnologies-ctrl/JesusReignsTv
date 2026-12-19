import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AdminPageHeader, DataTable, Toolbar, type Column } from '@/components/admin/AdminKit';
import { Badge, Button, ButtonAnchor, ConfirmDialog, Dialog, FormMessage, SelectField, Seo, TextAreaField, useToast } from '@/components/ui';
import { formatDate, formatTime } from '@/lib/utils';
import { Detail, FilterSelect, ListFooter, SearchBox, useListParams } from './components';
import { adminErrorMessage, mailtoHref } from './lib';
import { useContactSubmissions, useDeleteContact, useUpdateContact, type ContactFilter, type ContactRow, type ContactStatus } from './queries';

const FILTERS = ['open', 'new', 'in_progress', 'resolved', 'spam', 'all'] as const;
const STATUS: Record<ContactStatus, { label: string; tone: 'gold' | 'warning' | 'success' | 'neutral' }> = {
  new: { label: 'New', tone: 'gold' },
  in_progress: { label: 'In progress', tone: 'warning' },
  resolved: { label: 'Resolved', tone: 'success' },
  spam: { label: 'Spam', tone: 'neutral' },
};
const STATUSES = Object.keys(STATUS) as ContactStatus[];

export default function ContactSubmissionsPage() {
  const list = useListParams<ContactFilter>(FILTERS, 'open');
  const q = useContactSubmissions(list.page, list.filter, list.q);
  const [openRow, setOpenRow] = useState<ContactRow | null>(null);

  const columns: Column<ContactRow>[] = [
    {
      header: 'From',
      cell: (c) => (
        <button type="button" onClick={() => setOpenRow(c)} className="text-left underline-offset-2 hover:underline">
          <span className={c.status === 'new' ? 'font-semibold' : undefined}>{c.full_name}</span>
          <span className="block break-all text-mist-600">{c.email}</span>
        </button>
      ),
    },
    {
      header: 'Subject',
      cell: (c) => (
        <div className="max-w-md">
          <p className={c.status === 'new' ? 'font-semibold' : undefined}>{c.subject || 'No subject'}</p>
          <p className="line-clamp-1 text-mist-600">{c.message}</p>
        </div>
      ),
      hideOnMobile: true,
    },
    { header: 'Received', cell: (c) => formatDate(c.created_at, { day: 'numeric', month: 'short', year: 'numeric' }), hideOnMobile: true },
    { header: 'Status', cell: (c) => <Badge tone={STATUS[c.status].tone}>{STATUS[c.status].label}</Badge> },
  ];

  return (
    <>
      <Seo title="Contact messages" noindex />
      <AdminPageHeader title="Contact messages" description="Messages sent through the contact form. Open a message to reply, add notes for the team and set its status." />
      <Toolbar>
        <SearchBox label="Search messages" placeholder="Name, email or subject" value={list.q} onChange={list.setQ} />
        <FilterSelect
          label="Show"
          value={list.filter}
          onChange={list.setFilter}
          options={[
            { value: 'open', label: 'Needs attention' },
            { value: 'new', label: 'New' },
            { value: 'in_progress', label: 'In progress' },
            { value: 'resolved', label: 'Resolved' },
            { value: 'spam', label: 'Spam' },
            { value: 'all', label: 'All messages' },
          ]}
        />
      </Toolbar>
      <DataTable
        caption="Contact messages"
        columns={columns}
        rows={q.data?.rows}
        rowKey={(c) => c.id}
        loading={q.isLoading}
        error={q.error}
        onRetry={() => void q.refetch()}
        empty={
          list.q
            ? { title: 'No messages match', body: 'Try another name, email or subject.' }
            : list.filter === 'open'
              ? { title: 'Nothing needs attention', body: 'New messages from the contact form will appear here.' }
              : { title: 'No messages here', body: 'Choose a different filter to see other messages.' }
        }
      />
      <ListFooter page={list.page} total={q.data?.total ?? 0} onPageChange={list.setPage} fetching={q.isFetching && !q.isLoading} />

      {openRow && <ContactDialog row={openRow} onClose={() => setOpenRow(null)} onChanged={setOpenRow} />}
    </>
  );
}

const schema = z.object({
  status: z.enum(['new', 'in_progress', 'resolved', 'spam']),
  staff_notes: z.string().max(5000, 'Keep notes under 5,000 characters.'),
});
type FormValues = z.infer<typeof schema>;

function ContactDialog({ row, onClose, onChanged }: { row: ContactRow; onClose: () => void; onChanged: (r: ContactRow) => void }) {
  const update = useUpdateContact();
  const del = useDeleteContact();
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { status: row.status, staff_notes: row.staff_notes ?? '' },
  });
  const { errors, isSubmitting, isDirty } = form.formState;

  const onSubmit = form.handleSubmit(async (v) => {
    setFormError(null);
    try {
      const saved = await update.mutateAsync({ id: row.id, status: v.status, staff_notes: v.staff_notes.trim() || null });
      onChanged(saved);
      form.reset({ status: saved.status, staff_notes: saved.staff_notes ?? '' });
      toast.success('Message updated.');
    } catch (err) {
      setFormError(adminErrorMessage(err, 'The changes were not saved. Please try again.'));
    }
  });

  const subject = row.subject ? `Re: ${row.subject}` : 'Your message to Jesus Reigns TV';
  const replyHref = mailtoHref(row.email, subject);
  const emailHref = mailtoHref(row.email);

  return (
    <Dialog
      open
      onClose={onClose}
      title={row.subject || 'Message'}
      size="lg"
      footer={
        <>
          <Button variant="ghost" className="mr-auto text-danger" onClick={() => setConfirmDelete(true)} disabled={isSubmitting}>
            Delete
          </Button>
          {replyHref && (
            <ButtonAnchor variant="outline" href={replyHref}>
              Reply by email
            </ButtonAnchor>
          )}
          <Button type="submit" form="contact-form" loading={isSubmitting} disabled={!isDirty}>
            Save changes
          </Button>
        </>
      }
    >
      <dl className="grid gap-4 sm:grid-cols-2">
        <Detail label="From">{row.full_name}</Detail>
        <Detail label="Email">
          {emailHref ? (
            <a href={emailHref} className="underline underline-offset-2">
              {row.email}
            </a>
          ) : (
            <>
              <span className="break-all">{row.email}</span>
              <span className="mt-1 block text-xs text-mist-600">
                This address contains characters that could change who an email goes to, so it is not a link. Check it before replying.
              </span>
            </>
          )}
        </Detail>
        <Detail label="Phone">{row.phone}</Detail>
        <Detail label="Received">
          {formatDate(row.created_at)}, {formatTime(row.created_at)}
        </Detail>
        {row.handled_at && (
          <Detail label="Status last changed">
            {formatDate(row.handled_at)}, {formatTime(row.handled_at)}
          </Detail>
        )}
      </dl>
      <div className="mt-5 whitespace-pre-wrap rounded-control border border-ink/10 bg-ivory p-4 text-sm leading-6">{row.message}</div>

      <form id="contact-form" onSubmit={onSubmit} noValidate className="mt-6 space-y-5">
        <SelectField label="Status" className="sm:w-60" {...form.register('status')}>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS[s].label}
            </option>
          ))}
        </SelectField>
        <TextAreaField
          label="Notes for the team"
          optional
          rows={4}
          hint="Only staff who manage contact messages can see these."
          error={errors.staff_notes?.message}
          {...form.register('staff_notes')}
        />
        <div aria-live="polite">{formError && <FormMessage tone="error">{formError}</FormMessage>}</div>
      </form>

      <ConfirmDialog
        open={confirmDelete}
        title="Delete this message?"
        confirmLabel="Delete message"
        destructive
        loading={del.isPending}
        onClose={() => setConfirmDelete(false)}
        onConfirm={async () => {
          try {
            await del.mutateAsync(row.id);
            toast.success('Message deleted.');
            setConfirmDelete(false);
            onClose();
          } catch (err) {
            toast.error(adminErrorMessage(err, 'The message was not deleted.'));
          }
        }}
      >
        The message from {row.full_name} will be removed permanently. To keep it out of the way instead, mark it as resolved or spam.
      </ConfirmDialog>
    </Dialog>
  );
}
