#!/usr/bin/env node
// Local API gateway: the http://127.0.0.1:54321 "project URL".
// Plays the role Kong plays in a Supabase project:
//   /auth/v1/*       -> GoTrue      (127.0.0.1:GOTRUE_PORT)
//   /rest/v1/*       -> PostgREST   (127.0.0.1:POSTGREST_PORT)
//   /functions/v1/*  -> Deno router (127.0.0.1:FUNCTIONS_PORT)
//   /storage/v1/*    -> small in-process Storage API shim (./storage.mjs)
// Like Kong it: checks the `apikey` (anon or service_role key), copies the apikey
// into Authorization when no Authorization header is sent, and answers CORS for
// auth/rest/storage. Functions do their own CORS (as on hosted Supabase).
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createStorageHandler } from './storage.mjs';

const env = process.env;
const PORT = Number(env.GATEWAY_PORT ?? 54321);
const UPSTREAM = {
  auth: Number(env.GOTRUE_PORT ?? 54331),
  rest: Number(env.POSTGREST_PORT ?? 54332),
  functions: Number(env.FUNCTIONS_PORT ?? 54333),
};
const ANON = env.SUPABASE_ANON_KEY;
const SERVICE = env.SUPABASE_SERVICE_ROLE_KEY;
if (!ANON || !SERVICE || !env.JWT_SECRET) {
  console.error('[gateway] SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY / JWT_SECRET must be set');
  process.exit(1);
}

const storage = createStorageHandler({
  jwtSecret: env.JWT_SECRET,
  dbUrl: env.STORAGE_DB_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres',
  root: env.STORAGE_DIR,
  publicUrl: env.SUPABASE_URL ?? `http://127.0.0.1:${PORT}`,
  maxUploadBytes: Number(env.STORAGE_MAX_UPLOAD_BYTES ?? 50 * 1024 * 1024),
});

// Auth endpoints reachable without an apikey (links clicked in emails, OAuth
// redirects) - same list as the Supabase CLI's "auth-v1-open" Kong routes.
const AUTH_OPEN = [/^\/verify/, /^\/callback/, /^\/authorize/, /^\/\.well-known\/jwks\.json/];

function corsHeaders(req) {
  return {
    'access-control-allow-origin': req.headers.origin ?? '*',
    'access-control-allow-credentials': 'true',
    'access-control-allow-methods': 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    'access-control-allow-headers':
      req.headers['access-control-request-headers'] ??
      'authorization,x-client-info,apikey,content-type,prefer,range,accept-profile,content-profile,x-upsert,cache-control',
    'access-control-expose-headers': 'content-range,content-location,content-length,x-supabase-api-version,range',
    'access-control-max-age': '3600',
    vary: 'Origin',
  };
}

function send(res, status, body, extra = {}) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json', ...extra });
  res.end(text);
}

function getApiKey(req, url) {
  return req.headers.apikey ?? url.searchParams.get('apikey') ?? null;
}

function proxy(req, res, port, path, { cors, headers }) {
  const upstream = http.request(
    { host: '127.0.0.1', port, method: req.method, path, headers },
    (up) => {
      const h = { ...up.headers };
      if (cors) {
        for (const k of Object.keys(h)) if (k.startsWith('access-control-')) delete h[k];
        Object.assign(h, corsHeaders(req));
      }
      res.writeHead(up.statusCode ?? 502, h);
      up.pipe(res);
    },
  );
  upstream.on('error', (e) => {
    if (!res.headersSent) send(res, 502, { message: `upstream unavailable: ${e.code ?? e.message}` }, cors ? corsHeaders(req) : {});
    else res.destroy();
  });
  req.pipe(upstream);
}

const server = http.createServer(async (req, res) => {
  const started = Date.now();
  res.on('finish', () => {
    if (env.GATEWAY_QUIET !== '1') console.log(`${new Date().toISOString()} ${req.method} ${req.url.split('?')[0]} ${res.statusCode} ${Date.now() - started}ms`);
  });
  try {
    const url = new URL(req.url, `http://${req.headers.host ?? '127.0.0.1'}`);
    const m = url.pathname.match(/^\/(auth|rest|storage|functions)\/v1(\/.*)?$/);
    if (!m) {
      // Custom GoTrue email templates (supabase/templates/<type>.html), fetched by GoTrue.
      const t = url.pathname.match(/^\/__local\/templates\/([a-z_]+\.html)$/);
      if (t && env.TEMPLATES_DIR) {
        try {
          const html = await readFile(join(env.TEMPLATES_DIR, t[1]), 'utf8');
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
          return res.end(html);
        } catch {
          return send(res, 404, { message: 'template not found' });
        }
      }
      if (url.pathname === '/' || url.pathname === '/health') return send(res, 200, { ok: true, service: 'jrtv-local-gateway' });
      return send(res, 404, { message: 'no Route matched with those values' });
    }
    const [, svc, rest = '/'] = m;
    const subPath = rest + url.search;
    const headers = { ...req.headers, 'x-forwarded-host': req.headers.host ?? '', 'x-forwarded-proto': 'http', 'x-forwarded-prefix': `/${svc}/v1` };
    delete headers.host;

    if (svc === 'functions') {
      // No apikey check, no CORS handling: the function / router does that.
      return proxy(req, res, UPSTREAM.functions, subPath, { cors: false, headers });
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(200, { ...corsHeaders(req), 'content-length': '0' });
      return res.end();
    }

    const isOpen =
      (svc === 'auth' && AUTH_OPEN.some((r) => r.test(rest))) ||
      (svc === 'storage' && /^\/object\/(public|sign)\//.test(rest) && (req.method === 'GET' || req.method === 'HEAD'));
    const key = getApiKey(req, url);
    if (!isOpen) {
      if (!key) {
        return send(res, 401, { message: 'No API key found in request', hint: 'No `apikey` request header or url param was found.' }, corsHeaders(req));
      }
      if (key !== ANON && key !== SERVICE) {
        return send(res, 401, { message: 'Invalid API key', hint: 'Double check your Supabase `anon` or `service_role` API key.' }, corsHeaders(req));
      }
    }
    if (key && !headers.authorization && (svc === 'rest' || svc === 'storage')) headers.authorization = `Bearer ${key}`;

    if (svc === 'storage') {
      const out = await storage(req, rest, url, headers.authorization);
      const h = { ...out.headers, ...corsHeaders(req) };
      res.writeHead(out.status, h);
      if (out.stream) out.stream.pipe(res);
      else res.end(out.body);
      return;
    }
    return proxy(req, res, UPSTREAM[svc], subPath, { cors: true, headers });
  } catch (e) {
    console.error('[gateway] error', e);
    if (!res.headersSent) send(res, 500, { message: 'gateway error', error: String(e?.message ?? e) });
    else res.destroy();
  }
});

server.listen(PORT, '127.0.0.1', () => console.log(`[gateway] listening on http://127.0.0.1:${PORT}`));
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => server.close(() => process.exit(0)) && setTimeout(() => process.exit(0), 1000).unref());
