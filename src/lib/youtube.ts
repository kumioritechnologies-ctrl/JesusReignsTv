/** Extract the 11-character video id from any common YouTube URL (or a bare id). */
export function parseYouTubeId(input: string | null | undefined): string | null {
  if (!input) return null;
  const value = input.trim();
  if (/^[\w-]{11}$/.test(value)) return value;
  try {
    const url = new URL(value);
    const host = url.hostname.replace(/^www\.|^m\./, '');
    if (host === 'youtu.be') return valid(url.pathname.slice(1).split('/')[0]);
    if (host === 'youtube.com' || host === 'youtube-nocookie.com' || host === 'music.youtube.com') {
      if (url.pathname === '/watch') return valid(url.searchParams.get('v'));
      const m = url.pathname.match(/^\/(embed|shorts|live|v)\/([\w-]{11})/);
      if (m) return valid(m[2]);
    }
  } catch {
    return null;
  }
  return null;
}

function valid(id: string | null | undefined) {
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

export function youTubeThumbnail(id: string, quality: 'hq' | 'max' = 'hq') {
  return `https://i.ytimg.com/vi/${id}/${quality === 'max' ? 'maxresdefault' : 'hqdefault'}.jpg`;
}

/** Privacy-enhanced embed: YouTube sets no cookies until the visitor presses play. */
export function youTubeEmbedUrl(id: string, autoplay = false) {
  const params = new URLSearchParams({ rel: '0', modestbranding: '1' });
  if (autoplay) params.set('autoplay', '1');
  return `https://www.youtube-nocookie.com/embed/${id}?${params}`;
}

export function youTubeWatchUrl(id: string) {
  return `https://www.youtube.com/watch?v=${id}`;
}
