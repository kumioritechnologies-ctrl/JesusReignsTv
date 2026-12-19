import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Pin } from 'lucide-react';
import { AdminPageHeader, DataTable, Toolbar, type Column } from '@/components/admin/AdminKit';
import { Button, CheckboxField, ConfirmDialog, Dialog, FormMessage, SelectField, Seo, TextAreaField, TextField, useToast } from '@/components/ui';
import { formatDate, formatTime } from '@/lib/utils';
import { AUDIENCE_LABELS, FilterSelect, ListFooter, PublishBadge, SearchBox, useListParams } from './components';
import { adminErrorMessage, browserTimeZone, fromLocalInput, toLocalInput } from './lib';
import { useAnnouncements, useDeleteAnnouncement, useSaveAnnouncement, type AnnouncementRow, type PublishFilter } from './queries';

const FILTERS = ['all', 'draft', 'scheduled', 'live', 'expired'] as const;
const AUDIENCES = ['members', 'public', 'partners'] as const;

export default function AnnouncementsPage() {
  const list = useListParams<PublishFilter>(FILTERS, 'all');
  const q = useAnnouncements(list.page, list.filter, list.q);
  const del = useDeleteAnnouncement();
  const toast = useToast();
  const [editing, setEditing] = useState<AnnouncementRow | 'new' | null>(null);
  const [deleting, setDeleting] = useState<AnnouncementRow | null>(null);

  const columns: Column<AnnouncementRow>[] = [
    {
      header: 'Announcement',
      cell: (a) => (
        <button type="button" onClick={() => setEditing(a)} className="text-left font-semibold underline-offset-2 hover:underline">
          {a.is_pinned && <Pin className="mr-1.5 inline h-3.5 w-3.5 -translate-y-px text-gold-700" aria-label="Pinned" />}
          {a.title}
        </button>
      ),
    },
    { header: 'Audience', cell: (a) => AUDIENCE_LABELS[a.audience], hideOnMobile: true },
    { header: 'Status', cell: (a) => <PublishBadge row={a} /> },
    {
      header: 'Publishes',
      hideOnMobile: true,
      cell: (a) =>
        a.published_at ? (
          <span>
            {formatDate(a.published_at, { day: 'numeric', month: 'short', year: 'numeric' })}
            {a.expires_at && <span className="block text-xs text-mist-600">until {formatDate(a.expires_at, { day: 'numeric', month: 'short', year: 'numeric' })}</span>}
          </span>
        ) : (
          '—'
        ),
    },
    {
      header: 'Actions',
      className: 'text-right',
      cell: (a) => (
        <div className="flex justify-end gap-1">
          <Button size="sm" variant="ghost" onClick={() => setEditing(a)} aria-label={`Edit ${a.title}`}>
            Edit
          </Button>
          <Button size="sm" variant="ghost" className="text-danger" onClick={() => setDeleting(a)} aria-label={`Delete ${a.title}`}>
            Delete
          </Button>
        </div>
      ),
    },
  ];

  return (
    <>
      <Seo title="Announcements" noindex />
      <AdminPageHeader
        title="Announcements"
        description="News for the website and the member dashboard. Choose who sees each one, publish now or schedule it, and set an end date if it should disappear."
        actions={<Button onClick={() => setEditing('new')}>New announcement</Button>}
      />
      <Toolbar>
        <SearchBox label="Search announcements" placeholder="Title" value={list.q} onChange={list.setQ} />
        <FilterSelect
          label="Show"
          value={list.filter}
          onChange={list.setFilter}
          options={[
            { value: 'all', label: 'All announcements' },
            { value: 'live', label: 'Live now' },
            { value: 'scheduled', label: 'Scheduled' },
            { value: 'draft', label: 'Drafts' },
            { value: 'expired', label: 'Expired' },
          ]}
        />
      </Toolbar>
      <DataTable
        caption="Announcements"
        columns={columns}
        rows={q.data?.rows}
        rowKey={(a) => a.id}
        loading={q.isLoading}
        error={q.error}
        onRetry={() => void q.refetch()}
        empty={
          list.q || list.filter !== 'all'
            ? { title: 'No announcements match', body: 'Try another search or show all announcements.' }
            : {
                title: 'No announcements yet',
                body: 'Announcements you publish appear on the member dashboard, and on the website when the audience is everyone.',
                action: <Button onClick={() => setEditing('new')}>Write the first announcement</Button>,
              }
        }
      />
      <ListFooter page={list.page} total={q.data?.total ?? 0} onPageChange={list.setPage} fetching={q.isFetching && !q.isLoading} />

      {editing && <AnnouncementForm row={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}

      <ConfirmDialog
        open={!!deleting}
        title="Delete this announcement?"
        confirmLabel="Delete announcement"
        destructive
        loading={del.isPending}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await del.mutateAsync(deleting.id);
            toast.success('Announcement deleted.');
            setDeleting(null);
          } catch (err) {
            toast.error(adminErrorMessage(err, 'The announcement was not deleted.'));
          }
        }}
      >
        “{deleting?.title}” will be removed for everyone. To hide it for now instead, edit it and save it as a draft.
      </ConfirmDialog>
    </>
  );
}

