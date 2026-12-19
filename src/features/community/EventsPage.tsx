import { useId } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button, EmptyState, ErrorState, PageHeader, Pagination, Section, SelectField, Seo, Skeleton } from '@/components/ui';
import { cn } from '@/lib/utils';
import { EventListItem } from './components/EventBits';
import { EVENT_TYPE_PLURALS, EVENT_TYPES, isEventType } from './lib/labels';
import { parseEventListFilter, type EventListFilter } from './lib/schemas';
import { useEventsList } from './queries';

const PAGE_SIZE = 10;

export default function EventsPage() {
  const [params, setParams] = useSearchParams();
  const filter = parseEventListFilter(params);
  const { data, isLoading, isError, refetch, isFetching } = useEventsList(filter, PAGE_SIZE);
  const tabsId = useId();

  function update(next: Partial<EventListFilter>) {
    const merged = { ...filter, page: 1, ...next };
    const p = new URLSearchParams();
    if (merged.when === 'past') p.set('when', 'past');
    if (merged.type) p.set('type', merged.type);
    if (merged.page > 1) p.set('page', String(merged.page));
    setParams(p);
  }

  const typeLabel = filter.type ? EVENT_TYPE_PLURALS[filter.type].toLowerCase() : 'events';

  return (
    <>
      <Seo
        title="Events"
        description="Upcoming Jesus Reigns TV conferences, revivals, services, outreach events and prayer meetings — with dates, venues and registration."
      />
      <PageHeader title="Events" lede="Conferences, revivals, services, outreach and prayer meetings. Find a gathering and register to attend." />

      <Section surface="light">
        <div className="flex flex-col gap-6 border-b hairline pb-8 md:flex-row md:items-end md:justify-between">
          <div role="group" aria-labelledby={`${tabsId}-label`} className="flex flex-col gap-2">
            <span id={`${tabsId}-label`} className="text-sm font-semibold">
              Show
            </span>
            <div className="inline-flex w-fit rounded-control border border-ink/20 bg-white p-1">
              {(['upcoming', 'past'] as const).map((when) => (
                <button
                  key={when}
                  type="button"
                  aria-pressed={filter.when === when}
                  onClick={() => update({ when })}
                  className={cn(
                    'min-h-11 rounded-[4px] px-5 text-sm font-semibold transition-colors',
                    filter.when === when ? 'bg-ink text-ivory' : 'text-ink hover:bg-ink/[0.06]',
                  )}
                >
                  {when === 'upcoming' ? 'Upcoming events' : 'Past events'}
                </button>
              ))}
            </div>
          </div>
          <SelectField
            label="Type of event"
            className="md:w-72"
            value={filter.type ?? ''}
            onChange={(e) => update({ type: isEventType(e.target.value) ? e.target.value : null })}
          >
            <option value="">All types of event</option>
            {EVENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {EVENT_TYPE_PLURALS[t]}
              </option>
            ))}
          </SelectField>
        </div>

        <div className="max-w-4xl" aria-busy={isFetching || undefined}>
          <h2 className="sr-only" aria-live="polite">
            {filter.when === 'upcoming' ? 'Upcoming' : 'Past'} {typeLabel}
            {data ? `, ${data.total} found` : ''}
          </h2>
          {isLoading ? (
            <div aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex gap-6 border-b hairline py-7">
                  <Skeleton className="h-24 w-[4.5rem]" />
                  <div className="flex flex-1 flex-col gap-3">
                    <Skeleton className="h-4 w-24" />
                    <Skeleton className="h-7 w-2/3" />
                    <Skeleton className="h-4 w-1/2" />
                  </div>
                </div>
              ))}
            </div>
          ) : isError ? (
            <ErrorState title="Events did not load" onRetry={() => void refetch()} className="mx-0" />
          ) : !data || data.rows.length === 0 ? (
            <EmptyState
              className="mx-0"
              title={
                filter.page > 1
                  ? 'There are no more events on this list'
                  : filter.when === 'upcoming'
                    ? `No upcoming ${typeLabel} are scheduled yet`
                    : `No past ${typeLabel} to show`
              }
              action={
                <div className="flex flex-wrap gap-3">
                  {filter.page > 1 && (
                    <Button variant="outline" onClick={() => update({ page: 1 })}>
                      Back to the first page
                    </Button>
                  )}
                  {filter.type && (
                    <Button variant="outline" onClick={() => update({ type: null })}>
                      Show all types of event
                    </Button>
                  )}
                  {filter.when === 'upcoming' ? (
                    <Button variant="outline" onClick={() => update({ when: 'past' })}>
                      See past events
                    </Button>
                  ) : (
                    <Button variant="outline" onClick={() => update({ when: 'upcoming' })}>
                      See upcoming events
                    </Button>
                  )}
                </div>
              }
            >
              {filter.when === 'upcoming'
                ? 'New events are announced on this page as soon as they are confirmed.'
                : 'Events appear here once they have taken place.'}
            </EmptyState>
          ) : (
            <>
              <ul>
                {data.rows.map((e) => (
                  <li key={e.id} className="border-b hairline">
                    <EventListItem event={e} />
                  </li>
                ))}
              </ul>
              <Pagination page={filter.page} pageSize={PAGE_SIZE} total={data.total} onPageChange={(page) => update({ page })} />
            </>
          )}
        </div>
      </Section>
    </>
  );
}
