import type { ReactNode } from 'react';
import { VideoCard } from '@/components/media';
import { Skeleton } from '@/components/ui';
import { cn, formatDate } from '@/lib/utils';
import { toVideoSummary, type Video } from '../queries';
import { formatDuration } from '../videoMeta';

const gridClasses = 'grid gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-3';

/** Date and running time under a card, e.g. "10 December 2026 · 42:10", or "Coming soon" with no video yet. */
export function videoMeta(video: Pick<Video, 'published_at' | 'duration_seconds' | 'youtube_video_id'>) {
  const parts = [formatDate(video.published_at)];
  parts.push(video.youtube_video_id ? formatDuration(video.duration_seconds) : 'Coming soon');
  return parts.filter(Boolean).join(' · ');
}

export function VideoGrid({
  videos,
  className,
  renderExtra,
  priorityCount = 0,
}: {
  videos: Video[];
  className?: string;
  /** Extra controls under a card (e.g. "Remove" on the saved list). */
  renderExtra?: (video: Video) => ReactNode;
  priorityCount?: number;
}) {
  return (
    <ul className={cn(gridClasses, className)}>
      {videos.map((video, i) => (
        <li key={video.id}>
          <VideoCard video={toVideoSummary(video)} meta={videoMeta(video)} priority={i < priorityCount} />
          {renderExtra?.(video)}
        </li>
      ))}
    </ul>
  );
}

export function VideoGridSkeleton({ count = 6, className }: { count?: number; className?: string }) {
  return (
    <div className={cn(gridClasses, className)} role="status" aria-label="Loading videos">
      {Array.from({ length: count }, (_, i) => (
        <div key={i}>
          <Skeleton className="aspect-frame w-full" />
          <Skeleton className="mt-4 h-6 w-4/5" />
          <Skeleton className="mt-2 h-4 w-1/3" />
        </div>
      ))}
    </div>
  );
}
