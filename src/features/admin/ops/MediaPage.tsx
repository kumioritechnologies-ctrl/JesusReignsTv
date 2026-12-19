import { useState } from 'react';
import { Plus, Star } from 'lucide-react';
import { AdminPageHeader, DataTable, Toolbar } from '@/components/admin/AdminKit';
import { Badge, Button, Pagination, SelectField, Seo, useToast } from '@/components/ui';
import { SafeConfirmDialog } from './shared/SafeConfirmDialog';
import { youTubeThumbnail } from '@/lib/youtube';
import { formatDate } from '@/lib/utils';
import { dbErrorMessage } from './shared/data';
import { FilterChips, ResultSummary, SearchField, useDebouncedValue } from './shared/components';
import { PAGE_SIZE } from './shared/logic';
import { CategoriesPanel } from './media/CategoriesPanel';
import { VideoFormDialog } from './media/VideoFormDialog';
import {
  useDeleteVideo,
  usePatchVideo,
  useVideoCategories,
  useVideos,
  type VideoListRow,
  type VideoStatusFilter,
} from './media/queries';

function videoState(v: VideoListRow): { label: string; tone: 'success' | 'warning' | 'neutral' } {
  if (!v.is_published) return { label: 'Draft', tone: 'neutral' };
  if (v.published_at && new Date(v.published_at).getTime() > Date.now()) return { label: 'Scheduled', tone: 'warning' };
  return { label: 'Published', tone: 'success' };
}

const STATUS_OPTIONS: { value: VideoStatusFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'published', label: 'Published' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'draft', label: 'Drafts' },
  { value: 'featured', label: 'Featured' },
];

