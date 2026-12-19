import { useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AdminPageHeader, DataTable, Toolbar, type Column } from '@/components/admin/AdminKit';
import { Badge, Button, CheckboxField, ConfirmDialog, Dialog, FormMessage, SelectField, Seo, TextAreaField, TextField, useToast } from '@/components/ui';
import { Constants } from '@/integrations/supabase/types';
import { AUDIENCE_LABELS, FilterSelect, ListFooter, SearchBox, useListParams } from './components';
import { adminErrorMessage, MAX_RESOURCE_BYTES } from './lib';
import { resourceDownloadUrl, useDeleteResource, useResources, useSaveResource, type ResourceRow, type ResourceType } from './queries';

const FILTERS = ['all', 'published', 'draft'] as const;
const AUDIENCES = ['members', 'partners', 'public'] as const;
const TYPE_LABELS: Record<ResourceType, string> = { document: 'Document', video: 'Video', audio: 'Audio', link: 'Link' };

export default function ResourcesPage() {
  const list = useListParams<(typeof FILTERS)[number]>(FILTERS, 'all');
  const q = useResources(list.page, list.filter, list.q);
  const del = useDeleteResource();
  const toast = useToast();
  const [editing, setEditing] = useState<ResourceRow | 'new' | null>(null);
  const [deleting, setDeleting] = useState<ResourceRow | null>(null);

  const open = async (r: ResourceRow) => {
    if (!r.storage_path) {
      if (r.url) window.open(r.url, '_blank', 'noopener,noreferrer');
      return;
    }
    // Open the tab during the click (pop-up blockers), then point it at a short-lived signed link.
    const tab = window.open('about:blank', '_blank');
    if (tab) tab.opener = null;
    try {
      const href = await resourceDownloadUrl(r.storage_path);
      if (tab) tab.location.href = href;
      else window.location.href = href;
    } catch (err) {
      tab?.close();
      toast.error(adminErrorMessage(err, 'The file could not be opened.'));
    }
  };

  const columns: Column<ResourceRow>[] = [
    {
      header: 'Resource',
      cell: (r) => (
        <div>
          <button type="button" onClick={() => setEditing(r)} className="text-left font-semibold underline-offset-2 hover:underline">
            {r.title}
          </button>
          <p className="text-xs text-mist-600">
            {TYPE_LABELS[r.resource_type]} · {r.storage_path ? 'Uploaded file' : 'Link'}
          </p>
        </div>
      ),
    },
    { header: 'Audience', cell: (r) => AUDIENCE_LABELS[r.audience], hideOnMobile: true },
    { header: 'Order', cell: (r) => r.sort_order, hideOnMobile: true, className: 'w-20' },
    { header: 'Status', cell: (r) => (r.is_published ? <Badge tone="success">Published</Badge> : <Badge>Draft</Badge>) },
    {
      header: 'Actions',
      className: 'text-right',
      cell: (r) => (
        <div className="flex flex-wrap justify-end gap-1">
          <Button size="sm" variant="ghost" onClick={() => void open(r)} aria-label={`Open ${r.title}`}>
            Open
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setEditing(r)} aria-label={`Edit ${r.title}`}>
            Edit
          </Button>
          <Button size="sm" variant="ghost" className="text-danger" onClick={() => setDeleting(r)} aria-label={`Delete ${r.title}`}>
            Delete
          </Button>
        </div>
      ),
    },
  ];

  return (
    <>
      <Seo title="Member resources" noindex />
      <AdminPageHeader
        title="Member resources"
        description="Documents, recordings and links offered on the member dashboard. Uploaded files are private: only the audience you choose can download them."
        actions={<Button onClick={() => setEditing('new')}>Add resource</Button>}
      />
      <Toolbar>
        <SearchBox label="Search resources" placeholder="Title or description" value={list.q} onChange={list.setQ} />
        <FilterSelect
          label="Show"
          value={list.filter}
          onChange={list.setFilter}
          options={[
            { value: 'all', label: 'All resources' },
            { value: 'published', label: 'Published' },
            { value: 'draft', label: 'Drafts' },
          ]}
        />
      </Toolbar>
      <DataTable
        caption="Member resources"
        columns={columns}
        rows={q.data?.rows}
        rowKey={(r) => r.id}
        loading={q.isLoading}
        error={q.error}
        onRetry={() => void q.refetch()}
        empty={
          list.q || list.filter !== 'all'
            ? { title: 'No resources match', body: 'Try another search or show all resources.' }
            : {
                title: 'No resources yet',
                body: 'Add a document, recording or link and publish it to make it available on the member dashboard.',
                action: <Button onClick={() => setEditing('new')}>Add the first resource</Button>,
              }
        }
      />
      <ListFooter page={list.page} total={q.data?.total ?? 0} onPageChange={list.setPage} fetching={q.isFetching && !q.isLoading} />

      {editing && <ResourceForm row={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}

      <ConfirmDialog
        open={!!deleting}
        title="Delete this resource?"
        confirmLabel="Delete resource"
        destructive
        loading={del.isPending}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await del.mutateAsync(deleting);
            toast.success('Resource deleted.');
            setDeleting(null);
          } catch (err) {
            toast.error(adminErrorMessage(err, 'The resource was not deleted.'));
          }
        }}
      >
        “{deleting?.title}” will be removed from the member dashboard{deleting?.storage_path ? ' and its uploaded file deleted' : ''}. To hide it for now
        instead, edit it and unpublish it.
      </ConfirmDialog>
    </>
  );
}

