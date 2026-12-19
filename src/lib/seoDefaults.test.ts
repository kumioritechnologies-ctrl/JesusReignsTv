import indexHtml from '../../index.html?raw';
import { describe, expect, it } from 'vitest';
import { defaultHeadTags } from './seoDefaults';

// Regression for audit finding ux-a11y-perf-04: the served HTML must carry Open Graph/Twitter defaults
// (crawlers do not run JS), and each must be replaceable by react-helmet-async (data-rh) so no duplicates appear.
describe('defaultHeadTags', () => {
  it('emits an absolute og:image when the site URL is known, and no fixed og:url (same HTML for every path)', () => {
    const html = defaultHeadTags('https://www.example.org/');
    expect(html).toContain('<meta property="og:image" content="https://www.example.org/og-default.png" data-rh="true" />');
    expect(html).not.toContain('og:url');
    for (const key of ['og:title', 'og:description', 'og:type', 'og:site_name']) expect(html).toContain(`property="${key}"`);
    for (const key of ['description', 'twitter:card', 'twitter:title', 'twitter:image']) expect(html).toContain(`name="${key}"`);
  });

  it('marks every meta tag data-rh so Helmet replaces rather than duplicates it', () => {
    const metas = defaultHeadTags('https://x.test').match(/<meta [^>]*>/g) ?? [];
    expect(metas.length).toBeGreaterThan(8);
    for (const m of metas) expect(m).toContain('data-rh="true"');
  });

  it('escapes attribute values', () => {
    expect(defaultHeadTags('https://x.test/"><script>')).not.toContain('"><script>');
  });

  it('index.html has the placeholder the build replaces, and no hand-written description', () => {
    const html = indexHtml;
    expect(html).toContain('<!--default-head-tags-->');
    expect(html).not.toMatch(/<meta name="description"/);
  });
});
