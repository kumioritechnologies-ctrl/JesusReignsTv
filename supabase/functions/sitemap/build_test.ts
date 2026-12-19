// deno test supabase/functions/sitemap/
import { assert, assertEquals, assertStringIncludes, assertThrows } from 'jsr:@std/assert@1';
import { buildSitemap, contentQueries, escapeXml, sameSecret, siteOrigin, STATIC_ROUTES } from './build.ts';
// The build-time fallback. Imported only by this test, to prove both produce the same file.
import * as script from '../../../scripts/generate-sitemap.mjs';

// The script is plain JavaScript: give it the function's own signature for the comparison.
const buildScript = script as unknown as { buildSitemap: typeof buildSitemap; STATIC_ROUTES: unknown };

const videos = [
  { slug: 'a-real-message', updated_at: '2026-11-02T10:00:00Z', published_at: '2026-11-01T08:00:00Z' },
  { slug: 'no-update-date', updated_at: null, published_at: '2026-10-01T08:00:00Z' },
  { slug: 'Bad Slug"><x>', updated_at: '2026-11-02T10:00:00Z', published_at: null },
];
const events = [
  { slug: 'conference-2027', updated_at: '2026-12-01T09:30:00+02:00' },
  { slug: '../admin', updated_at: null },
];

Deno.test('lists every static page, then videos and events with their last change', () => {
  const xml = buildSitemap('https://www.example.org/', { videos, events });
  assert(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'));
  for (const r of STATIC_ROUTES) assertStringIncludes(xml, `<loc>https://www.example.org${r.path}</loc>`);
  assertStringIncludes(xml, '<loc>https://www.example.org/watch/a-real-message</loc>\n    <lastmod>2026-11-02</lastmod>');
  assertStringIncludes(xml, '<loc>https://www.example.org/watch/no-update-date</loc>\n    <lastmod>2026-10-01</lastmod>');
  assertStringIncludes(xml, '<loc>https://www.example.org/events/conference-2027</loc>\n    <lastmod>2026-12-01</lastmod>');
  assertEquals(xml.match(/<url>/g)?.length, STATIC_ROUTES.length + 3);
});

Deno.test('never lists private areas or sign-in pages', () => {
  const xml = buildSitemap('https://www.example.org', { videos, events });
  for (const path of ['/admin', '/member', '/login', '/join', '/auth', '/invitation', '/give/return', '/reset-password']) {
    assert(!xml.includes(`<loc>https://www.example.org${path}<`) && !xml.includes(`<loc>https://www.example.org${path}/`), path);
  }
});

Deno.test('drops rows whose slug is not a plain slug, so nothing can inject markup or paths', () => {
  const xml = buildSitemap('https://www.example.org', { videos, events });
  assert(!xml.includes('Bad Slug'));
  assert(!xml.includes('<x>'));
  assert(!xml.includes('../admin'));
  assertEquals(escapeXml(`<a href="x">&'`), '&lt;a href=&quot;x&quot;&gt;&amp;&apos;');
});

Deno.test('an invalid date is left out rather than breaking the file', () => {
  const xml = buildSitemap('https://www.example.org', { videos: [{ slug: 'odd-date', updated_at: 'not a date' }] });
  assertStringIncludes(xml, '<loc>https://www.example.org/watch/odd-date</loc>\n    <changefreq>');
});

Deno.test('produces exactly the same XML as the build-time script (the fallback)', () => {
  const clean = { videos: videos.slice(0, 2), events: events.slice(0, 1) };
  assertEquals(buildSitemap('https://www.example.org/', clean), buildScript.buildSitemap('https://www.example.org/', clean));
  assertEquals(buildSitemap('https://www.example.org', { videos, events }), buildScript.buildSitemap('https://www.example.org', { videos, events }));
  assertEquals(STATIC_ROUTES, buildScript.STATIC_ROUTES);
});

Deno.test('siteOrigin accepts only a clean https origin (http for localhost)', () => {
  assertEquals(siteOrigin('https://www.example.org/some/path?x=1'), 'https://www.example.org');
  assertEquals(siteOrigin(' http://127.0.0.1:5173 '), 'http://127.0.0.1:5173');
  for (const bad of [undefined, '', 'http://www.example.org', 'javascript:alert(1)', 'https://user:pw@example.org', 'example.org']) {
    assertThrows(() => siteOrigin(bad), Error, undefined, String(bad));
  }
});

Deno.test('queries ask only for published, live, non-placeholder content', () => {
  const q = contentQueries('2026-12-19T10:00:00.000Z');
  assertStringIncludes(q.videos, 'is_published=eq.true');
  assertStringIncludes(q.videos, 'published_at=lte.2026-12-19T10%3A00%3A00.000Z');
  assertStringIncludes(q.videos, 'is_placeholder=is.false');
  assertStringIncludes(q.events, 'status=neq.draft');
  assertStringIncludes(q.events, 'is_placeholder=is.false');
  assert(!/select=\*/.test(q.videos + q.events), 'only named public columns are selected');
});

Deno.test('sameSecret matches only the identical value', () => {
  assert(sameSecret('abc123', 'abc123'));
  for (const [a, b] of [['abc123', 'abc124'], ['abc', 'abc123'], ['', 'abc'], ['abc', '']]) assert(!sameSecret(a!, b!), `${a} vs ${b}`);
});
