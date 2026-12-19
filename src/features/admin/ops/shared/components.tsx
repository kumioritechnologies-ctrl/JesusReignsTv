import { useEffect, useId, useRef, useState, type HTMLAttributes, type ReactNode, type SyntheticEvent } from 'react';
import { Download, ImagePlus, Trash2 } from 'lucide-react';
import { Badge, Button, FormMessage, TextField, useToast } from '@/components/ui';
import { downloadCsv } from '@/lib/csv';
import { cn, errorMessage } from '@/lib/utils';
import { humanize } from './logic';
import { imageFileProblem, uploadPublicImage } from './data';

/** The value, `delay` ms after it stopped changing (search boxes). */
export function useDebouncedValue<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(id);
  }, [value, delay]);
  return debounced;
}

export function SearchField({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <TextField
      label={label}
      type="search"
      value={value}
      placeholder={placeholder}
      maxLength={100}
      onChange={(e) => onChange(e.target.value)}
      className="sm:w-72"
    />
  );
}

type Tone = 'neutral' | 'gold' | 'success' | 'warning' | 'danger';

/** Enum value as a badge, with a tone per value. */
export function StatusBadge({ value, tones, label }: { value: string; tones?: Partial<Record<string, Tone>>; label?: string }) {
  return <Badge tone={tones?.[value] ?? 'neutral'}>{label ?? humanize(value)}</Badge>;
}

/** "Showing 21–40 of 132" under a table, announced politely. */
export function ResultSummary({ page, pageSize, total, noun }: { page: number; pageSize: number; total: number | undefined; noun: string }) {
  if (total === undefined || total === 0) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <p className="mt-3 text-xs text-mist-600" aria-live="polite">
      Showing {from}–{to} of {total} {noun}
    </p>
  );
}

/** Export button: builds the CSV on click (may read many pages), with busy and error states. */
export function ExportButton({
  filename,
  build,
  label = 'Export CSV',
  disabled,
}: {
  filename: string;
  build: () => Promise<{ csv: string; count: number }>;
  label?: string;
  disabled?: boolean;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="outline"
      loading={busy}
      disabled={disabled}
      onClick={async () => {
        setBusy(true);
        try {
          const { csv, count } = await build();
          if (count === 0) {
            toast.info('There is nothing to export with the current filters.');
            return;
          }
          downloadCsv(filename, csv);
          toast.success(`Exported ${count} ${count === 1 ? 'row' : 'rows'}.`);
        } catch (err) {
          toast.error(`The export did not finish: ${errorMessage(err)}`);
        } finally {
          setBusy(false);
        }
      }}
    >
      {!busy && <Download className="h-4 w-4" aria-hidden="true" />}
      {label}
    </Button>
  );
}

/** Two-column definition list for detail panels. */
export function DetailList({ items, className }: { items: { label: string; value: ReactNode; hidden?: boolean }[]; className?: string }) {
  return (
    <dl className={cn('grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-[11rem_1fr]', className)}>
      {items
        .filter((i) => !i.hidden)
        .map((i) => (
          <div key={i.label} className="contents">
            <dt className="font-semibold text-ink">{i.label}</dt>
            <dd className="break-words text-mist-600 sm:text-ink">{i.value === null || i.value === undefined || i.value === '' ? '—' : i.value}</dd>
          </div>
        ))}
    </dl>
  );
}

/** A quiet panel heading inside dialogs and detail views. */
export function PanelHeading({ children }: { children: ReactNode }) {
  return <h3 className="mb-3 mt-6 text-lg first:mt-0">{children}</h3>;
}

/**
 * Image field for public imagery (thumbnails, posters): upload to public storage,
 * or paste an https:// address. Shows a preview of what will be saved.
 */
