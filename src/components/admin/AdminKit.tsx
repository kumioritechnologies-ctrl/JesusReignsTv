import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Skeleton } from '@/components/ui/Spinner';
import { EmptyState, ErrorState } from '@/components/ui/StatePanels';

/** Title row at the top of every admin screen, with the screen's main action on the right. */
export function AdminPageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <h1 className="text-3xl">{title}</h1>
        {description && <p className="mt-2 max-w-2xl text-sm text-mist-600">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-3">{actions}</div>}
    </div>
  );
}

/** One headline figure on the admin dashboard. `value` is null while loading. */
export function StatCard({ label, value, hint }: { label: string; value: ReactNode | null; hint?: ReactNode }) {
  return (
    <div className="rounded-control border border-ink/10 bg-white p-5">
      <p className="text-sm text-mist-600">{label}</p>
      <div className="mt-2 font-display text-3xl">{value === null ? <Skeleton className="h-9 w-24" /> : value}</div>
      {hint && <p className="mt-1 text-xs text-mist-600">{hint}</p>}
    </div>
  );
}

export interface Column<T> {
  header: string;
  cell: (row: T) => ReactNode;
  /** Tailwind classes for both header and body cells, e.g. 'w-40 text-right'. */
  className?: string;
  /** Hide on small screens to keep the table readable on a phone. */
  hideOnMobile?: boolean;
}

interface DataTableProps<T> {
  /** Read out by screen readers; describe the table, e.g. "Prayer requests". */
  caption: string;
  columns: Column<T>[];
  rows: T[] | undefined;
  rowKey: (row: T) => string;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  /** Shown when there are no rows. */
  empty: { title: string; body?: ReactNode; action?: ReactNode };
  onRowClick?: (row: T) => void;
}

/** The one table used across the admin panel: loading, error and empty states built in. */
export function DataTable<T>({ caption, columns, rows, rowKey, loading, error, onRetry, empty, onRowClick }: DataTableProps<T>) {
  if (error) return <ErrorState onRetry={onRetry} />;
  if (!loading && rows && rows.length === 0) {
    return (
      <div className="rounded-control border border-dashed border-ink/20 bg-white px-6">
        <EmptyState title={empty.title} action={empty.action}>{empty.body}</EmptyState>
      </div>
    );
  }
  return (
    <div className="overflow-x-auto rounded-control border border-ink/10 bg-white">
      <table className="w-full border-collapse text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="border-b border-ink/10 bg-ivory-200/60 text-xs text-mist-600">
          <tr>
            {columns.map((c) => (
              <th key={c.header} scope="col" className={cn('px-4 py-3 font-semibold', c.hideOnMobile && 'hidden md:table-cell', c.className)}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {loading || !rows
            ? Array.from({ length: 5 }, (_, i) => (
                <tr key={i} className="border-b border-ink/5 last:border-0">
                  {columns.map((c) => (
                    <td key={c.header} className={cn('px-4 py-3.5', c.hideOnMobile && 'hidden md:table-cell')}>
                      <Skeleton className="h-4 w-full max-w-[10rem]" />
                    </td>
                  ))}
                </tr>
              ))
            : rows.map((row) => (
                <tr
                  key={rowKey(row)}
                  className={cn('border-b border-ink/5 last:border-0', onRowClick && 'cursor-pointer hover:bg-ivory-200/50')}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                >
                  {columns.map((c) => (
                    <td key={c.header} className={cn('px-4 py-3.5 align-top', c.hideOnMobile && 'hidden md:table-cell', c.className)}>
                      {c.cell(row)}
                    </td>
                  ))}
                </tr>
              ))}
        </tbody>
      </table>
    </div>
  );
}

/** Row of search/filter controls above a table. */
export function Toolbar({ children }: { children: ReactNode }) {
  return <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">{children}</div>;
}
