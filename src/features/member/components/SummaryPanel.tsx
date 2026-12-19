import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button, Skeleton } from '@/components/ui';
import { cn } from '@/lib/utils';

interface Props {
  title: string;
  /** The full section this panel summarises. */
  to: string;
  linkLabel: string;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  /** Shown when the query succeeded with nothing to list. */
  empty: ReactNode | null;
  children: ReactNode;
  className?: string;
}

/**
 * One dashboard summary: a heading with a link to the full section, then the loading, error,
 * empty or success state of its query. Panels are divided by hairlines, not boxed as cards.
 */
export function SummaryPanel({ title, to, linkLabel, isLoading, isError, onRetry, empty, children, className }: Props) {
  const headingId = `panel-${to.replace(/\W+/g, '-')}`;
  return (
    <section aria-labelledby={headingId} className={cn('border-t border-ink/15 pt-6', className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={headingId} className="text-2xl">
          {title}
        </h2>
        <Link to={to} className="shrink-0 text-sm font-semibold text-gold-700 underline-offset-4 hover:underline">
          {linkLabel}
        </Link>
      </div>
      <div className="mt-5" aria-live="polite" aria-busy={isLoading || undefined}>
        {isLoading ? (
          <div className="flex flex-col gap-3" aria-label={`Loading ${title.toLowerCase()}`}>
            <Skeleton className="h-5 w-3/4" />
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-5 w-1/2" />
          </div>
        ) : isError ? (
          <div role="alert" className="flex flex-col items-start gap-3 text-sm text-mist-600">
            <p>This did not load. Check your connection and try again.</p>
            <Button variant="outline" size="sm" onClick={onRetry}>
              Try again
            </Button>
          </div>
        ) : empty ? (
          <div className="text-sm leading-6 text-mist-600">{empty}</div>
        ) : (
          children
        )}
      </div>
    </section>
  );
}

/** A row in a panel list: main text on the left, small meta on the right or below. */
export function SummaryRow({ children, meta, to }: { children: ReactNode; meta?: ReactNode; to?: string }) {
  const body = (
    <>
      <span className="min-w-0 flex-1">{children}</span>
      {meta && <span className="shrink-0 text-xs text-mist-600 sm:text-right">{meta}</span>}
    </>
  );
  return (
    <li className="border-b border-ink/10 last:border-b-0">
      {to ? (
        <Link to={to} className="flex min-h-11 flex-col gap-1 py-3 hover:text-gold-700 sm:flex-row sm:items-center sm:gap-4">
          {body}
        </Link>
      ) : (
        <div className="flex min-h-11 flex-col gap-1 py-3 sm:flex-row sm:items-center sm:gap-4">{body}</div>
      )}
    </li>
  );
}
