import { useState } from 'react';
import { AdminPageHeader, DataTable, Toolbar } from '@/components/admin/AdminKit';
import { Badge, Button, CheckboxField, Dialog, FormMessage, Pagination, SelectField, Seo, TextAreaField, TextField, useToast } from '@/components/ui';
import { SafeConfirmDialog } from './shared/SafeConfirmDialog';
import { Constants } from '@/integrations/supabase/types';
import { parseYouTubeId, youTubeWatchUrl } from '@/lib/youtube';
import { formatDate } from '@/lib/utils';
import { dbErrorMessage } from './shared/data';
import { DetailList, NestedDialog, PanelHeading, ResultSummary, SearchField, StatusBadge, useDebouncedValue } from './shared/components';
import { humanize, PAGE_SIZE, publicDisplayName } from './shared/logic';
import {
  useDeleteTestimony,
  useModerateTestimony,
  useTestimonies,
  useTestimonyImage,
  type ModeratorPatch,
  type Testimony,
  type TestimonyFilters,
  type TestimonyStatus,
} from './testimonies/queries';

const TONES = { pending: 'warning', approved: 'success', rejected: 'danger', archived: 'neutral' } as const;
const NAME_PREF: Record<Testimony['name_display'], string> = {
  full_name: 'Show my full name',
  first_name_only: 'Show my first name only',
  anonymous: 'Do not show my name (anonymous)',
};

