import { Link, useParams } from 'react-router-dom';
import { VideoPlayer } from '@/components/media';
import { ButtonLink, Container, EmptyState, ErrorState, Section, Seo, Skeleton } from '@/components/ui';
import { formatDate } from '@/lib/utils';
import { youTubeWatchUrl } from '@/lib/youtube';
import { FavouriteButton } from './components/FavouriteButton';
import { ShareActions } from './components/ShareActions';
import { VideoDescription } from './components/VideoDescription';
import { VideoGrid, VideoGridSkeleton } from './components/VideoGrid';
import { toVideoSummary, useRelatedVideos, useVideo, type Video } from './queries';
import { watchHref } from './urlState';
import { buildVideoJsonLd, formatDuration, videoDescriptionText, videoImage, videoPageUrl } from './videoMeta';

export default function VideoPage() {
  const { slug } = useParams<{ slug: string }>();
  const { data: video, isPending, isError, refetch } = useVideo(slug);

  if (isPending) return <VideoPageSkeleton />;

  if (isError) {
    return (
      <>
        <Seo title="Watch" noindex />
        <div className="surface-dark pb-16 pt-32">
          <Container>
            <ErrorState title="This message did not load" onRetry={() => void refetch()} className="mx-0" />
          </Container>
        </div>
      </>
    );
  }

  if (!video) return <VideoNotFound />;
  return <VideoDetail video={video} />;
}

function VideoDetail({ video }: { video: Video }) {
  const pageUrl = videoPageUrl(video.slug);
  const description = videoDescriptionText(video);
  const duration = video.youtube_video_id ? formatDuration(video.duration_seconds) : '';

  return (
    <>
      <Seo
        title={video.title}
        description={description}
        image={videoImage(video)}
        type="video.other"
        // Placeholder rows hold "[Placeholder]" copy: keep them out of search results (ux-a11y-perf-13).
        noindex={video.is_placeholder}
        jsonLd={buildVideoJsonLd(video, pageUrl) ?? undefined}
      />

      <div className="surface-dark pb-14 pt-24 md:pb-20 md:pt-32">
        <Container>
          <div className="mx-auto max-w-5xl">
            <VideoPlayer video={toVideoSummary(video)} immediate />

            <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
              <div>
                {video.category && (
                  <Link
                    to={watchHref({ category: video.category.slug })}
                    className="inline-block py-1 text-sm font-semibold text-gold-300 underline-offset-4 hover:underline"
                  >
                    {video.category.name}
                  </Link>
                )}
                <h1 className="mt-2 text-4xl [overflow-wrap:anywhere]">{video.title}</h1>
                <p className="mt-4 text-sm text-mist-400">
                  {video.published_at && <time dateTime={video.published_at}>{formatDate(video.published_at)}</time>}
                  {video.speaker && <> · {video.speaker}</>}
                  {duration && <> · {duration}</>}
                  {!video.youtube_video_id && <> · Coming soon</>}
                </p>
              </div>
              <div className="flex flex-col gap-3 lg:min-w-[18rem]">
                <div>
                  <FavouriteButton videoId={video.id} videoTitle={video.title} />
                </div>
                <ShareActions url={pageUrl} title={video.title} text={description} />
              </div>
            </div>
          </div>
        </Container>
      </div>

      <Section surface="light" tight aria-label="About this message">
        <div className="mx-auto max-w-5xl">
          {video.summary && <p className="max-w-prose text-lg leading-relaxed">{video.summary}</p>}
          <VideoDescription text={video.description} className={video.summary ? 'mt-6' : undefined} />
          {!video.summary && !video.description && <p className="text-mist-600">No description has been added for this message.</p>}
          {video.youtube_video_id && (
            <p className="mt-8 text-sm text-mist-600">
              Prefer the YouTube app?{' '}
              <a
                href={youTubeWatchUrl(video.youtube_video_id)}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-gold-700 underline underline-offset-4"
              >
                Watch on YouTube
              </a>
            </p>
          )}
        </div>
      </Section>

      <RelatedVideos video={video} />
    </>
  );
}

function RelatedVideos({ video }: { video: Video }) {
  const related = useRelatedVideos(video.id, 3);
  return (
    <Section surface="white" aria-labelledby="related-heading">
      <div className="mb-10 flex flex-col gap-4 md:mb-14 md:flex-row md:items-end md:justify-between">
        <h2 id="related-heading" className="text-3xl">
          More messages
        </h2>
        <ButtonLink to={video.category ? watchHref({ category: video.category.slug }) : '/watch'} variant="outline">
          {video.category ? `More in ${video.category.name}` : 'Browse all messages'}
        </ButtonLink>
      </div>
      {related.isPending ? (
        <VideoGridSkeleton count={3} />
      ) : related.isError ? (
        <ErrorState title="Related messages did not load" onRetry={() => void related.refetch()} className="mx-0" />
      ) : related.data.length === 0 ? (
        <EmptyState title="More messages are on the way" className="mx-0" action={<ButtonLink to="/watch" variant="outline">Go to the library</ButtonLink>}>
          This is the only message published so far. New messages will be listed here as they are released.
        </EmptyState>
      ) : (
        <VideoGrid videos={related.data} />
      )}
    </Section>
  );
}

function VideoNotFound() {
  return (
    <>
      <Seo title="Message not available" noindex />
      <div className="surface-dark pb-20 pt-32 md:pt-44">
        <Container>
          <div className="max-w-2xl">
            <h1 className="text-4xl">This message is not available</h1>
            <p className="mt-5 text-lg text-mist-400">
              The link may be mistyped, or the message may have been moved or is no longer published. You can find every available message in the library.
            </p>
            <ButtonLink to="/watch" variant="gold" size="lg" className="mt-8">
              Browse all messages
            </ButtonLink>
          </div>
        </Container>
      </div>
    </>
  );
}

function VideoPageSkeleton() {
  return (
    <div className="surface-dark pb-20 pt-24 md:pt-32" role="status" aria-label="Loading message">
      <Container>
        <div className="mx-auto max-w-5xl">
          <Skeleton className="aspect-frame w-full" />
          <Skeleton className="mt-10 h-5 w-32" />
          <Skeleton className="mt-4 h-12 w-3/4" />
          <Skeleton className="mt-4 h-4 w-48" />
        </div>
      </Container>
    </div>
  );
}