type PublishMode = 'draft' | 'now' | 'schedule';

const schema = z
  .object({
    title: z.string().trim().min(1, 'Give the announcement a title.').max(200, 'Keep the title under 200 characters.'),
    body: z.string().trim().max(20000, 'Keep the text under 20,000 characters.'),
    audience: z.enum(AUDIENCES),
    is_pinned: z.boolean(),
    mode: z.enum(['draft', 'now', 'schedule']),
    publish_at: z.string(),
    expires_at: z.string(),
  })
  .superRefine((v, ctx) => {
    const pub = fromLocalInput(v.publish_at);
    const exp = fromLocalInput(v.expires_at);
    if (v.mode === 'schedule' && !pub) ctx.addIssue({ code: 'custom', path: ['publish_at'], message: 'Choose when it should be published.' });
    if (v.expires_at && !exp) ctx.addIssue({ code: 'custom', path: ['expires_at'], message: 'Enter a valid date and time.' });
    const start = v.mode === 'schedule' && pub ? new Date(pub) : new Date();
    if (exp && new Date(exp) <= start) {
      ctx.addIssue({ code: 'custom', path: ['expires_at'], message: 'The end must be after the announcement is published.' });
    }
  });
type FormValues = z.infer<typeof schema>;

function initialMode(row: AnnouncementRow | null): PublishMode {
  if (!row || !row.is_published) return 'draft';
  return row.published_at && new Date(row.published_at) > new Date() ? 'schedule' : 'now';
}

function AnnouncementForm({ row, onClose }: { row: AnnouncementRow | null; onClose: () => void }) {
  const save = useSaveAnnouncement();
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      title: row?.title ?? '',
      body: row?.body ?? '',
      audience: row?.audience ?? 'members',
      is_pinned: row?.is_pinned ?? false,
      mode: initialMode(row),
      publish_at: toLocalInput(row?.published_at),
      expires_at: toLocalInput(row?.expires_at),
    },
  });
  const { errors, isSubmitting } = form.formState;
  const mode = useWatch({ control: form.control, name: 'mode' });
  const alreadyLive = !!row?.is_published && !!row.published_at && new Date(row.published_at) <= new Date();

  const onSubmit = form.handleSubmit(async (v) => {
    setFormError(null);
    // "Publish now" keeps the original date of an announcement that is already live.
    const published_at =
      v.mode === 'draft' ? null : v.mode === 'schedule' ? fromLocalInput(v.publish_at) : alreadyLive ? row!.published_at : new Date().toISOString();
    try {
      await save.mutateAsync({
        id: row?.id ?? null,
        values: {
          title: v.title.trim(),
          body: v.body.trim() || null,
          audience: v.audience,
          is_pinned: v.is_pinned,
          is_published: v.mode !== 'draft',
          published_at,
          expires_at: fromLocalInput(v.expires_at),
        },
      });
      toast.success(
        v.mode === 'draft'
          ? 'Saved as a draft. Nobody can see it yet.'
          : v.mode === 'schedule'
            ? `Scheduled for ${formatDate(published_at)} at ${formatTime(published_at)}.`
            : 'Published.',
      );
      onClose();
    } catch (err) {
      setFormError(adminErrorMessage(err, 'The announcement was not saved. Please try again.'));
    }
  });

  return (
    <Dialog
      open
      onClose={onClose}
      title={row ? 'Edit announcement' : 'New announcement'}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" form="announcement-form" loading={isSubmitting}>
            {mode === 'draft' ? 'Save draft' : mode === 'schedule' ? 'Schedule announcement' : row?.is_published ? 'Save and keep published' : 'Publish now'}
          </Button>
        </>
      }
    >
      <form id="announcement-form" onSubmit={onSubmit} noValidate className="space-y-5">
        <TextField label="Title" error={errors.title?.message} {...form.register('title')} />
        <TextAreaField label="Message" optional rows={8} error={errors.body?.message} {...form.register('body')} />
        <div className="grid gap-5 sm:grid-cols-2">
          <SelectField label="Who can see it" error={errors.audience?.message} {...form.register('audience')}>
            {AUDIENCES.map((a) => (
              <option key={a} value={a}>
                {AUDIENCE_LABELS[a]}
              </option>
            ))}
          </SelectField>
          <SelectField label="Publishing" {...form.register('mode')}>
            <option value="draft">Draft (not visible)</option>
            <option value="now">{alreadyLive ? 'Published' : 'Publish now'}</option>
            <option value="schedule">Schedule for later</option>
          </SelectField>
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          {mode === 'schedule' && (
            <TextField
              label="Publish on"
              type="datetime-local"
              hint={`Your time zone: ${browserTimeZone()}`}
              error={errors.publish_at?.message}
              {...form.register('publish_at')}
            />
          )}
          <TextField
            label="Stop showing on"
            type="datetime-local"
            optional
            hint="Leave empty to keep it up until you remove it."
            error={errors.expires_at?.message}
            {...form.register('expires_at')}
          />
        </div>
        <CheckboxField label="Pin to the top of the list" {...form.register('is_pinned')} />
        <div aria-live="polite">{formError && <FormMessage tone="error">{formError}</FormMessage>}</div>
      </form>
    </Dialog>
  );
}
