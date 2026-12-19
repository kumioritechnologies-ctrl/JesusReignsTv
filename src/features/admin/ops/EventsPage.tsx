import { useState } from 'react';
import { Plus } from 'lucide-react';
import { AdminPageHeader, DataTable, Toolbar } from '@/components/admin/AdminKit';
import { Badge, Button, Pagination, SelectField, Seo, useToast } from '@/components/ui';
import { SafeConfirmDialog } from './shared/SafeConfirmDialog';
import { Constants } from '@/integrations/supabase/types';
import { dbErrorMessage } from './shared/data';
import { FilterChips, ResultSummary, SearchField, StatusBadge, useDebouncedValue } from './shared/components';
import { humanize, PAGE_SIZE } from './shared/logic';
import { EventFormDialog } from './events/EventFormDialog';
import { RegistrationsDialog } from './events/RegistrationsDialog';
import { useDeleteEvent, useEvents, useSaveEvent, type EventRow, type EventStatus, type EventType, type EventWhen } from './events/queries';

const STATUS_TONES = { draft: 'neutral', published: 'success', postponed: 'warning', cancelled: 'danger', completed: 'neutral' } as const;

/** "Sat 14 Mar 2027, 18:30–21:00 (Africa/Johannesburg)" in the event's own zone. */
function eventWhen(e: EventRow) {
  const tz = e.timezone || 'UTC';
  const day = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' });
  const start = new Date(e.starts_at);
  const end = e.ends_at ? new Date(e.ends_at) : null;
  const sameDay = end && day.format(end) === day.format(start);
  const range = end ? (sameDay ? `${time.format(start)}–${time.format(end)}` : `${time.format(start)} to ${day.format(end)} ${time.format(end)}`) : time.format(start);
  return { day: day.format(start), range, tz: tz.replace(/_/g, ' ') };
}

function location(e: EventRow) {
  const place = [e.venue_name, e.city, e.country].filter(Boolean).join(', ');
  if (e.is_online) return place ? `Online and ${place}` : 'Online';
  return place || '—';
}

/** Fields a copy keeps; identity, status and featuring start fresh. */
function duplicateOf(e: EventRow): Partial<EventRow> {
  const { id: _id, slug: _slug, created_at: _c, updated_at: _u, ...rest } = e;
  return { ...rest, title: e.title, status: 'draft', is_featured: false, is_placeholder: false };
}

/** Date, time and zone on one line (used where the "When" column is hidden). */
function EventWhenInline({ event }: { event: Parameters<typeof eventWhen>[0] }) {
  const w = eventWhen(event);
  return (
    <>
      {w.day}, {w.range} <span className="text-mist-600">({w.tz})</span>
    </>
  );
}

