import { SITE_NAME, SITE_URL } from '@/lib/utils';
import { youTubeEmbedUrl, youTubeThumbnail, youTubeWatchUrl } from '@/lib/youtube';
import { plainSummary } from './description';

/** The columns these helpers read from a video row. */
export interface VideoMetaSource {
  slug: string;
  title: string;
  summary?: string | null;
  description?: string | null;
  youtube_video_id: string | null;
  thumbnail_url?: string | null;
  published_at?: string | null;
  duration_seconds?: number | null;
  speaker?: string | null;
}

/** The public, absolute address of a video page. */
export function videoPageUrl(slug: string, origin = SITE_URL || (typeof window !== 'undefined' ? window.location.origin : '')): string {
  return `${origin.replace(/\/$/, '')}/watch/${encodeURIComponent(slug)}`;
}

/** Best still for a video: an uploaded thumbnail, else YouTube's, else none. */
export function videoImage(video: Pick<VideoMetaSource, 'thumbnail_url' | 'youtube_video_id'>, quality: 'hq' | 'max' = 'hq'): string | null {
  return video.thumbnail_url || (video.youtube_video_id ? youTubeThumbnail(video.youtube_video_id, quality) : null);
}

/** Meta description: the summary if there is one, otherwise the start of the description. */
export function videoDescriptionText(video: Pick<VideoMetaSource, 'summary' | 'description' | 'title'>): string {
  return plainSummary(video.summary) || plainSummary(video.description) || `Watch “${video.title}” on ${SITE_NAME}.`;
}

/** Seconds to an ISO 8601 duration (PT1H2M3S), as schema.org expects. Null for missing/invalid input. */
export function isoDuration(seconds: number | null | undefined): string | null {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return null;
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `PT${h ? `${h}H` : ''}${m ? `${m}M` : ''}${s || (!h && !m) ? `${s}S` : ''}`;
}

/** "1:02:03" / "12:05" for display. Empty for missing input. */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return '';
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/**
 * schema.org VideoObject for a video page. Returns null when the video has no
 * playable YouTube id yet (a placeholder is not a video search engines should list).
 */
export function buildVideoJsonLd(video: VideoMetaSource, pageUrl: string): Record<string, unknown> | null {
  if (!video.youtube_video_id || !video.published_at) return null;
  const image = videoImage(video, 'hq');
  const ld: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'VideoObject',
    name: video.title,
    description: videoDescriptionText(video),
    thumbnailUrl: image ? [image] : [],
    uploadDate: video.published_at,
    url: pageUrl,
    embedUrl: youTubeEmbedUrl(video.youtube_video_id),
    contentUrl: youTubeWatchUrl(video.youtube_video_id),
    publisher: { '@type': 'Organization', name: SITE_NAME },
  };
  const duration = isoDuration(video.duration_seconds);
  if (duration) ld.duration = duration;
  if (video.speaker) ld.creator = { '@type': 'Person', name: video.speaker };
  return ld;
}

export interface ShareLink {
  label: string;
  href: string;
}

/** Plain share links that work with no JavaScript APIs and no third-party scripts. */
export function buildShareLinks(url: string, title: string): ShareLink[] {
  const u = encodeURIComponent(url);
  const t = encodeURIComponent(title);
  return [
    { label: 'WhatsApp', href: `https://wa.me/?text=${encodeURIComponent(`${title} ${url}`)}` },
    { label: 'Facebook', href: `https://www.facebook.com/sharer/sharer.php?u=${u}` },
    { label: 'X', href: `https://x.com/intent/post?url=${u}&text=${t}` },
    { label: 'Email', href: `mailto:?subject=${t}&body=${encodeURIComponent(`${title}\n\n${url}`)}` },
  ];
}