export function ImageField({
  label,
  hint,
  value,
  onChange,
  folder,
  fallbackPreview,
  previewRatio = 'frame',
  error,
  disabled,
}: {
  label: string;
  hint?: ReactNode;
  value: string;
  onChange: (url: string) => void;
  folder: 'video-thumbnails' | 'event-posters';
  /** Shown when no custom image is set (e.g. the YouTube thumbnail). */
  fallbackPreview?: string | null;
  previewRatio?: 'frame' | 'poster';
  error?: string;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const statusId = useId();
  const preview = value || fallbackPreview || null;

  async function onFile(file: File | undefined) {
    if (!file) return;
    setUploadError(null);
    const problem = imageFileProblem(file);
    if (problem) {
      setUploadError(problem);
      return;
    }
    setUploading(true);
    try {
      const url = await uploadPublicImage(file, folder);
      if (!/^https:\/\//i.test(url)) {
        // The database only accepts https:// image addresses. Hosted storage is always https;
        // a local development stack serves http, so say so plainly instead of failing on save.
        setUploadError('The image uploaded, but this server gives it an http:// address, which the website does not accept. This works on the live (https) site.');
        return;
      }
      onChange(url);
    } catch (err) {
      setUploadError(errorMessage(err));
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className={cn('flex flex-col gap-4', previewRatio === 'poster' ? 'sm:flex-row sm:items-start' : '')}>
        <div className={cn('overflow-hidden rounded-frame border border-ink/10 bg-ivory-200', previewRatio === 'poster' ? 'aspect-poster w-40 shrink-0' : 'aspect-frame w-full max-w-[18rem]')}>
          {preview ? (
            <img src={preview} alt={`${label} preview`} className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full items-center justify-center p-4 text-center text-xs text-mist-600">No image yet</div>
          )}
        </div>
        <div className="flex flex-1 flex-col gap-3">
          <TextField
            label={label}
            hint={hint}
            type="url"
            inputMode="url"
            placeholder="https://"
            value={value}
            disabled={disabled || uploading}
            error={error}
            onChange={(e) => onChange(e.target.value.trim())}
          />
          <div className="flex flex-wrap gap-2">
            <input
              ref={inputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/avif"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => onFile(e.target.files?.[0])}
            />
            <Button variant="outline" size="sm" loading={uploading} disabled={disabled} onClick={() => inputRef.current?.click()} aria-describedby={statusId}>
              {!uploading && <ImagePlus className="h-4 w-4" aria-hidden="true" />}
              {uploading ? 'Uploading…' : 'Upload an image'}
            </Button>
            {value && (
              <Button variant="ghost" size="sm" disabled={disabled || uploading} onClick={() => onChange('')}>
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                Remove image
              </Button>
            )}
          </div>
          <p id={statusId} aria-live="polite" className={cn('text-sm', uploadError ? 'font-medium text-danger' : 'sr-only')}>
            {uploadError ?? (uploading ? 'Uploading image' : '')}
          </p>
        </div>
      </div>
    </div>
  );
}

/** Small segmented filter for a handful of values (tabs-like, but plain buttons with aria-pressed). */
export function FilterChips<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'min-h-11 rounded-control border px-3.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-700',
            value === o.value ? 'border-ink bg-ink text-ivory' : 'border-ink/20 bg-white text-ink hover:border-ink/45',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const stopDialogEvent = (e: SyntheticEvent) => e.stopPropagation();
const isolateProps = { onClose: stopDialogEvent, onCancel: stopDialogEvent } as HTMLAttributes<HTMLDivElement>;

/**
 * Wrap a dialog that is rendered inside another dialog. React propagates a child
 * <dialog>'s `close`/`cancel` events up the component tree, so without this,
 * closing a confirmation would also close the dialog it was opened from.
 */
export function NestedDialog({ children }: { children: ReactNode }) {
  return <div {...isolateProps}>{children}</div>;
}

/**
 * The error banner at the top of a form. Forms in dialogs are often scrolled to
 * the bottom when the server rejects a save, so when a new message appears it is
 * scrolled into view and focused (screen readers also hear it via role="alert").
 * Focus is moved after the current frame so that a confirm dialog closing in the
 * same update, which hands focus back to its opener, does not take it away again.
 */
export function FormErrorMessage({ message }: { message: string | null | undefined }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!message) return;
    const id = window.setTimeout(() => {
      const el = ref.current;
      if (!el) return;
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      el.focus({ preventScroll: true });
    }, 0);
    return () => window.clearTimeout(id);
  }, [message]);
  if (!message) return null;
  return (
    <div ref={ref} tabIndex={-1} className="scroll-mt-4 rounded-control">
      <FormMessage tone="error">{message}</FormMessage>
    </div>
  );
}
