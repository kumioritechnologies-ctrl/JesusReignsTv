// Audit finding sec-app-site-content-url-unvalidated: saved url/image fields must never reach an href/src
// unless they are https:// URLs.
import { describe, expect, it } from 'vitest';
import { isSafeContentUrl, mergeContent } from './useContent';

describe('isSafeContentUrl', () => {
  it('accepts https URLs only', () => {
    expect(isSafeContentUrl('https://www.facebook.com/jesusreignstv')).toBe(true);
    for (const bad of [
      'javascript:alert(document.domain)',
      ' JavaScript:alert(1)',
      'java\tscript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)',
      'http://example.org',
      '//evil.example/x',
      '/relative',
      'not a url',
    ]) {
      expect(isSafeContentUrl(bad), bad).toBe(false);
    }
  });
});

describe('mergeContent', () => {
  it('drops a javascript: social link and keeps the default', () => {
    const merged = mergeContent('site.social', {
      facebook: 'javascript:alert(document.domain)',
      youtube: 'javascript:alert(1)',
      instagram: 'https://instagram.com/jrtv',
    });
    expect(merged.facebook).toBe('');
    expect(merged.youtube).toBe('https://www.youtube.com/@JesusReignsTv');
    expect(merged.instagram).toBe('https://instagram.com/jrtv');
  });

  it('applies the rule to image fields and leaves text fields alone', () => {
    const merged = mergeContent('home.hero', {
      image: 'data:image/svg+xml,<svg onload=alert(1)>',
      video_url: 'https://cdn.example.org/hero.mp4',
      headline: 'javascript: is just text here',
    });
    expect(merged.image).toBe('');
    expect(merged.video_url).toBe('https://cdn.example.org/hero.mp4');
    expect(merged.headline).toBe('javascript: is just text here');
  });

  it('returns the defaults when nothing is saved', () => {
    // The YouTube channel was supplied by the ministry owner; no other channel ships as a default.
    expect(mergeContent('site.social', undefined).youtube).toBe('https://www.youtube.com/@JesusReignsTv');
    const { youtube: _youtube, ...others } = mergeContent('site.social', undefined);
    for (const v of Object.values(others)) expect(v).toBe('');
  });
});
