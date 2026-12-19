import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useBlocker, useSearchParams } from 'react-router-dom';
import { useForm, useWatch, type UseFormReturn } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AdminPageHeader } from '@/components/admin/AdminKit';
import {
  Badge,
  Button,
  ConfirmDialog,
  ErrorState,
  FormMessage,
  SelectField,
  Seo,
  Skeleton,
  TextAreaField,
  TextField,
  useToast,
} from '@/components/ui';
import { CONTENT, type ContentBlock, type ContentField } from '@/lib/content/registry';
import { cn, formatDate, formatTime } from '@/lib/utils';
import { useBeforeUnload } from './components';
import {
  adminErrorMessage,
  blockFields,
  blockIsPlaceholder,
  canStartFromDefault,
  fieldPlaceholder,
  IMAGE_TYPES,
  MAX_IMAGE_BYTES,
  mergeForSave,
  safeFileName,
  textareaRows,
  toFormValues,
  validateContentField,
  type ContentFormValues,
} from './lib';
import {
  ContentConflictError,
  storagePublicBase,
  uploadPublicImage,
  useSaveContentBlock,
  useSiteContentRows,
  type SiteContentRow,
} from './queries';

/**
 * Website content editor. Entirely driven by the CONTENT registry in @/lib/content/registry:
 * every block added there appears here automatically, grouped by its `group`.
 */
const BLOCKS = CONTENT as Record<string, ContentBlock>;

function groupedBlocks() {
  const groups = new Map<string, { key: string; block: ContentBlock }[]>();
  for (const [key, block] of Object.entries(BLOCKS)) {
    groups.set(block.group, [...(groups.get(block.group) ?? []), { key, block }]);
  }
  return [...groups.entries()];
}

const GROUPS = groupedBlocks();
const STORAGE_BASE = storagePublicBase();

