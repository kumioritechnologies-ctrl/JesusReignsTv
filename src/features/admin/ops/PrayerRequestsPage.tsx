import { useState } from 'react';
import { Lock } from 'lucide-react';
import { AdminPageHeader, DataTable, Toolbar } from '@/components/admin/AdminKit';
import { Badge, Button, Dialog, FormMessage, Pagination, SelectField, Seo, TextAreaField, useToast } from '@/components/ui';
import { SafeConfirmDialog } from './shared/SafeConfirmDialog';
import { Constants } from '@/integrations/supabase/types';
import { useAuth } from '@/lib/auth';
import { formatDate, formatTime } from '@/lib/utils';
import { dbErrorMessage } from './shared/data';
import { DetailList, NestedDialog, PanelHeading, ResultSummary, SearchField, StatusBadge, useDebouncedValue } from './shared/components';
import { humanize, PAGE_SIZE } from './shared/logic';
import {
  useAddPrayerNote,
  useDeletePrayerNote,
  useDeletePrayerRequest,
  usePrayerNotes,
  usePrayerRequests,
  useStaffNames,
  useUpdatePrayerRequest,
  type PrayerCategory,
  type PrayerFilters,
  type PrayerRequest,
  type PrayerStatus,
} from './prayer/queries';

const STATUS_TONES = { pending: 'warning', praying: 'gold', followed_up: 'success', closed: 'neutral' } as const;
const STATUS_HELP: Record<PrayerStatus, string> = {
  pending: 'New — nobody has picked it up yet',
  praying: 'The team is praying for this',
  followed_up: 'Someone has contacted the person',
  closed: 'No further action',
};

function useIsLeadership() {
  const { roles } = useAuth();
  return roles.includes('super_admin') || roles.includes('ministry_admin');
}

function excerpt(text: string, n = 140) {
  return text.length > n ? `${text.slice(0, n).trimEnd()}…` : text;
}

