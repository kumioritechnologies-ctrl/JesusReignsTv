import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, ButtonLink, ConfirmDialog, EmptyState, ErrorState, Seo, Skeleton, useToast } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { errorMessage } from '@/lib/utils';
import { MemberHeading } from './components/bits';
import { EventDateBlock, EventStatusBadge } from './components/EventBits';
import { shortLocation } from './lib/eventLocation';
import { formatEventSchedule, hasEventEnded } from './lib/eventTime';
import { REGISTRATION_STATUS_LABELS, type RegistrationStatus } from './lib/labels';
import { useCancelRegistration, useMyRegistrations, type MyRegistration } from './queries';

const STATUS_TONE: Record<RegistrationStatus, 'success' | 'warning' | 'neutral'> = {
  registered: 'success',
  waitlisted: 'warning',
  cancelled: 'neutral',
  attended: 'neutral',
};

function canCancel(r: MyRegistration) {
  return (r.status === 'registered' || r.status === 'waitlisted') && !!r.event && !hasEventEnded(r.event);
}

function RegistrationRow({ r, onCancel }: { r: MyRegistration; onCancel: (r: MyRegistration) => void }) {
  const e = r.event;
  if (!e) {
    return (
      <article className="py-6 text-sm text-mist-600">
        A registration for an event that is no longer listed ({REGISTRATION_STATUS_LABELS[r.status].toLowerCase()}).
      </article>
    );
  }
  const schedule = formatEventSchedule(e);
  const place = shortLocation(e);
  return (
    <article aria-labelledby={`reg-${r.id}`} className="flex gap-5 py-7 sm:gap-8">
      <EventDateBlock startsAt={e.starts_at} timezone={e.timezone} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={STATUS_TONE[r.status]}>{REGISTRATION_STATUS_LABELS[r.status]}</Badge>
          <EventStatusBadge status={e.status} />
        </div>
        <h3 id={`reg-${r.id}`} className="mt-2 text-xl">
          <Link to={`/events/${e.slug}`} className="hover:underline hover:decoration-gold hover:underline-offset-4">
            {e.title}
          </Link>
        </h3>
        <p className="mt-1 text-sm">
          {schedule.date} · {schedule.time}
        </p>
        {place && <p className="text-sm text-mist-600">{place}</p>}
        <p className="mt-2 text-sm text-mist-600 [overflow-wrap:anywhere]">
          {r.attendees_count === 1 ? '1 person' : `${r.attendees_count} people`} · registered as {r.full_name} ({r.email})
        </p>
        {canCancel(r) && (
          <Button variant="ghost" className="-ml-5 mt-3" onClick={() => onCancel(r)}>
            Cancel registration
          </Button>
        )}
      </div>
    </article>
  );
}

export default function MyEventsPage() {
  const { user } = useAuth();
  const { data, isLoading, isError, refetch } = useMyRegistrations(user?.id);
  const cancel = useCancelRegistration(user?.id);
  const toast = useToast();
  const [pending, setPending] = useState<MyRegistration | null>(null);

  async function confirmCancel() {
    if (!pending) return;
    try {
      await cancel.mutateAsync({ id: pending.id, eventId: pending.event?.id ?? null });
      toast.success('Your registration has been cancelled.');
      setPending(null);
    } catch (err) {
      toast.error(errorMessage(err, 'Your registration could not be cancelled. Please try again.'));
    }
  }

  const upcoming = (data ?? [])
    .filter((r) => r.event && !hasEventEnded(r.event))
    .sort((a, b) => new Date(a.event!.starts_at).getTime() - new Date(b.event!.starts_at).getTime());
  const past = (data ?? []).filter((r) => !r.event || hasEventEnded(r.event));

  return (
    <>
      <Seo title="My events" noindex />
      <MemberHeading
        title="Events"
        lede="Events you registered for while signed in."
        action={<ButtonLink to="/events">See upcoming events</ButtonLink>}
      />

      {isLoading ? (
        <div className="flex flex-col gap-6" aria-hidden="true">
          {[0, 1].map((i) => (
            <div key={i} className="flex gap-6 border-b hairline pb-6">
              <Skeleton className="h-24 w-[4.5rem]" />
              <div className="flex flex-1 flex-col gap-3">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-6 w-2/3" />
              </div>
            </div>
          ))}
        </div>
      ) : isError ? (
        <ErrorState title="Your event registrations did not load" onRetry={() => void refetch()} className="mx-0" />
      ) : !data || data.length === 0 ? (
        <EmptyState className="mx-0" title="You have not registered for any events yet" action={<ButtonLink to="/events">See upcoming events</ButtonLink>}>
          When you register for an event while signed in, it appears here and you can cancel it if your plans change. Registrations made while
          signed out are not linked to your account.
        </EmptyState>
      ) : (
        <div className="flex max-w-3xl flex-col gap-14">
          <section aria-labelledby="upcoming-regs">
            <h2 id="upcoming-regs" className="text-2xl">
              Coming up
            </h2>
            {upcoming.length === 0 ? (
              <p className="mt-4 text-mist-600">
                You have no upcoming registrations.{' '}
                <Link to="/events" className="font-semibold text-ink underline underline-offset-4">
                  Find an event
                </Link>
                .
              </p>
            ) : (
              <ul className="mt-2">
                {upcoming.map((r) => (
                  <li key={r.id} className="border-b hairline last:border-b-0">
                    <RegistrationRow r={r} onCancel={setPending} />
                  </li>
                ))}
              </ul>
            )}
          </section>
          {past.length > 0 && (
            <section aria-labelledby="past-regs">
              <h2 id="past-regs" className="text-2xl">
                Past events
              </h2>
              <ul className="mt-2">
                {past.map((r) => (
                  <li key={r.id} className="border-b hairline last:border-b-0">
                    <RegistrationRow r={r} onCancel={setPending} />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      <ConfirmDialog
        open={!!pending}
        title="Cancel your registration?"
        confirmLabel="Cancel registration"
        cancelLabel="Keep my place"
        destructive
        loading={cancel.isPending}
        onConfirm={() => void confirmCancel()}
        onClose={() => !cancel.isPending && setPending(null)}
      >
        {pending?.event ? (
          <>
            Your place at <strong className="text-ink">{pending.event.title}</strong> will be released. To attend later you would need to register
            again, if places are still available.
          </>
        ) : (
          'Your place will be released.'
        )}
      </ConfirmDialog>
    </>
  );
}
