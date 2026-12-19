// Builds sitemap.xml. Pure: no network, no environment. The same rules as scripts/generate-sitemap.mjs
// (the build-time fallback); sitemap/build_test.ts fails if the two ever produce different XML.

export interface StaticRoute {
  path: string;
  changefreq: string;
  priority: string;
}

/**
 * Public, indexable pages, in the order of the route table (src/app/routes.tsx). Private areas are excluded,
 * and so are sign-up/sign-in pages, which render `noindex`.
 */
export const STATIC_ROUTES: readonly StaticRoute[] = [
  { path: '/', changefreq: 'daily', priority: '1.0' },
  { path: '/watch', changefreq: 'daily', priority: '0.9' },
  { path: '/about', changefreq: 'monthly', priority: '0.8' },
  { path: '/founder', changefreq: 'monthly', priority: '0.8' },
  { path: '/events', changefreq: 'weekly', priority: '0.8' },
  { path: '/membership', changefreq: 'monthly', priority: '0.7' },
  { path: '/partner', changefreq: 'monthly', priority: '0.7' },
  { path: '/give', changefreq: 'monthly', priority: '0.6' },
  { path: '/prayer', changefreq: 'monthly', priority: '0.7' },
  { path: '/testimonies', changefreq: 'weekly', priority: '0.6' },
  { path: '/testimonies/share', changefreq: 'yearly', priority: '0.4' },
  { path: '/contact', changefreq: 'yearly', priority: '0.5' },
  { path: '/privacy', changefreq: 'yearly', priority: '0.2' },
  { path: '/terms', changefreq: 'yearly', priority: '0.2' },
  { path: '/donation-policy', changefreq: 'yearly', priority: '0.2' },
];

export interface VideoEntry {
  slug: string;
  updated_at?: string | null;
  published_at?: string | null;
}

export interface EventEntry {
  slug: string;
  updated_at?: string | null;
}

const XML_ESCAPES: Record<string, string> = { '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' };

export function escapeXml(s: unknown): string {
  return String(s).replace(/[<>&'"]/g, (c) => XML_ESCAPES[c] ?? c);
}

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function day(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

/** The public origin for every <loc>. Must be https:// (http:// only for localhost); no path, query or credentials. */
export function siteOrigin(raw: string | undefined): string {
  const value = (raw ?? '').trim();
  if (!value) throw new Error('SITE_URL is not set');
  const url = new URL(value);
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    throw new Error('SITE_URL must be an https:// origin (http:// is allowed only for localhost)');
  }
  if (url.username || url.password) throw new Error('SITE_URL must not contain credentials');
  return url.origin;
}

export function buildSitemap(siteUrl: string, content: { videos?: VideoEntry[]; events?: EventEntry[] } = {}): string {
  const base = siteUrl.replace(/\/+$/, '');
  const { videos = [], events = [] } = content;
  const entries: { loc: string; lastmod?: string | null; changefreq: string; priority: string }[] = [
    ...STATIC_ROUTES.map((r) => ({ loc: `${base}${r.path === '/' ? '/' : r.path}`, changefreq: r.changefreq, priority: r.priority })),
    ...videos
      .filter((v) => typeof v.slug === 'string' && SLUG.test(v.slug))
      .map((v) => ({ loc: `${base}/watch/${v.slug}`, lastmod: day(v.updated_at ?? v.published_at), changefreq: 'monthly', priority: '0.7' })),
    ...events
      .filter((e) => typeof e.slug === 'string' && SLUG.test(e.slug))
      .map((e) => ({ loc: `${base}/events/${e.slug}`, lastmod: day(e.updated_at), changefreq: 'weekly', priority: '0.6' })),
  ];
  const body = entries
    .map((e) =>
      [
        '  <url>',
        `    <loc>${escapeXml(e.loc)}</loc>`,
        e.lastmod ? `    <lastmod>${e.lastmod}</lastmod>` : null,
        `    <changefreq>${e.changefreq}</changefreq>`,
        `    <priority>${e.priority}</priority>`,
        '  </url>',
      ]
        .filter(Boolean)
        .join('\n'),
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

/** PostgREST queries for what any visitor can see: published, already live, real (not seeded placeholder) content. */
export function contentQueries(nowIso: string): { videos: string; events: string } {
  return {
    videos: `select=slug,updated_at,published_at&is_published=eq.true&published_at=lte.${encodeURIComponent(nowIso)}&is_placeholder=is.false&order=published_at.desc`,
    events: 'select=slug,updated_at&status=neq.draft&is_placeholder=is.false&order=starts_at.desc',
  };
}

/** Compare two secrets without stopping at the first different character. */
export function sameSecret(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}