export default function EventsPage() {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<EventStatus | ''>('');
  const [type, setType] = useState<EventType | ''>('');
  const [when, setWhen] = useState<EventWhen>('upcoming');
  const [page, setPage] = useState(1);
  const debounced = useDebouncedValue(search);
  const events = useEvents({ search: debounced, status, type, when, page });
  const save = useSaveEvent();
  const del = useDeleteEvent();

  const [editing, setEditing] = useState<Partial<EventRow> | null | 'new'>(null);
  const [cancelling, setCancelling] = useState<EventRow | null>(null);
  const [deleting, setDeleting] = useState<EventRow | null>(null);
  const [viewingRegs, setViewingRegs] = useState<EventRow | null>(null);
  const resetPage = () => setPage(1);
  const filtered = !!debounced || !!status || !!type;

  return (
    <>
      <Seo title="Events" noindex />
      <AdminPageHeader
        title="Events"
        description="Create and publish ministry events, manage registrations and export attendee lists."
        actions={
          <Button onClick={() => setEditing('new')}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Create an event
          </Button>
        }
      />
      <div className="mb-4">
        <FilterChips
          label="Which events"
          value={when}
          options={[
            { value: 'upcoming', label: 'Upcoming' },
            { value: 'past', label: 'Past' },
            { value: 'all', label: 'All' },
          ]}
          onChange={(v) => {
            setWhen(v);
            resetPage();
          }}
        />
      </div>
      <Toolbar>
        <SearchField
          label="Search events"
          placeholder="Title, venue or city"
          value={search}
          onChange={(v) => {
            setSearch(v);
            resetPage();
          }}
        />
        <SelectField
          label="Status"
          className="sm:w-44"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as EventStatus | '');
            resetPage();
          }}
        >
          <option value="">Any status</option>
          {Constants.public.Enums.event_status.map((s) => (
            <option key={s} value={s}>
              {humanize(s)}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Type"
          className="sm:w-48"
          value={type}
          onChange={(e) => {
            setType(e.target.value as EventType | '');
            resetPage();
          }}
        >
          <option value="">Any type</option>
          {Constants.public.Enums.event_type.map((t) => (
            <option key={t} value={t}>
              {humanize(t)}
            </option>
          ))}
        </SelectField>
      </Toolbar>

      <DataTable
        caption="Events"
        rows={events.data?.rows}
        loading={events.isLoading}
        error={events.error}
        onRetry={() => events.refetch()}
        rowKey={(e) => e.id}
        empty={
          filtered
            ? { title: 'No events match these filters', body: 'Clear the search or choose another status or type.' }
            : when === 'upcoming'
              ? {
                  title: 'No upcoming events',
                  body: 'Create an event and publish it to show it on the Events page and homepage.',
                  action: <Button onClick={() => setEditing('new')}>Create an event</Button>,
                }
              : { title: 'No events here yet', body: 'Events you create will be listed here.' }
        }
        columns={[
          {
            header: 'Event',
            cell: (e) => (
              <div className="min-w-[12rem]">
                <button type="button" className="text-left font-semibold underline-offset-4 hover:underline focus-visible:underline" onClick={() => setEditing(e)}>
                  {e.title}
                </button>
                <p className="text-xs text-mist-600">
                  {humanize(e.event_type)} · {location(e)}
                </p>
                {/* On a phone the date and status columns are hidden; show them here instead. */}
                <p className="mt-1 text-xs text-ink md:hidden">
                  <EventWhenInline event={e} />
                </p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <span className="md:hidden">
                    <StatusBadge value={e.status} tones={STATUS_TONES} />
                  </span>
                  {e.is_placeholder && <Badge tone="warning">Placeholder</Badge>}
                  {e.is_featured && <Badge tone="gold">Featured</Badge>}
                  {e.registration_enabled && <Badge>Registration open</Badge>}
                </div>
              </div>
            ),
          },
          {
            header: 'When',
            hideOnMobile: true,
            cell: (e) => {
              const w = eventWhen(e);
              return (
                <div className="text-xs">
                  <p className="font-semibold text-ink">{w.day}</p>
                  <p>{w.range}</p>
                  <p className="text-mist-600">{w.tz}</p>
                </div>
              );
            },
          },
          { header: 'Status', hideOnMobile: true, cell: (e) => <StatusBadge value={e.status} tones={STATUS_TONES} /> },
          {
            header: 'Actions',
            className: 'text-right',
            hideOnMobile: true,
            cell: (e) => (
              <div className="flex flex-wrap justify-end gap-1">
                <Button size="sm" variant="outline" onClick={() => setEditing(e)} aria-label={`Edit ${e.title}`}>
                  Edit
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setViewingRegs(e)} aria-label={`Registrations for ${e.title}`}>
                  Registrations
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setEditing(duplicateOf(e))} aria-label={`Duplicate ${e.title}`}>
                  Duplicate
                </Button>
                {e.status !== 'cancelled' && e.status !== 'completed' && (
                  <Button size="sm" variant="ghost" onClick={() => setCancelling(e)} aria-label={`Cancel event ${e.title}`}>
                    Cancel event
                  </Button>
                )}
                <Button size="sm" variant="ghost" className="text-danger" onClick={() => setDeleting(e)} aria-label={`Delete ${e.title}`}>
                  Delete
                </Button>
              </div>
            ),
          },
        ]}
      />
      {/* On a phone the table hides the actions column, so offer them per row below the table. */}
      <MobileActions rows={events.data?.rows} onRegs={setViewingRegs} onDuplicate={(e) => setEditing(duplicateOf(e))} onCancel={setCancelling} onDelete={setDeleting} />
      <ResultSummary page={page} pageSize={PAGE_SIZE} total={events.data?.total} noun="events" />
      <Pagination page={page} pageSize={PAGE_SIZE} total={events.data?.total ?? 0} onPageChange={setPage} />

      <EventFormDialog open={editing !== null} event={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      <RegistrationsDialog event={viewingRegs} onClose={() => setViewingRegs(null)} />
      <SafeConfirmDialog
        open={!!cancelling}
        title="Cancel this event?"
        confirmLabel="Cancel event"
        cancelLabel="Keep the event"
        destructive
        loading={save.isPending}
        onClose={() => setCancelling(null)}
        onConfirm={async () => {
          if (!cancelling) return;
          try {
            await save.mutateAsync({ id: cancelling.id, values: { title: cancelling.title, slug: cancelling.slug, starts_at: cancelling.starts_at, status: 'cancelled', registration_enabled: false } });
            toast.success(`“${cancelling.title}” is marked cancelled.`);
            setCancelling(null);
          } catch (err) {
            toast.error(dbErrorMessage(err));
          }
        }}
      >
        “{cancelling?.title}” will stay on the website with a Cancelled notice, and registration will close. If the event has not taken place yet,
        everyone with a current registration is <strong>emailed automatically</strong> to tell them it is cancelled.
      </SafeConfirmDialog>
      <SafeConfirmDialog
        open={!!deleting}
        title="Delete this event?"
        confirmLabel="Delete event and registrations"
        destructive
        loading={del.isPending}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await del.mutateAsync(deleting.id);
            toast.success(`“${deleting.title}” was deleted.`);
            setDeleting(null);
          } catch (err) {
            toast.error(dbErrorMessage(err));
          }
        }}
      >
        “{deleting?.title}” and <strong>all of its registrations</strong> will be permanently removed. This cannot be undone. To keep a record, cancel the
        event instead, or export the registrations first.
      </SafeConfirmDialog>
    </>
  );
}