function PrayerDetail({ request, onClose, onDeleted }: { request: PrayerRequest; onClose: () => void; onDeleted: () => void }) {
  const toast = useToast();
  const { user } = useAuth();
  const leadership = useIsLeadership();
  const update = useUpdatePrayerRequest();
  const notes = usePrayerNotes(request.id);
  const addNote = useAddPrayerNote();
  const deleteNote = useDeletePrayerNote();
  const del = useDeletePrayerRequest();
  const names = useStaffNames([request.assigned_to, request.reviewed_by, ...(notes.data ?? []).map((n) => n.author_id)]);
  const [current, setCurrent] = useState(request);
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmConfidential, setConfirmConfidential] = useState(false);

  const who = (id: string | null) => (!id ? null : id === user?.id ? 'You' : (names.data?.get(id) ?? 'Another team member'));

  async function apply(patch: Parameters<typeof update.mutateAsync>[0]['patch'], message: string) {
    try {
      const row = await update.mutateAsync({ id: current.id, patch });
      if (!row) {
        toast.info('This request is now confidential and visible only to ministry leadership.');
        onClose();
        return;
      }
      setCurrent(row);
      toast.success(message);
    } catch (err) {
      toast.error(dbErrorMessage(err));
    }
  }

  async function submitNote() {
    const text = note.trim();
    if (!text) {
      setNoteError('Write a note first.');
      return;
    }
    if (text.length > 5000) {
      setNoteError('Keep notes under 5 000 characters.');
      return;
    }
    setNoteError(null);
    try {
      await addNote.mutateAsync({ requestId: current.id, note: text });
      setNote('');
      toast.success('Note added.');
    } catch (err) {
      setNoteError(dbErrorMessage(err));
    }
  }

  return (
    <>
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap gap-2">
          <StatusBadge value={current.status} tones={STATUS_TONES} />
          <Badge>{humanize(current.category)}</Badge>
          {current.is_confidential && (
            <Badge tone="danger">
              <Lock className="mr-1 h-3 w-3" aria-hidden="true" />
              Confidential — leadership only
            </Badge>
          )}
        </div>

        <blockquote className="whitespace-pre-wrap border-l-2 border-gold pl-4 text-base leading-relaxed text-ink">{current.request}</blockquote>

        {current.follow_up_permitted ? (
          <FormMessage tone="success">
            <strong>Follow-up permitted.</strong> The person agreed to be contacted about this request.
          </FormMessage>
        ) : (
          <FormMessage tone="info">
            <strong>No follow-up.</strong> The person did not give permission to be contacted. Pray, but do not reach out about this request.
          </FormMessage>
        )}

        <DetailList
          items={[
            { label: 'Name', value: current.name ?? 'Not given' },
            {
              label: 'Email',
              value: current.follow_up_permitted ? (current.email ?? 'Not given') : 'Hidden — no permission to follow up',
            },
            { label: 'Member account', value: current.user_id ? 'Submitted while signed in' : 'Submitted as a visitor' },
            { label: 'Received', value: `${formatDate(current.created_at)}, ${formatTime(current.created_at)}` },
            { label: 'Assigned to', value: who(current.assigned_to) ?? 'Nobody yet' },
            { label: 'Last status change', value: current.reviewed_at ? `${formatDate(current.reviewed_at)} by ${who(current.reviewed_by) ?? 'staff'}` : null },
          ]}
        />

        <div>
          <PanelHeading>Status and assignment</PanelHeading>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
            <SelectField
              label="Status"
              className="sm:w-64"
              value={current.status}
              disabled={update.isPending}
              hint={STATUS_HELP[current.status]}
              onChange={(e) => apply({ status: e.target.value as PrayerStatus }, `Status changed to ${humanize(e.target.value).toLowerCase()}.`)}
            >
              {Constants.public.Enums.prayer_status.map((s) => (
                <option key={s} value={s}>
                  {humanize(s)}
                </option>
              ))}
            </SelectField>
            {current.assigned_to === user?.id ? (
              <Button variant="outline" disabled={update.isPending} onClick={() => apply({ assigned_to: null }, 'You are no longer assigned.')}>
                Unassign me
              </Button>
            ) : (
              <Button variant="outline" disabled={update.isPending} onClick={() => apply({ assigned_to: user?.id ?? null }, 'Assigned to you.')}>
                {current.assigned_to ? 'Take over' : 'Assign to me'}
              </Button>
            )}
            {current.assigned_to && current.assigned_to !== user?.id && leadership && (
              <Button variant="ghost" disabled={update.isPending} onClick={() => apply({ assigned_to: null }, 'Assignment cleared.')}>
                Clear assignment
              </Button>
            )}
          </div>
          {leadership && (
            <div className="mt-4">
              <Button variant="ghost" disabled={update.isPending} onClick={() => (current.is_confidential ? apply({ is_confidential: false }, 'The prayer team can now see this request.') : setConfirmConfidential(true))}>
                <Lock className="h-4 w-4" aria-hidden="true" />
                {current.is_confidential ? 'Share with the prayer team' : 'Make confidential (leadership only)'}
              </Button>
            </div>
          )}
        </div>

        <div>
          <PanelHeading>Internal notes</PanelHeading>
          <p className="mb-3 text-xs text-mist-600">Only staff who can see this request read these notes. The person who asked for prayer never sees them.</p>
          {notes.isLoading ? (
            <p className="text-sm text-mist-600">Loading notes…</p>
          ) : notes.error ? (
            <FormMessage tone="error">The notes did not load. Close and open the request to try again.</FormMessage>
          ) : notes.data?.length ? (
            <ul className="mb-4 flex flex-col gap-3">
              {notes.data.map((n) => (
                <li key={n.id} className="rounded-control border border-ink/10 bg-ivory px-4 py-3">
                  <p className="whitespace-pre-wrap text-sm">{n.note}</p>
                  <div className="mt-2 flex items-center justify-between gap-2 text-xs text-mist-600">
                    <span>
                      {who(n.author_id) ?? 'Former staff member'} · {formatDate(n.created_at)}, {formatTime(n.created_at)}
                    </span>
                    {(n.author_id === user?.id || leadership) && (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={deleteNote.isPending}
                        onClick={async () => {
                          try {
                            await deleteNote.mutateAsync({ id: n.id, requestId: current.id });
                            toast.success('Note deleted.');
                          } catch (err) {
                            toast.error(dbErrorMessage(err));
                          }
                        }}
                        aria-label="Delete this note"
                      >
                        Delete
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mb-4 text-sm text-mist-600">No notes yet.</p>
          )}
          <TextAreaField label="Add a note" rows={3} maxLength={5000} value={note} error={noteError ?? undefined} onChange={(e) => setNote(e.target.value)} />
          <div className="mt-3">
            <Button onClick={submitNote} loading={addNote.isPending}>
              Add note
            </Button>
          </div>
        </div>

        {leadership && (
          <div className="border-t border-ink/10 pt-4">
            <Button variant="ghost" className="text-danger" onClick={() => setConfirmDelete(true)}>
              Delete this request
            </Button>
          </div>
        )}
      </div>
      <NestedDialog>
      <SafeConfirmDialog
        open={confirmConfidential}
        title="Make this request confidential?"
        confirmLabel="Make confidential"
        onClose={() => setConfirmConfidential(false)}
        loading={update.isPending}
        onConfirm={async () => {
          await apply({ is_confidential: true }, 'This request is now visible only to ministry leadership.');
          setConfirmConfidential(false);
        }}
      >
        The prayer team will no longer see this request or its notes. Only ministry administrators and super administrators will.
      </SafeConfirmDialog>
      </NestedDialog>
      <NestedDialog>
      <SafeConfirmDialog
        open={confirmDelete}
        title="Delete this prayer request?"
        confirmLabel="Delete request"
        destructive
        loading={del.isPending}
        onClose={() => setConfirmDelete(false)}
        onConfirm={async () => {
          try {
            await del.mutateAsync(current.id);
            toast.success('Prayer request deleted.');
            setConfirmDelete(false);
            onDeleted();
          } catch (err) {
            toast.error(dbErrorMessage(err));
          }
        }}
      >
        The request and all its internal notes will be permanently removed. This cannot be undone. Usually it is better to mark it closed.
      </SafeConfirmDialog>
      </NestedDialog>
    </>
  );
}

export default function PrayerRequestsPage() {
  const { user } = useAuth();
  const leadership = useIsLeadership();
  const [filters, setFilters] = useState<Omit<PrayerFilters, 'userId' | 'search'>>({ status: 'open', category: '', assignment: '', confidential: '', page: 1 });
  const [search, setSearch] = useState('');
  const debounced = useDebouncedValue(search);
  const list = usePrayerRequests({ ...filters, search: debounced, userId: user?.id ?? '' });
  const [open, setOpen] = useState<PrayerRequest | null>(null);
  const set = (patch: Partial<typeof filters>) => setFilters((f) => ({ ...f, page: 1, ...patch }));
  const names = useStaffNames((list.data?.rows ?? []).map((r) => r.assigned_to));

  return (
    <>
      <Seo title="Prayer requests" noindex />
      <AdminPageHeader
        title="Prayer requests"
        description={
          leadership
            ? 'Review and pray through requests, assign them, and keep internal notes. You can also see requests submitted privately (confidential).'
            : 'Review and pray through requests, assign them to yourself, and keep internal notes. Requests submitted privately are seen only by ministry leadership.'
        }
      />
      <Toolbar>
        <SearchField
          label="Search requests"
          placeholder="Words in the request or a name"
          value={search}
          onChange={(v) => {
            setSearch(v);
            set({});
          }}
        />
        <SelectField label="Status" className="sm:w-48" value={filters.status} onChange={(e) => set({ status: e.target.value as PrayerFilters['status'] })}>
          <option value="open">Open (new or praying)</option>
          <option value="">All</option>
          {Constants.public.Enums.prayer_status.map((s) => (
            <option key={s} value={s}>
              {humanize(s)}
            </option>
          ))}
        </SelectField>
        <SelectField label="Category" className="sm:w-44" value={filters.category} onChange={(e) => set({ category: e.target.value as PrayerCategory | '' })}>
          <option value="">All</option>
          {Constants.public.Enums.prayer_category.map((c) => (
            <option key={c} value={c}>
              {humanize(c)}
            </option>
          ))}
        </SelectField>
        <SelectField label="Assigned" className="sm:w-44" value={filters.assignment} onChange={(e) => set({ assignment: e.target.value as PrayerFilters['assignment'] })}>
          <option value="">Anyone</option>
          <option value="mine">Assigned to me</option>
          <option value="unassigned">Unassigned</option>
        </SelectField>
        {leadership && (
          <SelectField label="Confidential" className="sm:w-48" value={filters.confidential} onChange={(e) => set({ confidential: e.target.value as PrayerFilters['confidential'] })}>
            <option value="">Include</option>
            <option value="only">Confidential only</option>
            <option value="exclude">Exclude</option>
          </SelectField>
        )}
      </Toolbar>

      <DataTable
        caption="Prayer requests"
        rows={list.data?.rows}
        loading={list.isLoading}
        error={list.error}
        onRetry={() => list.refetch()}
        rowKey={(r) => r.id}
        empty={
          filters.status === 'open' && !debounced && !filters.category && !filters.assignment
            ? { title: 'No open prayer requests', body: 'New requests from the prayer page will appear here. Choose “All” to see closed ones.' }
            : { title: 'No requests match these filters', body: 'Clear the search or change the filters.' }
        }
        columns={[
          {
            header: 'Request',
            cell: (r) => (
              <div className="min-w-[14rem] max-w-xl">
                <button type="button" onClick={() => setOpen(r)} className="text-left underline-offset-4 hover:underline focus-visible:underline">
                  {excerpt(r.request)}
                </button>
                <p className="mt-1 text-xs text-mist-600">
                  {r.name ?? 'No name given'} · {humanize(r.category)}
                </p>
              </div>
            ),
          },
          {
            header: 'Flags',
            hideOnMobile: true,
            cell: (r) => (
              <div className="flex flex-col items-start gap-1.5">
                {r.is_confidential && <Badge tone="danger">Confidential</Badge>}
                {r.follow_up_permitted ? <Badge tone="success">Follow-up OK</Badge> : <Badge>No follow-up</Badge>}
              </div>
            ),
          },
          { header: 'Status', cell: (r) => <StatusBadge value={r.status} tones={STATUS_TONES} /> },
          {
            header: 'Assigned',
            hideOnMobile: true,
            cell: (r) => (
              <span className="text-xs">{!r.assigned_to ? '—' : r.assigned_to === user?.id ? 'You' : (names.data?.get(r.assigned_to) ?? 'Team member')}</span>
            ),
          },
          { header: 'Received', hideOnMobile: true, cell: (r) => <span className="text-xs">{formatDate(r.created_at)}</span> },
        ]}
      />
      <ResultSummary page={filters.page} pageSize={PAGE_SIZE} total={list.data?.total} noun="requests" />
      <Pagination page={filters.page} pageSize={PAGE_SIZE} total={list.data?.total ?? 0} onPageChange={(page) => setFilters((f) => ({ ...f, page }))} />

      <Dialog open={!!open} onClose={() => setOpen(null)} title="Prayer request" size="lg">
        {open && <PrayerDetail key={open.id} request={open} onClose={() => setOpen(null)} onDeleted={() => setOpen(null)} />}
      </Dialog>
    </>
  );
}