function VideosPanel() {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<VideoStatusFilter>('all');
  const [categoryId, setCategoryId] = useState('');
  const [page, setPage] = useState(1);
  const debounced = useDebouncedValue(search);

  const categories = useVideoCategories();
  const videos = useVideos({ search: debounced, status, categoryId, page });
  const patch = usePatchVideo();
  const del = useDeleteVideo();

  const [editing, setEditing] = useState<VideoListRow | null | 'new'>(null);
  const [deleting, setDeleting] = useState<VideoListRow | null>(null);
  const [unpublishing, setUnpublishing] = useState<VideoListRow | null>(null);

  const categoryName = (id: string | null) => categories.data?.find((c) => c.id === id)?.name ?? null;
  const filtered = !!debounced || status !== 'all' || !!categoryId;

  async function quickPatch(v: VideoListRow, change: Partial<VideoListRow>, message: string) {
    try {
      await patch.mutateAsync({ id: v.id, patch: change });
      toast.success(message);
    } catch (err) {
      toast.error(dbErrorMessage(err));
    }
  }

  return (
    <section aria-labelledby="videos-heading">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <h2 id="videos-heading" className="text-2xl">
          Videos
        </h2>
        <Button onClick={() => setEditing('new')}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add a video
        </Button>
      </div>
      <Toolbar>
        <SearchField
          label="Search videos"
          placeholder="Title, speaker or YouTube id"
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
        />
        <SelectField
          label="Category"
          value={categoryId}
          className="sm:w-56"
          onChange={(e) => {
            setCategoryId(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All categories</option>
          <option value="none">No category</option>
          {categories.data?.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </SelectField>
      </Toolbar>
      <div className="mb-4">
        <FilterChips
          label="Filter by status"
          value={status}
          options={STATUS_OPTIONS}
          onChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
        />
      </div>

      <DataTable
        caption="Videos in the media library"
        rows={videos.data?.rows}
        loading={videos.isLoading}
        error={videos.error}
        onRetry={() => videos.refetch()}
        rowKey={(v) => v.id}
        empty={
          filtered
            ? { title: 'No videos match these filters', body: 'Clear the search or choose another status or category.' }
            : {
                title: 'The library is empty',
                body: 'Add a video by pasting its YouTube link. It will appear on the Watch page once published.',
                action: <Button onClick={() => setEditing('new')}>Add a video</Button>,
              }
        }
        columns={[
          {
            header: 'Video',
            cell: (v) => {
              const thumb = v.thumbnail_url || (v.youtube_video_id ? youTubeThumbnail(v.youtube_video_id) : null);
              return (
                <div className="flex min-w-[14rem] items-start gap-3">
                  <div className="hidden aspect-frame w-24 shrink-0 overflow-hidden rounded-frame bg-ivory-200 sm:block">
                    {thumb ? <img src={thumb} alt="" className="h-full w-full object-cover" loading="lazy" /> : null}
                  </div>
                  <div>
                    <button type="button" onClick={() => setEditing(v)} className="text-left font-semibold underline-offset-4 hover:underline focus-visible:underline">
                      {v.title}
                    </button>
                    <p className="text-xs text-mist-600">/watch/{v.slug}</p>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {/* On a phone the status column is hidden; show it here instead. */}
                      <span className="flex gap-1.5 md:hidden">
                        <Badge tone={videoState(v).tone}>{videoState(v).label}</Badge>
                        {v.is_featured && <Badge tone="gold">Featured</Badge>}
                      </span>
                      {v.is_placeholder && <Badge tone="warning">Placeholder</Badge>}
                      {!v.youtube_video_id && <Badge tone="warning">No YouTube link</Badge>}
                    </div>
                  </div>
                </div>
              );
            },
          },
          { header: 'Category', hideOnMobile: true, cell: (v) => categoryName(v.category_id) ?? <span className="text-mist-600">None</span> },
          {
            header: 'Status',
            hideOnMobile: true,
            cell: (v) => {
              const s = videoState(v);
              return (
                <div className="flex flex-col items-start gap-1.5">
                  <Badge tone={s.tone}>{s.label}</Badge>
                  {v.is_featured && (
                    <Badge tone="gold">
                      <Star className="mr-1 h-3 w-3" aria-hidden="true" />
                      Featured
                    </Badge>
                  )}
                </div>
              );
            },
          },
          {
            header: 'Date',
            hideOnMobile: true,
            cell: (v) => (
              <div className="text-xs">
                {v.published_at && <p>{v.is_published ? 'Live' : 'Was live'} {formatDate(v.published_at)}</p>}
                {v.recorded_on && <p className="text-mist-600">Message {formatDate(v.recorded_on)}</p>}
              </div>
            ),
          },
          {
            header: 'Actions',
            className: 'text-right',
            // On a phone the title opens the editor, which has every action.
            hideOnMobile: true,
            cell: (v) => (
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="outline" size="sm" onClick={() => setEditing(v)} aria-label={`Edit ${v.title}`}>
                  Edit
                </Button>
                {v.is_published ? (
                  <Button variant="ghost" size="sm" onClick={() => setUnpublishing(v)} aria-label={`Unpublish ${v.title}`}>
                    Unpublish
                  </Button>
                ) : (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={!v.youtube_video_id || patch.isPending}
                    title={v.youtube_video_id ? undefined : 'Add a YouTube link first'}
                    onClick={() => quickPatch(v, { is_published: true }, `“${v.title}” is now published.`)}
                    aria-label={`Publish ${v.title}`}
                  >
                    Publish
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={patch.isPending}
                  aria-pressed={v.is_featured}
                  onClick={() =>
                    quickPatch(v, { is_featured: !v.is_featured }, v.is_featured ? `“${v.title}” is no longer featured.` : `“${v.title}” is now featured.`)
                  }
                  aria-label={v.is_featured ? `Unfeature ${v.title}` : `Feature ${v.title}`}
                >
                  {v.is_featured ? 'Unfeature' : 'Feature'}
                </Button>
              </div>
            ),
          },
        ]}
      />
      <ResultSummary page={page} pageSize={PAGE_SIZE} total={videos.data?.total} noun="videos" />
      <Pagination page={page} pageSize={PAGE_SIZE} total={videos.data?.total ?? 0} onPageChange={setPage} />

      <VideoFormDialog
        open={editing !== null}
        video={editing === 'new' ? null : editing}
        categories={categories.data ?? []}
        onClose={() => setEditing(null)}
        onDelete={(v) => setDeleting(v)}
      />
      <SafeConfirmDialog
        open={!!unpublishing}
        title="Unpublish this video?"
        confirmLabel="Unpublish video"
        loading={patch.isPending}
        onClose={() => setUnpublishing(null)}
        onConfirm={async () => {
          if (!unpublishing) return;
          await quickPatch(unpublishing, { is_published: false }, `“${unpublishing.title}” is now a draft and hidden from the website.`);
          setUnpublishing(null);
        }}
      >
        “{unpublishing?.title}” will be hidden from the website straight away. Anyone who saved it will no longer see it. You can publish it again at any
        time.
      </SafeConfirmDialog>
      <SafeConfirmDialog
        open={!!deleting}
        title="Delete this video?"
        confirmLabel="Delete video"
        destructive
        loading={del.isPending}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await del.mutateAsync(deleting.id);
            toast.success(`“${deleting.title}” was deleted.`);
            setDeleting(null);
            setEditing(null);
          } catch (err) {
            toast.error(dbErrorMessage(err));
          }
        }}
      >
        “{deleting?.title}” will be removed from the library and from members’ saved videos. This cannot be undone. The video stays on YouTube. To hide it
        temporarily, unpublish it instead.
      </SafeConfirmDialog>
    </section>
  );
}

type Tab = 'videos' | 'categories';

export default function MediaPage() {
  const [tab, setTab] = useState<Tab>('videos');
  return (
    <>
      <Seo title="Media library" noindex />
      <AdminPageHeader
        title="Media library"
        description="Add ministry videos from YouTube, choose what is featured on the homepage, and organise the Watch page categories."
      />
      <div className="mb-8">
        <FilterChips
          label="Media library section"
          value={tab}
          options={[
            { value: 'videos', label: 'Videos' },
            { value: 'categories', label: 'Categories' },
          ]}
          onChange={setTab}
        />
      </div>
      {tab === 'videos' ? <VideosPanel /> : <CategoriesPanel />}
    </>
  );
}
