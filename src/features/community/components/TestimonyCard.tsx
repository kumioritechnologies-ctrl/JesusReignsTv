import { useId, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { VideoPlayer } from '@/components/media';
import { Badge, Skeleton } from '@/components/ui';
import { cn, formatDate } from '@/lib/utils';
import { parseTestimonyVideoUrl } from '../lib/videoLink';
import { useTestimonyImageUrl, type PublicTestimony } from '../queries';
import { PlainText } from './bits';

const EXCERPT_CHARS = 420;

/** A photo from the private testimony bucket, shown through a short-lived signed URL. Hidden if it cannot load. */
export function TestimonyImage({ path, alt, className }: { path: string; alt: string; className?: string }) {
  const { data: src, isLoading, isError } = useTestimonyImageUrl(path);
  const [failed, setFailed] = useState(false);
  if (isLoading) return <Skeleton className={cn('aspect-[4/3] w-full', className)} />;
  if (isError || !src || failed) return null;
  return (
    <div className={cn('overflow-hidden rounded-frame bg-ink-800', className)}>
      <img src={src} alt={alt} loading="lazy" decoding="async" onError={() => setFailed(true)} className="h-full w-full object-cover" />
    </div>
  );
}

export function TestimonyVideo({ url, title }: { url: string; title: string }) {
  const video = parseTestimonyVideoUrl(url);
  if (!video) return null;
  if (video.kind === 'youtube') {
    return <VideoPlayer video={{ slug: '', title, youtube_id: video.id }} />;
  }
  return (
    <a
      href={video.url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-gold-700 underline underline-offset-4 [.surface-dark_&]:text-gold"
    >
      <ExternalLink className="h-4 w-4" aria-hidden="true" />
      Watch the video on {video.host}
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

/**
 * A published testimony. Full version for the testimonies page (expandable text,
 * photo and video); `compact` for previews (excerpt only).
 */
export function TestimonyCard({ testimony, compact = false }: { testimony: PublicTestimony; compact?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const bodyId = useId();
  const body = (testimony.body ?? '').trim();
  const name = testimony.display_name || 'Anonymous';
  const title = testimony.title?.trim() || null;
  const long = body.length > EXCERPT_CHARS;
  const shown = compact || (long && !expanded) ? excerpt(body, compact ? 260 : EXCERPT_CHARS) : body;
  const hasMedia = !compact && (testimony.image_path || testimony.video_url);

  return (
    <article
      id={testimony.id ? `testimony-${testimony.id}` : undefined}
      className={cn('flex flex-col gap-6', !compact && hasMedia && 'md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,18rem)] md:gap-10')}
    >
      <div className="min-w-0">
        {testimony.is_featured && !compact && (
          <Badge tone="gold" className="mb-3">
            Featured
          </Badge>
        )}
        {title && <h3 className={compact ? 'text-xl' : 'text-2xl'}>{title}</h3>}
        <blockquote id={bodyId} className={cn('font-display leading-relaxed', title ? 'mt-3' : '', compact ? 'text-lg' : 'text-xl')}>
          <PlainText text={shown} className="[text-wrap:pretty]" />
        </blockquote>
        {!compact && long && (
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={bodyId}
            onClick={() => setExpanded((v) => !v)}
            className="mt-3 min-h-11 text-sm font-semibold text-gold-700 underline underline-offset-4 [.surface-dark_&]:text-gold"
          >
            {expanded ? 'Show less' : 'Read the full testimony'}
          </button>
        )}
        <p className="mt-4 text-sm text-mist-600 [.surface-dark_&]:text-mist-400">
          Shared by <span className="font-semibold text-ink [.surface-dark_&]:text-ivory">{name}</span>
          {testimony.published_at && <> · {formatDate(testimony.published_at)}</>}
        </p>
      </div>
      {hasMedia && (
        <div className="flex flex-col gap-4">
          {testimony.image_path && (
            <TestimonyImage path={testimony.image_path} alt={`Photo shared with ${name}’s testimony`} className="aspect-[4/3]" />
          )}
          {testimony.video_url && <TestimonyVideo url={testimony.video_url} title={title ?? `Testimony video from ${name}`} />}
        </div>
      )}
    </article>
  );
}

function excerpt(text: string, max: number) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}
