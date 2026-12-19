import { useState } from 'react';
import { Pin } from 'lucide-react';
import { Badge, EmptyState, ErrorState, Pagination, Seo, Skeleton } from '@/components/ui';
import { formatDate } from '@/lib/utils';
import { AUDIENCE } from './lib/format';
import { useAnnouncements } from './queries';

const PAGE_SIZE = 10;

export default function AnnouncementsPage() {
  const [page, setPage] = useState(1);
  const q = useAnnouncements(page, PAGE_SIZE);

  return (
    <>
      <Seo title="Announcements" noindex />
      <h1 className="text-4xl">Announcements</h1>
      <p className="mt-4 max-w-2xl text-lg text-mist-600">News and notices from the ministry for members.</p>

      <div className="mt-10" aria-live="polite" aria-busy={q.isLoading || undefined}>
        {q.isLoading ? (
          <div className="flex flex-col gap-10 border-t border-ink/15 pt-8">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex flex-col gap-3">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-7 w-2/3" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-5/6" />
              </div>
            ))}
          </div>
        ) : q.isError ? (
          <ErrorState title="Announcements did not load" onRetry={() => q.refetch()} />
        ) : !q.data || q.data.items.length === 0 ? (
          <EmptyState title="No announcements right now">
            When the ministry shares news for members, it will appear here. You can also choose which news reaches your inbox in
            account settings.
          </EmptyState>
        ) : (
          <>
            <ol className="flex flex-col">
              {q.data.items.map((a) => (
                <li key={a.id} id={`a-${a.id}`} className="scroll-mt-28 border-t border-ink/15 py-8">
                  <article aria-labelledby={`a-${a.id}-title`} className="max-w-prose">
                    <div className="flex flex-wrap items-center gap-2 text-sm text-mist-600">
                      <time dateTime={a.published_at ?? undefined}>{formatDate(a.published_at)}</time>
                      {a.is_pinned && (
                        <Badge tone="gold">
                          <Pin className="mr-1 h-3 w-3" aria-hidden="true" />
                          Pinned
                        </Badge>
                      )}
                      {a.audience === 'partners' && <Badge>{AUDIENCE.partners}</Badge>}
                    </div>
                    <h2 id={`a-${a.id}-title`} className="mt-2 text-2xl">
                      {a.title}
                    </h2>
                    {a.body && <div className="mt-4 whitespace-pre-line text-base leading-[1.8]">{a.body}</div>}
                    {a.expires_at && <p className="mt-4 text-xs text-mist-600">Shown until {formatDate(a.expires_at)}</p>}
                  </article>
                </li>
              ))}
            </ol>
            <Pagination
              page={page}
              pageSize={PAGE_SIZE}
              total={q.data.total}
              onPageChange={(p) => {
                setPage(p);
                window.scrollTo(0, 0);
              }}
            />
          </>
        )}
      </div>
    </>
  );
}