function TestimonyDetail({ testimony, onClose }: { testimony: Testimony; onClose: () => void }) {
  const toast = useToast();
  const moderate = useModerateTestimony();
  const del = useDeleteTestimony();
  const image = useTestimonyImage(testimony.image_path);
  const [t, setT] = useState(testimony);
  const [title, setTitle] = useState(testimony.title ?? '');
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [confirm, setConfirm] = useState<'approve' | 'archive' | 'delete' | null>(null);

  async function apply(patch: ModeratorPatch, message: string) {
    try {
      setT(await moderate.mutateAsync({ id: t.id, patch }));
      toast.success(message);
      return true;
    } catch (err) {
      toast.error(dbErrorMessage(err));
      return false;
    }
  }

  const youtubeId = parseYouTubeId(t.video_url);
  const publicName = publicDisplayName(t.submitter_name, t.name_display);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap gap-2">
        <StatusBadge value={t.status} tones={TONES} />
        {t.is_featured && <Badge tone="gold">Featured on homepage</Badge>}
      </div>

      {t.consent_to_publish ? (
        <FormMessage tone="success">
          <strong>Consent to publish: given.</strong> The author agreed that this testimony may be shown on the website.
        </FormMessage>
      ) : (
        <FormMessage tone="error">
          <strong>Consent to publish: not given.</strong> This testimony cannot be approved or shown publicly. The database refuses approval without
          the author’s consent. You can still read it, keep it, or archive it.
        </FormMessage>
      )}

      <DetailList
        items={[
          { label: 'Submitted by', value: t.submitter_name },
          { label: 'Name preference', value: NAME_PREF[t.name_display] },
          { label: 'Shown publicly as', value: <strong>{publicName}</strong> },
          { label: 'Email', value: t.email ?? 'Not given' },
          { label: 'Member account', value: t.user_id ? 'Submitted while signed in' : 'Submitted as a visitor' },
          { label: 'Received', value: formatDate(t.created_at) },
          { label: 'Published', value: t.published_at ? formatDate(t.published_at) : null, hidden: t.status !== 'approved' },
        ]}
      />
      <p className="-mt-3 text-xs text-mist-600">
        Only the author can change how their name appears. Moderators cannot edit the testimony text, the name or the consent.
      </p>

      <div>
        <PanelHeading>Testimony</PanelHeading>
        <div className="whitespace-pre-wrap rounded-control border border-ink/10 bg-ivory px-4 py-3 text-base leading-relaxed">{t.body}</div>
      </div>

      {(t.image_path || t.video_url) && (
        <div>
          <PanelHeading>Attachments</PanelHeading>
          {t.image_path && (
            <div className="mb-3 max-w-sm">
              {image.data ? (
                <img src={image.data} alt={`Photo attached by ${t.submitter_name}`} className="w-full rounded-frame border border-ink/10" />
              ) : image.error ? (
                <p className="text-sm text-danger">The photo could not be loaded.</p>
              ) : (
                <p className="text-sm text-mist-600">Loading photo…</p>
              )}
            </div>
          )}
          {t.video_url && (
            <p className="text-sm">
              Video:{' '}
              <a href={youtubeId ? youTubeWatchUrl(youtubeId) : t.video_url} target="_blank" rel="noopener noreferrer" className="break-all font-semibold text-gold-700 underline">
                {t.video_url}
              </a>
            </p>
          )}
        </div>
      )}

      <div>
        <PanelHeading>Public title</PanelHeading>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <TextField label="Title" optional maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} className="flex-1" />
          <Button variant="outline" disabled={moderate.isPending || title.trim() === (t.title ?? '')} onClick={() => apply({ title: title.trim() || null }, 'Title saved.')}>
            Save title
          </Button>
        </div>
      </div>

      {t.review_note && (
        <div>
          <PanelHeading>Note to the author</PanelHeading>
          <p className="text-sm">{t.review_note}</p>
        </div>
      )}

      <div className="border-t border-ink/10 pt-5">
        <PanelHeading>Decision</PanelHeading>
        {rejecting ? (
          <div className="flex flex-col gap-3">
            <TextAreaField
              label="Reason for not publishing"
              hint="The author can see this in their dashboard. Be kind and specific."
              rows={3}
              maxLength={2000}
              value={reason}
              error={reasonError ?? undefined}
              onChange={(e) => setReason(e.target.value)}
            />
            <div className="flex flex-wrap gap-2">
              <Button
                variant="danger"
                loading={moderate.isPending}
                onClick={async () => {
                  if (reason.trim().length < 5) {
                    setReasonError('Give a short reason (at least a few words).');
                    return;
                  }
                  if (await apply({ status: 'rejected', review_note: reason.trim(), is_featured: false }, 'Testimony not published. The author can see your reason.')) setRejecting(false);
                }}
              >
                Do not publish
              </Button>
              <Button variant="ghost" onClick={() => setRejecting(false)}>
                Back
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            {t.status !== 'approved' && (
              <Button
                disabled={!t.consent_to_publish || moderate.isPending}
                aria-describedby={!t.consent_to_publish ? 'no-consent-help' : undefined}
                onClick={() => setConfirm('approve')}
              >
                Approve and publish
              </Button>
            )}
            {t.status === 'approved' && (
              <>
                <CheckboxField
                  label="Feature on the homepage"
                  checked={t.is_featured}
                  disabled={moderate.isPending}
                  onChange={(e) => apply({ is_featured: e.target.checked }, e.target.checked ? 'Featured on the homepage.' : 'No longer featured.')}
                  className="w-full"
                />
                <Button variant="outline" onClick={() => setConfirm('archive')}>
                  Unpublish (archive)
                </Button>
              </>
            )}
            {t.status !== 'rejected' && t.status !== 'approved' && (
              <Button variant="outline" onClick={() => setRejecting(true)}>
                Reject with a reason
              </Button>
            )}
            {(t.status === 'rejected' || t.status === 'archived') && (
              <Button variant="ghost" onClick={() => apply({ status: 'pending' }, 'Moved back to the review queue.')}>
                Move back to review
              </Button>
            )}
            <Button variant="ghost" className="text-danger" onClick={() => setConfirm('delete')}>
              Delete
            </Button>
          </div>
        )}
        {!t.consent_to_publish && t.status !== 'approved' && (
          <p id="no-consent-help" className="mt-2 text-xs text-mist-600">
            Approval is unavailable because the author did not consent to publication.
          </p>
        )}
      </div>

      <NestedDialog>

      <SafeConfirmDialog
        open={confirm === 'approve'}
        title="Publish this testimony?"
        confirmLabel="Approve and publish"
        loading={moderate.isPending}
        onClose={() => setConfirm(null)}
        onConfirm={async () => {
          if (await apply({ status: 'approved', review_note: null }, 'Approved. It now appears on the Testimonies page.')) setConfirm(null);
        }}
      >
        It will appear on the website straight away as <strong>{publicName}</strong>, with the author’s words exactly as written.
      </SafeConfirmDialog>

      </NestedDialog>
      <NestedDialog>
      <SafeConfirmDialog
        open={confirm === 'archive'}
        title="Unpublish this testimony?"
        confirmLabel="Unpublish"
        loading={moderate.isPending}
        onClose={() => setConfirm(null)}
        onConfirm={async () => {
          if (await apply({ status: 'archived', is_featured: false }, 'Unpublished. It is no longer on the website.')) setConfirm(null);
        }}
      >
        The testimony will be removed from the website and homepage. You can move it back to review later.
      </SafeConfirmDialog>
      </NestedDialog>
      <NestedDialog>
      <SafeConfirmDialog
        open={confirm === 'delete'}
        title="Delete this testimony?"
        confirmLabel="Delete testimony"
        destructive
        loading={del.isPending}
        onClose={() => setConfirm(null)}
        onConfirm={async () => {
          try {
            await del.mutateAsync(t.id);
            toast.success('Testimony deleted.');
            setConfirm(null);
            onClose();
          } catch (err) {
            toast.error(dbErrorMessage(err));
          }
        }}
      >
        The testimony will be permanently removed, including from the author’s dashboard. This cannot be undone.
      </SafeConfirmDialog>
      </NestedDialog>
    </div>
  );
}

