import { Trash2 } from 'lucide-react';
import { Button, ButtonLink, EmptyState, ErrorState, Seo, useToast } from '@/components/ui';
import { errorMessage, formatDate } from '@/lib/utils';
import { VideoGrid, VideoGridSkeleton } from './components/VideoGrid';
import { useSavedVideos, useSetFavourite, type Video } from './queries';

/** /member/saved — rendered inside the member dashboard layout, so no page chrome of its own. */
export default function SavedVideosPage() {
  const saved = useSavedVideos();
  const setFavourite = useSetFavourite();
  const toast = useToast();

  const savedAt = new Map(saved.data?.map((s) => [s.video.id, s.savedAt]));

  const remove = (video: Video) => {
    setFavourite.mutate(
      { videoId: video.id, saved: false },
      {
        onSuccess: () => toast.success(`Removed “${video.title}” from your saved videos.`),
        onError: (err) => toast.error(`That was not removed. ${errorMessage(err, 'Please try again.')}`),
      },
    );
  };

  return (
    <div>
      <Seo title="Saved videos" noindex />
      <div className="mb-10 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="max-w-2xl">
          <h1 className="text-3xl">Saved videos</h1>
          <p className="mt-3 text-mist-600">Messages you have saved to watch again. Only you can see this list.</p>
        </div>
        {saved.data && saved.data.length > 0 && (
          <ButtonLink to="/watch" variant="outline">
            Find more messages
          </ButtonLink>
        )}
      </div>

      {saved.isPending ? (
        <VideoGridSkeleton count={3} />
      ) : saved.isError ? (
        <ErrorState title="Your saved videos did not load" onRetry={() => void saved.refetch()} className="mx-0" />
      ) : saved.data.length === 0 ? (
        <EmptyState
          title="You have not saved any videos yet"
          className="mx-0"
          action={<ButtonLink to="/watch">Browse messages</ButtonLink>}
        >
          While watching a message, choose Save and it will be kept here for you to come back to.
        </EmptyState>
      ) : (
        <>
          <p className="sr-only" aria-live="polite">
            {saved.data.length} saved {saved.data.length === 1 ? 'video' : 'videos'}
          </p>
          <VideoGrid
            videos={saved.data.map((s) => s.video)}
            renderExtra={(video) => (
              <div className="mt-2 flex items-center justify-between gap-3 border-t border-ink/10 pt-2">
                <span className="text-xs text-mist-600">Saved {formatDate(savedAt.get(video.id))}</span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="min-h-11 text-mist-600 hover:text-danger"
                  onClick={() => remove(video)}
                  aria-label={`Remove “${video.title}” from saved videos`}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  Remove
                </Button>
              </div>
            )}
          />
        </>
      )}
    </div>
  );
}