function MobileActions({
  rows,
  onRegs,
  onDuplicate,
  onCancel,
  onDelete,
}: {
  rows: EventRow[] | undefined;
  onRegs: (e: EventRow) => void;
  onDuplicate: (e: EventRow) => void;
  onCancel: (e: EventRow) => void;
  onDelete: (e: EventRow) => void;
}) {
  const [selected, setSelected] = useState('');
  if (!rows?.length) return null;
  const e = rows.find((r) => r.id === selected);
  return (
    <div className="mt-4 flex flex-col gap-3 rounded-control border border-ink/10 bg-white p-4 md:hidden">
      <SelectField label="More actions for" value={selected} onChange={(ev) => setSelected(ev.target.value)}>
        <option value="">Choose an event</option>
        {rows.map((r) => (
          <option key={r.id} value={r.id}>
            {r.title}
          </option>
        ))}
      </SelectField>
      {e && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => onRegs(e)}>
            Registrations
          </Button>
          <Button size="sm" variant="outline" onClick={() => onDuplicate(e)}>
            Duplicate
          </Button>
          {e.status !== 'cancelled' && e.status !== 'completed' && (
            <Button size="sm" variant="outline" onClick={() => onCancel(e)}>
              Cancel event
            </Button>
          )}
          <Button size="sm" variant="danger" onClick={() => onDelete(e)}>
            Delete
          </Button>
        </div>
      )}
    </div>
  );
}
