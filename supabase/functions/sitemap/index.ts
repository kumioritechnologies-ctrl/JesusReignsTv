// sitemap — sitemap.xml that is always current: the static public pages plus every published video
// and event, read at request time.
//
// PUBLIC DATA ONLY. The function reads through the REST API with the public anon key, never the
// service role key, so row-level security limits it to exactly what any visitor can already see.
// verify_jwt is off (supabase/config.toml) because search engines and the website host's proxy
// send no token; there is nothing here to protect.
//
// Serving it at /sitemap.xml on the website: add the proxy line from docs/DEPLOYMENT.md to
// public/_redirects. Without that line the build-time file (scripts/generate-sitemap.mjs) is
// served instead, so the site always has a sitemap.
//
// Caching: one hour for browsers and CDNs, and the built XML is reused inside a running instance
// for ten minutes, so a crawler (or anyone else) cannot make every request hit the database.
// A caller holding the service role key may send `x-sitemap-refresh: 1` to rebuild at once (used by
// the end-to-end test, and available to a scheduled job); nobody else can skip the reuse.
// On any failure the answer is 503 with no caching, never a partial sitemap.
import { requireEnv } from '../_shared/http.ts';
import { buildSitemap, contentQueries, type EventEntry, sameSecret, siteOrigin, type VideoEntry } from './build.ts';

const PAGE_SIZE = 1000; // PostgREST max-rows default
const MAX_ROWS = 40_000; // a sitemap file may hold 50 000 URLs; stay well inside it
const REUSE_MS = 10 * 60_000;
const CACHE_CONTROL = 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400';

let cached: { xml: string; at: number } | null = null;

async function fetchAll<T>(table: string, query: string): Promise<T[]> {
  const base = requireEnv('SUPABASE_URL').replace(/\/+$/, '');
  const anonKey = requireEnv('SUPABASE_ANON_KEY');
  const rows: T[] = [];
  for (let offset = 0; offset < MAX_ROWS; offset += PAGE_SIZE) {
    const res = await fetch(`${base}/rest/v1/${table}?${query}&limit=${PAGE_SIZE}&offset=${offset}`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`GET ${table} failed: HTTP ${res.status}`);
    const page = (await res.json()) as T[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return rows;
}

/** True only for a request that carries the service role key and asks for a rebuild. */
function mayForceRefresh(req: Request): boolean {
  if (req.headers.get('x-sitemap-refresh') !== '1') return false;
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  return serviceKey.length > 0 && sameSecret(token, serviceKey);
}

async function currentSitemap(force: boolean): Promise<string> {
  if (!force && cached && Date.now() - cached.at < REUSE_MS) return cached.xml;
  const origin = siteOrigin(Deno.env.get('SITE_URL'));
  const q = contentQueries(new Date().toISOString());
  const [videos, events] = await Promise.all([fetchAll<VideoEntry>('videos', q.videos), fetchAll<EventEntry>('events', q.events)]);
  const xml = buildSitemap(origin, { videos, events });
  cached = { xml, at: Date.now() };
  return xml;
}

Deno.serve(async (req) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return new Response('Use GET.', { status: 405, headers: { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' } });
  }
  try {
    const xml = await currentSitemap(mayForceRefresh(req));
    return new Response(req.method === 'HEAD' ? null : xml, {
      status: 200,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': CACHE_CONTROL,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    const ref = crypto.randomUUID().slice(0, 8);
    console.error(`[sitemap ${ref}]`, err);
    return new Response(`The sitemap is not available right now (ref ${ref}).`, {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '300' },
    });
  }
});
