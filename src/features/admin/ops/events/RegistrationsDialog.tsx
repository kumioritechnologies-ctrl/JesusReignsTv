import { useState } from 'react';
import { DataTable, Toolbar } from '@/components/admin/AdminKit';
import { Button, Dialog, Pagination, SelectField, useToast } from '@/components/ui';
import { Constants } from '@/integrations/supabase/types';
import { toCsv } from '@/lib/csv';
import { formatDate } from '@/lib/utils';
import { dbErrorMessage } from '../shared/data';
import { ExportButton, NestedDialog, ResultSummary, SearchField, StatusBadge, useDebouncedValue } from '../shared/components';
import { PAGE_SIZE, placesOverCapacity, todayStamp } from '../shared/logic';
import { SafeConfirmDialog } from '../shared/SafeConfirmDialog';
import {
  fetchAllRegistrations,
  useRegistrationCounts,
  useRegistrations,
  useSetRegistrationStatus,
  type EventRow,
  type Registration,
  type RegistrationStatus,
} from './queries';

const TONES = { registered: 'success', waitlisted: 'warning', cancelled: 'neutral', attended: 'gold' } as const;

export function RegistrationsDialog({ event, onClose }: { event: EventRow | null; onClose: () => void }) {
  return (
    <Dialog open={!!event} onClose={onClose} title={event ? `Registrations: ${event.title}` : 'Registrations'} size="lg">
      {event && <RegistrationsBody key={event.id} event={event} />}
    </Dialog>
  );
}

