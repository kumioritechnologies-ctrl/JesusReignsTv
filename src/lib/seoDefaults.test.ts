import indexHtml from '../../index.html?raw';
import { describe, expect, it } from 'vitest';
import { DEFAULT_DESCRIPTION, defaultHeadTags, MAX_DESCRIPTION_LENGTH, seoOverridesFrom } from './seoDefaults';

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

// Staff can change the default description and share image in admin (site_content key `site.seo`); the code values
// stay as the fallback whenever nothing usable is saved.
describe('seoOverridesFrom', () => {
  it('returns nothing for a missing, empty or malformed saved value', () => {
    for (const saved of [undefined, null, 'text', 5, [], {}, { description: '', image: '' }, { description: '   ', image: null }, { description: 5, image: {} }]) {
      expect(seoOverridesFrom(saved)).toEqual({});
    }
  });

  it('keeps a real description, tidied and capped', () => {
    expect(seoOverridesFrom({ description: '  Watch and\n  pray with us.  ' })).toEqual({ description: 'Watch and pray with us.' });
    expect(seoOverridesFrom({ description: 'x'.repeat(500) }).description).toHaveLength(MAX_DESCRIPTION_LENGTH);
  });

  it('never uses placeholder text as the description', () => {
    expect(seoOverridesFrom({ description: '[Placeholder] Default meta description awaiting confirmation.' })).toEqual({});
  });

  it('accepts only an https image address', () => {
    expect(seoOverridesFrom({ image: 'https://cdn.example.org/share.png' })).toEqual({ image: 'https://cdn.example.org/share.png' });
    for (const image of ['http://cdn.example.org/a.png', 'javascript:alert(1)', 'data:image/png;base64,AAAA', '/og-default.png', 'not a url']) {
      expect(seoOverridesFrom({ image })).toEqual({});
    }
  });
});

describe('defaultHeadTags with saved defaults', () => {
  it('uses the saved description and image in every tag that carries them', () => {
    const html = defaultHeadTags('https://www.example.org', { description: 'Saved by staff', image: 'https://cdn.example.org/share.png' });
    for (const key of ['name="description"', 'property="og:description"', 'name="twitter:description"']) {
      expect(html).toContain(`<meta ${key} content="Saved by staff" data-rh="true" />`);
    }
    expect(html).toContain('<meta property="og:image" content="https://cdn.example.org/share.png" data-rh="true" />');
    expect(html).toContain('<meta name="twitter:image" content="https://cdn.example.org/share.png" data-rh="true" />');
    expect(html).not.toContain('og-default.png');
  });

  it('falls back to the code values field by field, and escapes saved text', () => {
    const html = defaultHeadTags('https://www.example.org', { description: 'A "quoted" <b>line</b>' });
    expect(html).toContain('content="A &quot;quoted&quot; &lt;b&gt;line&lt;/b&gt;"');
    expect(html).toContain('https://www.example.org/og-default.png');
    expect(defaultHeadTags('https://www.example.org', {})).toContain(DEFAULT_DESCRIPTION.replace(/&/g, '&amp;'));
  });
});
