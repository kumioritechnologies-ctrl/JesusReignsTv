import { useState } from 'react';
import { AdminPageHeader, DataTable, Toolbar, type Column } from '@/components/admin/AdminKit';
import { Badge, Button, ConfirmDialog, Seo, useToast } from '@/components/ui';
import { downloadCsv, toCsv } from '@/lib/csv';
import { formatDate } from '@/lib/utils';
import { ExportButton, FilterSelect, ListFooter, SearchBox, todayStamp, useListParams } from './components';
import { adminErrorMessage } from './lib';
import { fetchSubscribersForExport, useDeleteSubscriber, useSubscribers, useUnsubscribe, type SubscriberFilter, type SubscriberRow } from './queries';

const FILTERS = ['subscribed', 'pending', 'unsubscribed', 'all'] as const;

type PendingAction = { kind: 'unsubscribe' | 'delete'; row: SubscriberRow };

export default function NewsletterPage() {
  const list = useListParams<SubscriberFilter>(FILTERS, 'subscribed');
  const q = useSubscribers(list.page, list.filter, list.q);
  const unsubscribe = useUnsubscribe();
  const del = useDeleteSubscriber();
  const toast = useToast();
  const [pending, setPending] = useState<PendingAction | null>(null);

  const columns: Column<SubscriberRow>[] = [
    {
      header: 'Subscriber',
      cell: (s) => (
        <div className="min-w-0">
          <p className="break-all font-semibold">{s.email}</p>
          {s.full_name && <p className="text-mist-600">{s.full_name}</p>}
        </div>
      ),
    },
    {
      header: 'Status',
      cell: (s) =>
        s.status === 'subscribed' ? (
          <Badge tone="success">Subscribed</Badge>
        ) : s.status === 'pending' ? (
          <span>
            <Badge tone="warning">Awaiting confirmation</Badge>
            <span className="mt-1 block text-xs text-mist-600">Receives nothing until they confirm</span>
          </span>
        ) : (
          <span>
            <Badge>Unsubscribed</Badge>
            {s.unsubscribed_at && <span className="mt-1 block text-xs text-mist-600">{formatDate(s.unsubscribed_at, { day: 'numeric', month: 'short', year: 'numeric' })}</span>}
          </span>
        ),
    },
    { header: 'Consent given', cell: (s) => formatDate(s.consent_at, { day: 'numeric', month: 'short', year: 'numeric' }), hideOnMobile: true },
    { header: 'Source', cell: (s) => s.source, hideOnMobile: true },
    {
      header: 'Actions',
      className: 'text-right',
      cell: (s) => (
        <div className="flex flex-wrap justify-end gap-1">
          {s.status !== 'unsubscribed' && (
            <Button size="sm" variant="ghost" onClick={() => setPending({ kind: 'unsubscribe', row: s })} aria-label={`Unsubscribe ${s.email}`}>
              Unsubscribe
            </Button>
          )}
          <Button size="sm" variant="ghost" className="text-danger" onClick={() => setPending({ kind: 'delete', row: s })} aria-label={`Delete ${s.email}`}>
            Delete
          </Button>
        </div>
      ),
    },
  ];

  return (
    <>
      <Seo title="Newsletter subscribers" noindex />
      <AdminPageHeader
        title="Newsletter subscribers"
        description="People who asked to receive ministry updates. Only they can subscribe themselves, by confirming the link we email them: until then they are awaiting confirmation and receive nothing. You can unsubscribe someone who asks, or delete their record entirely if they ask for their details to be removed."
        actions={
          <ExportButton
            onExport={async () => {
              try {
                const rows = await fetchSubscribersForExport(list.filter, list.q);
                downloadCsv(
                  `newsletter-${list.filter}-${todayStamp()}`,
                  toCsv(rows, [
                    { header: 'Email', value: (r) => r.email },
                    { header: 'Name', value: (r) => r.full_name },
                    { header: 'Status', value: (r) => r.status },
                    { header: 'Consent given', value: (r) => r.consent_at },
                    { header: 'Confirmed', value: (r) => r.confirmed_at },
                    { header: 'Unsubscribed', value: (r) => r.unsubscribed_at },
                    { header: 'Source', value: (r) => r.source },
                    { header: 'Added', value: (r) => r.created_at },
                  ]),
                );
                toast.success(`Exported ${rows.length.toLocaleString('en-GB')} subscribers.`);
              } catch (err) {
                toast.error(adminErrorMessage(err, 'The export did not complete. Please try again.'));
              }
            }}
          />
        }
      />
      <Toolbar>
        <SearchBox label="Search subscribers" placeholder="Email or name" value={list.q} onChange={list.setQ} />
        <FilterSelect
          label="Show"
          value={list.filter}
          onChange={list.setFilter}
          options={[
            { value: 'subscribed', label: 'Subscribed' },
            { value: 'pending', label: 'Awaiting confirmation' },
            { value: 'unsubscribed', label: 'Unsubscribed' },
            { value: 'all', label: 'Everyone' },
          ]}
        />
      </Toolbar>
      <DataTable
        caption="Newsletter subscribers"
        columns={columns}
        rows={q.data?.rows}
        rowKey={(s) => s.id}
        loading={q.isLoading}
        error={q.error}
        onRetry={() => void q.refetch()}
        empty={
          list.q
            ? { title: 'No subscribers match', body: 'Try another email address or name.' }
            : list.filter === 'subscribed'
              ? { title: 'No subscribers yet', body: 'People who sign up with the newsletter form on the website will be listed here.' }
              : { title: 'Nobody here', body: 'Choose a different filter to see other subscribers.' }
        }
      />
      <ListFooter page={list.page} total={q.data?.total ?? 0} onPageChange={list.setPage} fetching={q.isFetching && !q.isLoading} />

      <ConfirmDialog
        open={!!pending}
        title={pending?.kind === 'delete' ? 'Delete this subscriber record?' : 'Unsubscribe this address?'}
        confirmLabel={pending?.kind === 'delete' ? 'Delete record' : 'Unsubscribe'}
        cancelLabel="Keep as is"
        destructive
        loading={unsubscribe.isPending || del.isPending}
        onClose={() => setPending(null)}
        onConfirm={async () => {
          if (!pending) return;
          try {
            if (pending.kind === 'delete') {
              await del.mutateAsync(pending.row.id);
              toast.success(`${pending.row.email} was deleted from the list.`);
            } else {
              await unsubscribe.mutateAsync(pending.row.id);
              toast.success(`${pending.row.email} will no longer receive ministry updates.`);
            }
            setPending(null);
          } catch (err) {
            toast.error(adminErrorMessage(err, 'That did not work. Please try again.'));
          }
        }}
      >
        {pending?.kind === 'delete' ? (
          <>
            <strong className="text-ink">{pending.row.email}</strong> and the record of their consent will be removed permanently. Use this when
            someone asks for their details to be erased; otherwise unsubscribe them so the record of their choice is kept.
          </>
        ) : (
          <>
            <strong className="text-ink">{pending?.row.email}</strong> will stop receiving ministry updates. Only they can subscribe again, from the
            website.
          </>
        )}
      </ConfirmDialog>
    </>
  );
}
