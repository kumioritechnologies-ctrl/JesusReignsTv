import { describe, expect, it } from 'vitest';
import { buildShareLinks, buildVideoJsonLd, formatDuration, isoDuration, videoDescriptionText, videoImage, videoPageUrl } from './videoMeta';

const base = {
  slug: 'grace-and-truth',
  title: 'Grace and truth',
  summary: 'A message on John 1.',
  description: 'Long description',
  youtube_video_id: 'jNQXAC9IVRw',
  thumbnail_url: null,
  published_at: '2026-12-01T10:00:00Z',
  duration_seconds: 3725,
  speaker: null,
};

describe('durations', () => {
  it.each([
    [3725, 'PT1H2M5S', '1:02:05'],
    [65, 'PT1M5S', '1:05'],
    [45, 'PT45S', '0:45'],
    [3600, 'PT1H', '1:00:00'],
    [120, 'PT2M', '2:00'],
  ])('%i seconds', (secs, iso, display) => {
    expect(isoDuration(secs)).toBe(iso);
    expect(formatDuration(secs)).toBe(display);
  });

  it.each([null, undefined, 0, -5, Number.NaN])('ignores %s', (v) => {
    expect(isoDuration(v)).toBeNull();
    expect(formatDuration(v)).toBe('');
  });
});

describe('videoImage', () => {
  it('prefers an uploaded thumbnail', () => {
    expect(videoImage({ thumbnail_url: 'https://cdn.example.org/t.jpg', youtube_video_id: 'jNQXAC9IVRw' })).toBe('https://cdn.example.org/t.jpg');
  });
  it('falls back to the YouTube still', () => {
    expect(videoImage({ thumbnail_url: null, youtube_video_id: 'jNQXAC9IVRw' })).toBe('https://i.ytimg.com/vi/jNQXAC9IVRw/hqdefault.jpg');
  });
  it('is null for placeholders', () => {
    expect(videoImage({ thumbnail_url: null, youtube_video_id: null })).toBeNull();
  });
});

describe('videoDescriptionText', () => {
  it('uses summary, then description, then a generic line', () => {
    expect(videoDescriptionText(base)).toBe('A message on John 1.');
    expect(videoDescriptionText({ ...base, summary: null })).toBe('Long description');
    expect(videoDescriptionText({ ...base, summary: null, description: null })).toContain('Grace and truth');
  });
});

describe('buildVideoJsonLd', () => {
  it('builds a VideoObject', () => {
    const ld = buildVideoJsonLd(base, 'https://www.example.org/watch/grace-and-truth');
    expect(ld).toMatchObject({
      '@type': 'VideoObject',
      name: 'Grace and truth',
      uploadDate: '2026-12-01T10:00:00Z',
      thumbnailUrl: ['https://i.ytimg.com/vi/jNQXAC9IVRw/hqdefault.jpg'],
      embedUrl: 'https://www.youtube-nocookie.com/embed/jNQXAC9IVRw?rel=0&modestbranding=1',
      contentUrl: 'https://www.youtube.com/watch?v=jNQXAC9IVRw',
      duration: 'PT1H2M5S',
      url: 'https://www.example.org/watch/grace-and-truth',
    });
  });

  it('is omitted for a placeholder with no YouTube id', () => {
    expect(buildVideoJsonLd({ ...base, youtube_video_id: null }, 'x')).toBeNull();
  });
});

describe('share helpers', () => {
  it('builds an absolute page URL', () => {
    expect(videoPageUrl('a-b', 'https://site.example/')).toBe('https://site.example/watch/a-b');
  });

  it('encodes the URL and title in every share link', () => {
    const links = buildShareLinks('https://site.example/watch/a?x=1', 'Faith & works');
    expect(links.map((l) => l.label)).toEqual(['WhatsApp', 'Facebook', 'X', 'Email']);
    for (const link of links) {
      expect(link.href).not.toContain('Faith & works');
      expect(link.href).toMatch(/^(https:\/\/|mailto:)/);
    }
    expect(links[1]?.href).toBe('https://www.facebook.com/sharer/sharer.php?u=https%3A%2F%2Fsite.example%2Fwatch%2Fa%3Fx%3D1');
  });
});
