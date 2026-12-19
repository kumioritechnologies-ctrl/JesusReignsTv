import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import { Badge, Button, SelectField } from '@/components/ui';
import { cn } from '@/lib/utils';
import { PAGE_SIZE, publishState, type PublishState } from './lib';

/** Debounce a fast-changing value (search boxes). */
export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = window.setTimeout(() => setV(value), ms);
    return () => window.clearTimeout(t);
  }, [value, ms]);
  return v;
}

/**
 * List state kept in the address bar (page, search, filter), so reloading, sharing a link or
 * going back keeps the staff member where they were.
 */
export function useListParams<F extends string>(filters: readonly F[], defaultFilter: F) {
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page')) || 1);
  const rawFilter = params.get('filter');
  const filter = (filters as readonly string[]).includes(rawFilter ?? '') ? (rawFilter as F) : defaultFilter;
  const q = params.get('q') ?? '';

  const update = useCallback(
    (patch: Record<string, string | null>) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(patch)) {
            if (v === null || v === '') next.delete(k);
            else next.set(k, v);
          }
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  return useMemo(
    () => ({
      page,
      filter,
      q,
      setPage: (p: number) => update({ page: p > 1 ? String(p) : null }),
      setFilter: (f: F) => update({ filter: f === defaultFilter ? null : f, page: null }),
      setQ: (v: string) => update({ q: v || null, page: null }),
      setParam: (k: string, v: string | null) => update({ [k]: v }),
      params,
    }),
    [page, filter, q, update, defaultFilter, params],
  );
}

/** Search box that writes to the URL after the person pauses typing. */
export function SearchBox({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  const [text, setText] = useState(value);
  // When the URL value changes from outside (back button, a link), show it in the box.
  const [prevValue, setPrevValue] = useState(value);
  if (prevValue !== value) {
    setPrevValue(value);
    setText(value);
  }
  const debounced = useDebounced(text, 350);
  useEffect(() => {
    if (debounced !== value) onChange(debounced);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only react to typing
  }, [debounced]);
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:max-w-sm">
      <label htmlFor="admin-search" className="text-sm font-semibold">
        {label}
      </label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-mist-600" aria-hidden="true" />
        <input
          id="admin-search"
          type="search"
          value={text}
          placeholder={placeholder}
          onChange={(e) => setText(e.target.value)}
          className="block min-h-11 w-full rounded-control border border-ink/25 bg-white pl-9 pr-3 text-base placeholder:text-mist hover:border-ink/45 focus:border-ink focus:outline-none focus:ring-2 focus:ring-gold-700"
        />
      </div>
    </div>
  );
}

export function FilterSelect<F extends string>({ label, value, options, onChange }: { label: string; value: F; options: { value: F; label: string }[]; onChange: (v: F) => void }) {
  return (
    <SelectField label={label} value={value} onChange={(e) => onChange(e.target.value as F)} className="sm:w-52">
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </SelectField>
  );
}

/** "Showing 26–50 of 312" plus previous/next. Server-side pagination: only one page is ever fetched. */
export function ListFooter({ page, total, onPageChange, fetching }: { page: number; total: number; onPageChange: (p: number) => void; fetching?: boolean }) {
  if (total === 0) return null;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const from = (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(total, page * PAGE_SIZE);
  return (
    <nav aria-label="Pagination" className="mt-4 flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-mist-600" aria-live="polite">
        {from > total
          ? 'No results on this page.'
          : `Showing ${from.toLocaleString('en-GB')}–${to.toLocaleString('en-GB')} of ${total.toLocaleString('en-GB')}`}
        {fetching && <span> · updating…</span>}
      </p>
      {pages > 1 && (
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPageChange(Math.min(page - 1, pages))}>
            Previous page
          </Button>
          <span className="text-sm text-mist-600">
            {Math.min(page, pages)} / {pages}
          </span>
          <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => onPageChange(page + 1)}>
            Next page
          </Button>
        </div>
      )}
    </nav>
  );
}

const PUBLISH_TONES: Record<PublishState, { tone: 'neutral' | 'gold' | 'success' | 'warning'; label: string }> = {
  draft: { tone: 'neutral', label: 'Draft' },
  scheduled: { tone: 'gold', label: 'Scheduled' },
  live: { tone: 'success', label: 'Live' },
  expired: { tone: 'warning', label: 'Expired' },
};

export function PublishBadge({ row }: { row: { is_published: boolean; published_at: string | null; expires_at?: string | null } }) {
  const s = PUBLISH_TONES[publishState(row)];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export const AUDIENCE_LABELS = { public: 'Everyone', members: 'Signed-in members', partners: 'Active partners' } as const;

/** A small labelled value in a detail view. */
export function Detail({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn('min-w-0', className)}>
      <dt className="text-xs font-semibold text-mist-600">{label}</dt>
      <dd className="mt-0.5 break-words text-sm">{children || <span className="text-mist-600">Not given</span>}</dd>
    </div>
  );
}

/** Button that runs an async export and shows progress. */
export function ExportButton({ onExport, label = 'Export CSV' }: { onExport: () => Promise<void>; label?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="outline"
      loading={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await onExport();
        } finally {
          setBusy(false);
        }
      }}
    >
      {label}
    </Button>
  );
}

/** Keep the browser from closing a tab with unsaved edits. */
export function useBeforeUnload(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [active]);
}

export function todayStamp() {
  return new Date().toISOString().slice(0, 10);
}