const schema = z
  .object({
    title: z.string().trim().min(1, 'Give the resource a title.').max(200, 'Keep the title under 200 characters.'),
    description: z.string().trim().max(5000, 'Keep the description under 5,000 characters.'),
    resource_type: z.enum(Constants.public.Enums.resource_type),
    source: z.enum(['link', 'file']),
    url: z.string().trim(),
    audience: z.enum(AUDIENCES),
    is_published: z.boolean(),
    sort_order: z.string().trim().regex(/^-?\d{1,6}$/, 'Use a whole number, e.g. 0, 10 or 20.'),
  })
  .superRefine((v, ctx) => {
    if (v.source === 'link') {
      if (!isHttpsUrl(v.url)) ctx.addIssue({ code: 'custom', path: ['url'], message: 'Enter a full https:// address.' });
    }
  });
type FormValues = z.infer<typeof schema>;

function isHttpsUrl(v: string) {
  try {
    const u = new URL(v);
    return u.protocol === 'https:' && !!u.hostname;
  } catch {
    return false;
  }
}

function ResourceForm({ row, onClose }: { row: ResourceRow | null; onClose: () => void }) {
  const save = useSaveResource();
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      title: row?.title ?? '',
      description: row?.description ?? '',
      resource_type: row?.resource_type ?? 'document',
      source: row ? (row.storage_path ? 'file' : 'link') : 'file',
      url: row?.url ?? '',
      audience: row?.audience ?? 'members',
      is_published: row?.is_published ?? false,
      sort_order: String(row?.sort_order ?? 0),
    },
  });
  const { errors, isSubmitting } = form.formState;
  const source = useWatch({ control: form.control, name: 'source' });
  const hasStoredFile = !!row?.storage_path;

  const onSubmit = form.handleSubmit(async (v) => {
    setFormError(null);
    setFileError(null);
    if (v.source === 'file' && !file && !hasStoredFile) {
      setFileError('Choose a file to upload.');
      return;
    }
    try {
      await save.mutateAsync({
        id: row?.id ?? null,
        file: v.source === 'file' ? file : null,
        previousPath: row?.storage_path ?? null,
        values: {
          title: v.title.trim(),
          description: v.description.trim() || null,
          resource_type: v.resource_type,
          audience: v.audience,
          is_published: v.is_published,
          sort_order: Number(v.sort_order),
          url: v.source === 'link' ? v.url.trim() : null,
          storage_path: v.source === 'file' ? (row?.storage_path ?? null) : null,
        },
      });
      toast.success(v.is_published ? 'Resource saved and published.' : 'Resource saved as a draft.');
      onClose();
    } catch (err) {
      setFormError(adminErrorMessage(err, 'The resource was not saved. Please try again.'));
    }
  });

  return (
    <Dialog
      open
      onClose={onClose}
      title={row ? 'Edit resource' : 'Add resource'}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" form="resource-form" loading={isSubmitting}>
            Save resource
          </Button>
        </>
      }
    >
      <form id="resource-form" onSubmit={onSubmit} noValidate className="space-y-5">
        <TextField label="Title" error={errors.title?.message} {...form.register('title')} />
        <TextAreaField label="Description" optional rows={4} error={errors.description?.message} {...form.register('description')} />
        <div className="grid gap-5 sm:grid-cols-2">
          <SelectField label="Type" {...form.register('resource_type')}>
            {Constants.public.Enums.resource_type.map((t) => (
              <option key={t} value={t}>
                {TYPE_LABELS[t]}
              </option>
            ))}
          </SelectField>
          <SelectField label="Who can access it" {...form.register('audience')}>
            {AUDIENCES.map((a) => (
              <option key={a} value={a}>
                {AUDIENCE_LABELS[a]}
              </option>
            ))}
          </SelectField>
        </div>

        <fieldset>
          <legend className="text-sm font-semibold">Where it lives</legend>
          <div className="mt-2 flex flex-wrap gap-5">
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="radio" value="file" className="h-5 w-5 accent-ink" {...form.register('source')} />
              Upload a file
            </label>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="radio" value="link" className="h-5 w-5 accent-ink" {...form.register('source')} />
              Link to it
            </label>
          </div>
        </fieldset>

        {source === 'link' ? (
          <TextField label="Address" type="url" placeholder="https://…" error={errors.url?.message} {...form.register('url')} />
        ) : (
          <div className="space-y-2">
            <p className="text-sm font-semibold" id="resource-file-label">
              File
            </p>
            <p className="text-xs text-mist-600">
              {hasStoredFile && !file ? 'A file is already uploaded. Choose another to replace it.' : 'Up to 50 MB.'}
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()} aria-describedby="resource-file-label">
                {file || hasStoredFile ? 'Choose a different file' : 'Choose file'}
              </Button>
              {file && <span className="text-sm">{file.name}</span>}
              <input
                ref={fileRef}
                type="file"
                className="sr-only"
                tabIndex={-1}
                aria-label="Resource file"
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  setFileError(null);
                  if (f && f.size > MAX_RESOURCE_BYTES) {
                    setFileError('This file is larger than 50 MB.');
                    setFile(null);
                  } else setFile(f);
                }}
              />
            </div>
            {fileError && (
              <p role="alert" className="text-sm font-medium text-danger">
                {fileError}
              </p>
            )}
          </div>
        )}

        <TextField
          label="Order"
          inputMode="numeric"
          hint="Lower numbers are listed first."
          error={errors.sort_order?.message}
          className="sm:w-40"
          {...form.register('sort_order')}
        />
        <CheckboxField label="Published: show it to the chosen audience" {...form.register('is_published')} />
        <div aria-live="polite">{formError && <FormMessage tone="error">{formError}</FormMessage>}</div>
      </form>
    </Dialog>
  );
}
