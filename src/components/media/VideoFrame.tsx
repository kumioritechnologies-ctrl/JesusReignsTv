import { useState, type ReactNode } from 'react';
import { Play } from 'lucide-react';
import { Link } from 'react-router-dom';
import { cn, formatDate } from '@/lib/utils';
import { youTubeEmbedUrl, youTubeThumbnail } from '@/lib/youtube';

/** The minimum a video needs to be drawn anywhere on the site. */
export interface VideoSummary {
  slug: string;
  title: string;
  youtube_id: string | null;
  thumbnail_url?: string | null;
  published_at?: string | null;
  category_name?: string | null;
  description?: string | null;
}

export function videoThumbnail(video: Pick<VideoSummary, 'youtube_id' | 'thumbnail_url'>) {
  return video.thumbnail_url || (video.youtube_id ? youTubeThumbnail(video.youtube_id) : null);
}

/** 16:9 still for a video. Falls back to an empty frame when there is no thumbnail yet. */
export function VideoStill({ video, className, priority }: { video: VideoSummary; className?: string; priority?: boolean }) {
  const src = videoThumbnail(video);
  const [failed, setFailed] = useState(false);
  return (
    <div className={cn('relative aspect-frame overflow-hidden rounded-frame bg-ink-800', className)}>
      {src && !failed ? (
        <img
          src={src}
          alt=""
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
        />
      ) : (
        <div className="media-slot h-full w-full rounded-none" aria-hidden="true" />
      )}
    </div>
  );
}

/**
 * A video as it appears in lists: the still with a broadcast lower-third
 * naming the message, the whole thing one link to the video page.
 */
export function VideoCard({ video, className, priority, meta }: { video: VideoSummary; className?: string; priority?: boolean; meta?: ReactNode }) {
  return (
    <Link to={`/watch/${video.slug}`} className={cn('group block', className)}>
      <div className="relative">
        <VideoStill video={video} priority={priority} />
        <span className="absolute left-3 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-ink/80 text-ivory transition-colors group-hover:bg-gold group-hover:text-ink">
          <Play className="h-4 w-4 translate-x-px fill-current" aria-hidden="true" />
        </span>
        {video.category_name && <span className="lower-third absolute bottom-3 left-0 max-w-[85%] py-1.5 text-xs font-semibold">{video.category_name}</span>}
      </div>
      <h3 className="mt-4 font-display text-xl leading-snug group-hover:underline group-hover:decoration-gold group-hover:underline-offset-4">{video.title}</h3>
      <p className="mt-1.5 text-sm text-mist-600 [.surface-dark_&]:text-mist-400">{meta ?? formatDate(video.published_at)}</p>
    </Link>
  );
}

/**
 * The player. In lists and on pages about something else it shows the still first and only loads YouTube when the
 * visitor presses play. On the video's own page pass `immediate`: the visitor already chose this video, so the
 * YouTube player is shown at once and its own play button is the only press needed (browsers often refuse to start
 * a video with sound inside another site's frame, which made the still's play button an extra, wasted press).
 */
export function VideoPlayer({ video, className, immediate = false }: { video: VideoSummary; className?: string; immediate?: boolean }) {
  const [playing, setPlaying] = useState(false);

  if (!video.youtube_id) {
    return (
      <div className={cn('media-slot aspect-frame w-full p-6', className)}>
        <p className="text-sm">This message is being prepared and will be available to watch here soon.</p>
      </div>
    );
  }

  if (playing || immediate) {
    return (
      <div className={cn('aspect-frame w-full overflow-hidden rounded-frame bg-ink-950', className)}>
        <iframe
          src={youTubeEmbedUrl(video.youtube_id, !immediate)}
          title={video.title}
          className="h-full w-full"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      </div>
    );
  }

  return (
    <button type="button" onClick={() => setPlaying(true)} className={cn('group relative block w-full text-left', className)} aria-label={`Play: ${video.title}`}>
      <VideoStill video={video} priority />
      <span className="absolute inset-0 flex items-center justify-center">
        <span className="flex h-20 w-20 items-center justify-center rounded-full bg-gold text-ink shadow-lift transition-transform duration-200 ease-out group-hover:scale-105">
          <Play className="h-8 w-8 translate-x-0.5 fill-current" aria-hidden="true" />
        </span>
      </span>
    </button>
  );
}