export default function TestimoniesPage() {
  const [filters, setFilters] = useState<Omit<TestimonyFilters, 'search'>>({ status: 'pending', consent: '', featured: false, page: 1 });
  const [search, setSearch] = useState('');
  const debounced = useDebouncedValue(search);
  const list = useTestimonies({ ...filters, search: debounced });
  const [open, setOpen] = useState<Testimony | null>(null);
  const set = (patch: Partial<typeof filters>) => setFilters((f) => ({ ...f, page: 1, ...patch }));

  return (
    <>
      <Seo title="Testimonies" noindex />
      <AdminPageHeader
        title="Testimonies"
        description="Review testimonies before they appear on the website. Only testimonies whose authors consented can be published."
      />
      <Toolbar>
        <SearchField
          label="Search testimonies"
          placeholder="Title, words or name"
          value={search}
          onChange={(v) => {
            setSearch(v);
            set({});
          }}
        />
        <SelectField label="Status" className="sm:w-44" value={filters.status} onChange={(e) => set({ status: e.target.value as TestimonyStatus | '' })}>
          <option value="">All</option>
          {Constants.public.Enums.testimony_status.map((s) => (
            <option key={s} value={s}>
              {s === 'pending' ? 'Awaiting review' : humanize(s)}
            </option>
          ))}
        </SelectField>
        <SelectField label="Consent to publish" className="sm:w-44" value={filters.consent} onChange={(e) => set({ consent: e.target.value as TestimonyFilters['consent'] })}>
          <option value="">Any</option>
          <option value="yes">Given</option>
          <option value="no">Not given</option>
        </SelectField>
        <CheckboxField label="Featured only" checked={filters.featured} onChange={(e) => set({ featured: e.target.checked })} className="sm:pb-2.5" />
      </Toolbar>
      <DataTable
        caption="Testimonies"
        rows={list.data?.rows}
        loading={list.isLoading}
        error={list.error}
        onRetry={() => list.refetch()}
        rowKey={(r) => r.id}
        empty={
          filters.status === 'pending' && !debounced && !filters.consent && !filters.featured
            ? { title: 'Nothing waiting for review', body: 'New testimonies shared on the website will appear here for approval.' }
            : { title: 'No testimonies match these filters', body: 'Clear the search or change the filters.' }
        }
        columns={[
          {
            header: 'Testimony',
            cell: (r) => (
              <div className="min-w-[14rem] max-w-xl">
                <button type="button" onClick={() => setOpen(r)} className="text-left font-semibold underline-offset-4 hover:underline focus-visible:underline">
                  {r.title || `${r.body.slice(0, 80).trimEnd()}${r.body.length > 80 ? '…' : ''}`}
                </button>
                <p className="mt-1 text-xs text-mist-600">
                  {r.submitter_name} · shown as {publicDisplayName(r.submitter_name, r.name_display)}
                </p>
              </div>
            ),
          },
          {
            header: 'Consent',
            cell: (r) => (r.consent_to_publish ? <Badge tone="success">Given</Badge> : <Badge tone="danger">Not given</Badge>),
          },
          {
            header: 'Status',
            cell: (r) => (
              <div className="flex flex-col items-start gap-1.5">
                <StatusBadge value={r.status} tones={TONES} label={r.status === 'pending' ? 'Awaiting review' : undefined} />
                {r.is_featured && <Badge tone="gold">Featured</Badge>}
              </div>
            ),
          },
          { header: 'Attachments', hideOnMobile: true, cell: (r) => <span className="text-xs">{[r.image_path && 'Photo', r.video_url && 'Video'].filter(Boolean).join(', ') || '—'}</span> },
          { header: 'Received', hideOnMobile: true, cell: (r) => <span className="text-xs">{formatDate(r.created_at)}</span> },
        ]}
      />
      <ResultSummary page={filters.page} pageSize={PAGE_SIZE} total={list.data?.total} noun="testimonies" />
      <Pagination page={filters.page} pageSize={PAGE_SIZE} total={list.data?.total ?? 0} onPageChange={(page) => setFilters((f) => ({ ...f, page }))} />
      <Dialog open={!!open} onClose={() => setOpen(null)} title="Review testimony" size="lg">
        {open && <TestimonyDetail key={open.id} testimony={open} onClose={() => setOpen(null)} />}
      </Dialog>
    </>
  );
}