function RegistrationsBody({ event }: { event: EventRow }) {
  const toast = useToast();
  const [status, setStatus] = useState<RegistrationStatus | ''>('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const debounced = useDebouncedValue(search);
  const counts = useRegistrationCounts(event.id);
  const regs = useRegistrations({ eventId: event.id, status, search: debounced, page });
  const setRegStatus = useSetRegistrationStatus();
  const [confirming, setConfirming] = useState<{ r: Registration; next: RegistrationStatus; over: number } | null>(null);
  const c = counts.data;

  async function change(r: Registration, next: RegistrationStatus) {
    try {
      await setRegStatus.mutateAsync({ id: r.id, status: next });
      void counts.refetch();
      toast.success(`${r.full_name} is now marked ${next}.`);
    } catch (err) {
      toast.error(dbErrorMessage(err, { duplicate: 'This person already has another active registration for this event.' }));
    }
  }

  /** Cancelling always asks first; giving someone a place asks first only if it would overbook the event. */
  function request(r: Registration, next: RegistrationStatus) {
    const over = placesOverCapacity(c, r, next);
    if (next === 'cancelled' || over > 0) setConfirming({ r, next, over });
    else void change(r, next);
  }

  return (
    <div>
      <p className="mb-4 text-sm text-mist-600" aria-live="polite">
        {c
          ? `${c.registered_attendees} attending${c.capacity ? ` of ${c.capacity} places` : ''}${c.waitlisted_attendees ? `, ${c.waitlisted_attendees} on the waiting list` : ''}.`
          : counts.isLoading
            ? 'Counting registrations…'
            : counts.error
              ? 'The place count did not load.'
              : 'This event is a draft, so it is not taking registrations yet.'}
        {!event.registration_enabled && ' On-site registration is switched off for this event.'}
      </p>
      <Toolbar>
        <SearchField
          label="Search registrations"
          placeholder="Name, email or phone"
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
        />
        <SelectField
          label="Status"
          className="sm:w-48"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as RegistrationStatus | '');
            setPage(1);
          }}
        >
          <option value="">All</option>
          {Constants.public.Enums.registration_status.map((s) => (
            <option key={s} value={s}>
              {s.charAt(0).toUpperCase() + s.slice(1)}
            </option>
          ))}
        </SelectField>
        <ExportButton
          filename={`registrations-${event.slug}-${todayStamp()}`}
          build={async () => {
            const rows = await fetchAllRegistrations({ eventId: event.id, status, search: debounced });
            const csv = toCsv(rows, [
              { header: 'Event', value: () => event.title },
              { header: 'Full name', value: (r) => r.full_name },
              { header: 'Email', value: (r) => r.email },
              { header: 'Phone', value: (r) => r.phone },
              { header: 'Attendees', value: (r) => r.attendees_count },
              { header: 'Status', value: (r) => r.status },
              { header: 'Notes', value: (r) => r.notes },
              { header: 'Registered at', value: (r) => r.created_at },
              { header: 'Cancelled at', value: (r) => r.cancelled_at },
              { header: 'Member account', value: (r) => (r.user_id ? 'yes' : 'no') },
            ]);
            return { csv, count: rows.length };
          }}
        />
      </Toolbar>
      <DataTable
        caption={`Registrations for ${event.title}`}
        rows={regs.data?.rows}
        loading={regs.isLoading}
        error={regs.error}
        onRetry={() => regs.refetch()}
        rowKey={(r) => r.id}
        empty={{
          title: debounced || status ? 'No registrations match' : 'No registrations yet',
          body: event.registration_enabled
            ? 'People who register on the event page will appear here.'
            : 'Switch on “Take registrations on this website” in the event to collect registrations here.',
        }}
        columns={[
          {
            header: 'Person',
            cell: (r) => (
              <div>
                <p className="font-semibold">{r.full_name}</p>
                <p className="break-all text-xs text-mist-600">{r.email}</p>
                {r.phone && <p className="text-xs text-mist-600">{r.phone}</p>}
                {r.notes && <p className="mt-1 text-xs italic text-mist-600">“{r.notes}”</p>}
              </div>
            ),
          },
          { header: 'People', className: 'w-16 text-right', cell: (r) => r.attendees_count },
          { header: 'Status', cell: (r) => <StatusBadge value={r.status} tones={TONES} /> },
          { header: 'Registered', hideOnMobile: true, cell: (r) => <span className="text-xs">{formatDate(r.created_at)}</span> },
          {
            header: 'Change',
            className: 'text-right',
            cell: (r) => (
              <div className="flex flex-wrap justify-end gap-1">
                {r.status !== 'attended' && r.status !== 'cancelled' && (
                  <Button size="sm" variant="ghost" disabled={setRegStatus.isPending} onClick={() => request(r, 'attended')} aria-label={`Attended: ${r.full_name}`}>
                    Attended
                  </Button>
                )}
                {r.status === 'waitlisted' && (
                  <Button size="sm" variant="ghost" disabled={setRegStatus.isPending} onClick={() => request(r, 'registered')} aria-label={`Give a place to ${r.full_name}`}>
                    Give a place
                  </Button>
                )}
                {r.status !== 'cancelled' ? (
                  <Button size="sm" variant="ghost" disabled={setRegStatus.isPending} onClick={() => request(r, 'cancelled')} aria-label={`Cancel the registration of ${r.full_name}`}>
                    Cancel
                  </Button>
                ) : (
                  <Button size="sm" variant="ghost" disabled={setRegStatus.isPending} onClick={() => request(r, 'registered')} aria-label={`Restore the registration of ${r.full_name}`}>
                    Restore
                  </Button>
                )}
              </div>
            ),
          },
        ]}
      />
      <ResultSummary page={page} pageSize={PAGE_SIZE} total={regs.data?.total} noun="registrations" />
      <Pagination page={page} pageSize={PAGE_SIZE} total={regs.data?.total ?? 0} onPageChange={setPage} />
      <NestedDialog>
        <SafeConfirmDialog
          open={!!confirming}
          title={confirming?.next === 'cancelled' ? 'Cancel this registration?' : 'Not enough places left'}
          confirmLabel={
            confirming?.next === 'cancelled' ? 'Cancel registration' : confirming?.next === 'attended' ? 'Mark attended anyway' : 'Give a place anyway'
          }
          cancelLabel="Keep as is"
          destructive={confirming?.next === 'cancelled'}
          onClose={() => setConfirming(null)}
          onConfirm={async () => {
            if (!confirming) return;
            await change(confirming.r, confirming.next);
            setConfirming(null);
          }}
        >
          {confirming &&
            (confirming.next === 'cancelled' ? (
              <>
                <strong>{confirming.r.full_name}</strong>
                {confirming.r.attendees_count > 1 ? ` (${confirming.r.attendees_count} people)` : ''} will no longer be expected at {event.title}.
                {confirming.r.status !== 'waitlisted' && c?.capacity
                  ? ' Their place is released. If the event fills up again, restoring them later may take it over capacity.'
                  : ''}{' '}
                They are not emailed about this change.
              </>
            ) : (
              <>
                {c?.registered_attendees} of {c?.capacity} places are already taken. Confirming{' '}
                <strong>{confirming.r.full_name}</strong>
                {confirming.r.attendees_count > 1 ? ` (${confirming.r.attendees_count} people)` : ''} takes the event{' '}
                <strong>
                  {confirming.over} {confirming.over === 1 ? 'place' : 'places'} over capacity
                </strong>
                . Only do this if the venue can take them.
              </>
            ))}
        </SafeConfirmDialog>
      </NestedDialog>
    </div>
  );
}
