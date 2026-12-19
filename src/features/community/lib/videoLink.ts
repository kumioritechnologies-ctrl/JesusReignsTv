import { parseYouTubeId } from '@/lib/youtube';

/**
 * Video links people may attach to a testimony. Only well-known video hosts are
 * accepted, so a published testimony can never carry an arbitrary (possibly harmful) link.
 */
export type TestimonyVideo =
  | { kind: 'youtube'; id: string; url: string }
  | { kind: 'vimeo'; url: string; host: 'Vimeo' }
  | { kind: 'facebook'; url: string; host: 'Facebook' };

const VIMEO_HOSTS = new Set(['vimeo.com', 'player.vimeo.com']);
const FACEBOOK_HOSTS = new Set(['facebook.com', 'fb.watch', 'm.facebook.com']);
const YOUTUBE_HOSTS = new Set(['youtube.com', 'm.youtube.com', 'youtu.be', 'music.youtube.com', 'youtube-nocookie.com']);

export const VIDEO_LINK_HELP = 'A link to your video on YouTube, Vimeo or Facebook, starting with https://';

export function parseTestimonyVideoUrl(input: string | null | undefined): TestimonyVideo | null {
  const value = (input ?? '').trim();
  if (!value || value.length > 2048 || /\s/.test(value)) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password) return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, '');

  if (YOUTUBE_HOSTS.has(host)) {
    const id = parseYouTubeId(value);
    return id ? { kind: 'youtube', id, url: url.toString() } : null;
  }
  if (VIMEO_HOSTS.has(host)) {
    return /\/\d+/.test(url.pathname) ? { kind: 'vimeo', url: url.toString(), host: 'Vimeo' } : null;
  }
  if (FACEBOOK_HOSTS.has(host)) {
    return url.pathname.length > 1 ? { kind: 'facebook', url: url.toString(), host: 'Facebook' } : null;
  }
  return null;
}