export default function ContentPage() {
  const groups = GROUPS;
  const firstKey = groups[0]?.[1][0]?.key ?? null;
  const [params, setParams] = useSearchParams();
  const requested = params.get('block');
  const activeKey = requested && requested in BLOCKS ? requested : firstKey;
  const rows = useSiteContentRows();

  const select = (key: string) => setParams(key === firstKey ? {} : { block: key });

  return (
    <>
      <Seo title="Website content" noindex />
      <AdminPageHeader
        title="Website content"
        description="Edit the words, links and images on the public website. Leave a field empty to keep the default text shown in grey, or choose “Start from the current website text” to copy it in and change it. Each section is saved on its own."
      />

      {groups.length === 0 ? (
        <p className="text-sm text-mist-600">No editable sections are registered yet.</p>
      ) : (
        <div className="grid gap-8 lg:grid-cols-[15rem_minmax(0,1fr)]">
          {/* Section picker: a list on large screens, a select on small ones */}
          <div className="lg:hidden">
            <SelectField label="Section" value={activeKey ?? ''} onChange={(e) => select(e.target.value)}>
              {groups.map(([group, items]) => (
                <optgroup key={group} label={group}>
                  {items.map(({ key, block }) => (
                    <option key={key} value={key}>
                      {block.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </SelectField>
          </div>
          <nav aria-label="Content sections" className="hidden lg:block">
            <div className="sticky top-8 space-y-5">
              {groups.map(([group, items]) => (
                <div key={group}>
                  <p className="pb-1.5 text-xs font-semibold text-mist-600">{group}</p>
                  <ul>
                    {items.map(({ key, block }) => {
                      const placeholder = rows.data ? isPlaceholderNow(block, rows.data.get(key)) : false;
                      return (
                        <li key={key}>
                          <button
                            type="button"
                            onClick={() => select(key)}
                            aria-current={key === activeKey ? 'true' : undefined}
                            className={cn(
                              'flex min-h-10 w-full items-center justify-between gap-2 rounded-control border-l-2 px-3 text-left text-sm',
                              key === activeKey ? 'border-ink bg-white font-semibold' : 'border-transparent hover:bg-white/70',
                            )}
                          >
                            <span>{block.label}</span>
                            {placeholder && (
                              <span className="h-2 w-2 shrink-0 rounded-full bg-gold" title="Still has placeholder text">
                                <span className="sr-only">(still has placeholder text)</span>
                              </span>
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          </nav>

          <div className="min-w-0">
            {rows.error ? (
              <ErrorState title="The saved content did not load" onRetry={() => void rows.refetch()} />
            ) : rows.isLoading || !rows.data ? (
              <div className="space-y-4 rounded-control border border-ink/10 bg-white p-6">
                <Skeleton className="h-8 w-48" />
                <Skeleton className="h-11 w-full" />
                <Skeleton className="h-11 w-full" />
                <Skeleton className="h-28 w-full" />
              </div>
            ) : activeKey ? (
              <BlockEditor key={activeKey} blockKey={activeKey} block={BLOCKS[activeKey]!} row={rows.data.get(activeKey)} onReload={() => rows.refetch()} />
            ) : null}
          </div>
        </div>
      )}
    </>
  );
}

function isPlaceholderNow(block: ContentBlock, row: SiteContentRow | undefined) {
  return blockIsPlaceholder(block, toFormValues(block, row?.value));
}

function schemaFor(block: ContentBlock, storageBase: string) {
  return z.record(z.string(), z.string()).superRefine((values, ctx) => {
    for (const [name, field] of blockFields(block)) {
      const msg = validateContentField(field, values[name] ?? '', storageBase);
      if (msg) ctx.addIssue({ code: 'custom', message: msg, path: [name] });
    }
  });
}

function BlockEditor({ blockKey, block, row, onReload }: { blockKey: string; block: ContentBlock; row: SiteContentRow | undefined; onReload: () => Promise<unknown> }) {
  const toast = useToast();
  const save = useSaveContentBlock();
  const schema = useMemo(() => schemaFor(block, STORAGE_BASE), [block]);
  const [formError, setFormError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const loadedRef = useRef<string | null>(row?.updated_at ?? null);

  const form = useForm<ContentFormValues>({
    resolver: zodResolver(schema),
    defaultValues: toFormValues(block, row?.value),
    mode: 'onBlur',
  });
  const { isDirty, isSubmitting } = form.formState;

  // When fresh data arrives and nothing is being edited, show it.
  useEffect(() => {
    if (!form.formState.isDirty && row?.updated_at !== loadedRef.current) {
      loadedRef.current = row?.updated_at ?? null;
      form.reset(toFormValues(block, row?.value));
    }
  }, [row, block, form]);

  // Unsaved-changes guard: in-app navigation (including switching section) and closing the tab.
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      isDirty && (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search),
  );
  useBeforeUnload(isDirty);

  const submit = async (values: ContentFormValues) => {
    setFormError(null);
    setConflict(false);
    try {
      const savedAt = await save.mutateAsync({
        key: blockKey,
        value: mergeForSave(row?.value, values),
        isPlaceholder: blockIsPlaceholder(block, values),
        description: `${block.group}: ${block.label}`,
        loadedUpdatedAt: loadedRef.current,
      });
      // The saved values are the new baseline for the next save's conflict check.
      loadedRef.current = savedAt;
      form.reset(values);
      toast.success(`${block.label} saved. The website shows the new content now.`);
    } catch (err) {
      if (err instanceof ContentConflictError) {
        setConflict(true);
        setFormError(err.message);
      } else {
        setFormError(adminErrorMessage(err, 'The section was not saved. Please try again.'));
      }
    }
  };
  // Built at submit time so the handler reads the latest loaded version.
  const onSubmit = (e: FormEvent<HTMLFormElement>) => void form.handleSubmit(submit)(e);

  const watched = useWatch({ control: form.control }) as ContentFormValues;
  const placeholder = blockIsPlaceholder(block, watched);

  return (
    <form onSubmit={onSubmit} noValidate className="rounded-control border border-ink/10 bg-white" aria-labelledby={`block-${blockKey}`}>
      <div className="flex flex-col gap-2 border-b border-ink/10 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div>
          <p className="text-xs text-mist-600">{block.group}</p>
          <h2 id={`block-${blockKey}`} className="text-2xl">
            {block.label}
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-mist-600">
          {placeholder && <Badge tone="gold">Has placeholder text</Badge>}
          {isDirty ? (
            <Badge tone="warning">Unsaved changes</Badge>
          ) : row ? (
            <span>
              Last saved {formatDate(row.updated_at, { day: 'numeric', month: 'short', year: 'numeric' })}, {formatTime(row.updated_at)}
            </span>
          ) : (
            <span>Not edited yet: the website shows the defaults</span>
          )}
        </div>
      </div>

      <div className="space-y-6 px-5 py-6 sm:px-6">
        {blockFields(block).map(([name, field]) => (
          <FieldInput key={name} blockKey={blockKey} name={name} field={field} form={form} />
        ))}
      </div>

      <div className="flex flex-col gap-3 border-t border-ink/10 px-5 py-4 sm:px-6">
        <div aria-live="polite">
          {formError && (
            <FormMessage tone="error">
              {formError}
              {conflict && (
                <span className="mt-2 block">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      // Drop local edits; the refetched row then replaces the form (see the effect above).
                      loadedRef.current = null;
                      form.reset();
                      await onReload();
                      setFormError(null);
                      setConflict(false);
                    }}
                  >
                    Load the latest version
                  </Button>
                </span>
              )}
            </FormMessage>
          )}
        </div>
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="ghost" disabled={!isDirty || isSubmitting} onClick={() => form.reset()}>
            Discard changes
          </Button>
          <Button type="submit" loading={isSubmitting} disabled={!isDirty}>
            Save {block.label.toLowerCase()}
          </Button>
        </div>
      </div>

      <ConfirmDialog
        open={blocker.state === 'blocked'}
        title="Leave without saving?"
        confirmLabel="Leave and discard changes"
        cancelLabel="Stay and keep editing"
        destructive
        onConfirm={() => blocker.proceed?.()}
        onClose={() => blocker.reset?.()}
      >
        You have unsaved changes in “{block.label}”. If you leave now they will be lost.
      </ConfirmDialog>
    </form>
  );
}

function FieldInput({ blockKey, name, field, form }: { blockKey: string; name: string; field: ContentField; form: UseFormReturn<ContentFormValues> }) {
  const value = useWatch({ control: form.control, name });
  if (field.type === 'image') return <ImageInput blockKey={blockKey} name={name} field={field} form={form} />;

  const error = form.formState.errors[name]?.message;
  const common = { label: field.label, hint: field.help, error, placeholder: fieldPlaceholder(field), ...form.register(name) };
  let input;
  switch (field.type) {
    case 'longtext':
      input = <TextAreaField {...common} rows={textareaRows(value)} />;
      break;
    case 'email':
      input = <TextField {...common} type="email" autoComplete="off" />;
      break;
    case 'tel':
      input = <TextField {...common} type="tel" autoComplete="off" />;
      break;
    case 'url':
      input = <TextField {...common} type="url" inputMode="url" autoComplete="off" />;
      break;
    default:
      input = <TextField {...common} type="text" />;
  }
  if (!canStartFromDefault(field, value)) return input;
  return (
    <div className="space-y-2">
      {input}
      <Button
        variant="outline"
        size="sm"
        aria-label={`Start from the current website text for ${field.label.toLowerCase()}`}
        onClick={() => form.setValue(name, field.default, { shouldDirty: true, shouldValidate: true })}
      >
        Start from the current website text
      </Button>
    </div>
  );
}

function ImageInput({ blockKey, name, field, form }: { blockKey: string; name: string; field: ContentField; form: UseFormReturn<ContentFormValues> }) {
  const toast = useToast();
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const value = useWatch({ control: form.control, name });
  const preview = value?.trim() || field.default;
  const error = form.formState.errors[name]?.message;

  async function onFile(file: File) {
    setUploadError(null);
    if (!IMAGE_TYPES.includes(file.type)) {
      setUploadError('Choose a JPEG, PNG, WebP, AVIF, GIF or SVG image.');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setUploadError('This image is larger than 10 MB. Export a smaller version and try again.');
      return;
    }
    setUploading(true);
    try {
      const path = `site-content/${blockKey}/${name}-${Date.now()}-${safeFileName(file.name)}`;
      const url = await uploadPublicImage(path, file);
      form.setValue(name, url, { shouldDirty: true, shouldValidate: true });
      toast.info('Image uploaded. Save the section to put it on the website.');
    } catch (err) {
      setUploadError(adminErrorMessage(err, 'The image did not upload. Please try again.'));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-semibold">{field.label}</legend>
      {field.help && <p className="text-xs text-mist-600">{field.help}</p>}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
        <div className="flex aspect-frame w-full max-w-[14rem] shrink-0 items-center justify-center overflow-hidden rounded-frame border border-ink/10 bg-ivory-200">
          {preview ? (
            <img src={preview} alt={`Current ${field.label.toLowerCase()}`} className="h-full w-full object-contain" />
          ) : (
            <span className="px-3 text-center text-xs text-mist-600">No image yet</span>
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" loading={uploading} onClick={() => fileRef.current?.click()}>
              {value ? 'Replace image' : 'Upload image'}
            </Button>
            {value && (
              <Button variant="ghost" size="sm" disabled={uploading} onClick={() => form.setValue(name, '', { shouldDirty: true, shouldValidate: true })}>
                Remove image
              </Button>
            )}
            <input
              ref={fileRef}
              type="file"
              accept={IMAGE_TYPES.join(',')}
              className="sr-only"
              tabIndex={-1}
              aria-label={`Upload ${field.label.toLowerCase()}`}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void onFile(f);
              }}
            />
          </div>
          <TextField
            label="Or image address"
            hint="A full https:// link. Uploading fills this in for you."
            placeholder={field.default || 'https://…'}
            error={error}
            type="url"
            autoComplete="off"
            {...form.register(name)}
          />
          <div aria-live="polite">{uploadError && <FormMessage tone="error">{uploadError}</FormMessage>}</div>
        </div>
      </div>
    </fieldset>
  );
}
