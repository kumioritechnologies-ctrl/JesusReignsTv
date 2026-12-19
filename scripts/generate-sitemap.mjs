#!/usr/bin/env node
/**
 * Builds public/sitemap.xml from the public routes plus every published video and event,
 * read through the Supabase REST API with the public anon key (row-level security limits it
 * to what any visitor can see). It also writes the matching "Sitemap:" line into
 * public/robots.txt. Run it before `vite build` so both files ship in dist/.
 *
 *   SITE_URL=https://www.example.org node scripts/generate-sitemap.mjs
 *
 * Environment (process env first, then .env.production.local, .env.production, .env.local, .env):
 *   SITE_URL or VITE_SITE_URL                   required, the public address, e.g. https://jesusreigns.tv
 *   SUPABASE_URL or VITE_SUPABASE_URL           required
 *   SUPABASE_ANON_KEY or VITE_SUPABASE_ANON_KEY required (the public anon key, never the service key)
 *
 * Options: --out <file> (default public/sitemap.xml), --dry-run (print, write nothing).
 * Exits non-zero, writing nothing, if any request fails, so a deploy never ships a partial sitemap.
 */
import { existsSync, readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Public, indexable pages, in the order of the route table (src/app/routes.tsx). Private areas are excluded, and so
 * are sign-up/sign-in pages, which render `noindex` (audit finding ux-a11y-perf-13: /join was listed but noindex).
 */
export const STATIC_ROUTES = [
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

function loadEnvFiles() {
  const env = {};
  // Lowest precedence first; later files override earlier ones; process.env overrides all.
  for (const name of ['.env', '.env.local', '.env.production', '.env.production.local']) {
    const file = resolve(root, name);
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      let v = m[2];
      if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1);
      else v = v.replace(/\s+#.*$/, '');
      env[m[1]] = v;
    }
  }
  return { ...env, ...process.env };
}

export function escapeXml(s) {
  return String(s).replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]);
}

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function buildSitemap(siteUrl, { videos = [], events = [] } = {}) {
  const base = siteUrl.replace(/\/+$/, '');
  const day = (iso) => (iso ? new Date(iso).toISOString().slice(0, 10) : null);
  const entries = [
    ...STATIC_ROUTES.map((r) => ({ loc: `${base}${r.path === '/' ? '/' : r.path}`, changefreq: r.changefreq, priority: r.priority })),
    ...videos
      .filter((v) => SLUG.test(v.slug))
      .map((v) => ({ loc: `${base}/watch/${v.slug}`, lastmod: day(v.updated_at ?? v.published_at), changefreq: 'monthly', priority: '0.7' })),
    ...events
      .filter((e) => SLUG.test(e.slug))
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

/** Replace (or add) the Sitemap: line in robots.txt, keeping everything else. */
export function withSitemapLine(robots, sitemapUrl) {
  const kept = robots.split(/\r?\n/).filter((l) => !/^\s*sitemap\s*:/i.test(l));
  while (kept.length && kept[kept.length - 1].trim() === '') kept.pop();
  return `${kept.join('\n')}\nSitemap: ${sitemapUrl}\n`;
}

async function fetchAll(supabaseUrl, anonKey, table, query) {
  const rows = [];
  const pageSize = 1000; // PostgREST max-rows default
  for (let offset = 0; ; offset += pageSize) {
    const url = `${supabaseUrl.replace(/\/+$/, '')}/rest/v1/${table}?${query}&limit=${pageSize}&offset=${offset}`;
    const res = await fetch(url, { headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, Accept: 'application/json' } });
    if (!res.ok) throw new Error(`GET ${table} failed: HTTP ${res.status} ${await res.text()}`);
    const page = await res.json();
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const outIdx = args.indexOf('--out');
  const out = resolve(root, outIdx >= 0 && args[outIdx + 1] ? args[outIdx + 1] : 'public/sitemap.xml');

  const env = loadEnvFiles();
  const siteUrl = env.SITE_URL || env.VITE_SITE_URL;
  const supabaseUrl = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
  const anonKey = env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY;
  const missing = [!siteUrl && 'SITE_URL (or VITE_SITE_URL)', !supabaseUrl && 'SUPABASE_URL (or VITE_SUPABASE_URL)', !anonKey && 'SUPABASE_ANON_KEY (or VITE_SUPABASE_ANON_KEY)'].filter(Boolean);
  if (missing.length) throw new Error(`Missing environment: ${missing.join(', ')}`);
  if (!/^https?:\/\/[^/]+/.test(siteUrl)) throw new Error(`SITE_URL must be an absolute URL, got "${siteUrl}"`);

  const now = new Date().toISOString();
  // Published, already-live, real content only: seeded [Placeholder] rows are not for search engines.
  const [videos, events] = await Promise.all([
    fetchAll(supabaseUrl, anonKey, 'videos', `select=slug,updated_at,published_at&is_published=eq.true&published_at=lte.${encodeURIComponent(now)}&is_placeholder=is.false&order=published_at.desc`),
    fetchAll(supabaseUrl, anonKey, 'events', 'select=slug,updated_at&status=neq.draft&is_placeholder=is.false&order=starts_at.desc'),
  ]);

  const xml = buildSitemap(siteUrl, { videos, events });
  const sitemapUrl = `${siteUrl.replace(/\/+$/, '')}/sitemap.xml`;
  const robotsPath = resolve(root, 'public/robots.txt');
  const robots = withSitemapLine(existsSync(robotsPath) ? readFileSync(robotsPath, 'utf8') : 'User-agent: *\nAllow: /\n', sitemapUrl);

  if (dryRun) {
    process.stdout.write(xml);
    process.stdout.write(`\n--- robots.txt ---\n${robots}`);
    return;
  }
  await writeFile(out, xml);
  await writeFile(robotsPath, robots);
  console.log(`sitemap: ${STATIC_ROUTES.length} pages, ${videos.length} videos, ${events.length} events -> ${out}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`generate-sitemap: ${err.message}`);
    process.exit(1);
  });
}
