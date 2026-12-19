#!/usr/bin/env node
// End-to-end smoke test of the local Supabase-compatible stack, using the real
// supabase-js client against the gateway (http://127.0.0.1:54321).
// Creates its own temporary table / bucket / edge function / user and removes
// them afterwards. Run:  node dev/smoke.mjs   (stack must be up: dev/up.sh)
import { createClient } from '@supabase/supabase-js';
import pg from 'pg';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const devDir = dirname(fileURLToPath(import.meta.url));
const rootDir = join(devDir, '..');
const env = Object.fromEntries(
  (await readFile(join(devDir, '.env.local-stack'), 'utf8'))
    .split('\n')
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
);
const URL_ = env.SUPABASE_URL;
const MAILPIT = env.MAILPIT_URL;
const SITE = 'http://127.0.0.1:5173';
const rand = Math.random().toString(36).slice(2, 8);
const email = `smoke-${rand}@example.com`;
const password = `Sm0ke-pass-${rand}`;
const table = `_smoke_notes_${rand}`;
const bucket = `smoke-${rand}`;
const fnName = `smoke-fn-${rand}`;
const fnDir = join(rootDir, '.local', 'functions-scratch', fnName);

const opts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const anon = createClient(URL_, env.SUPABASE_ANON_KEY, opts); // used for auth flows (holds a session after sign-in)
const anonOnly = createClient(URL_, env.SUPABASE_ANON_KEY, opts); // never signs in: pure anon role
const admin = createClient(URL_, env.SUPABASE_SERVICE_ROLE_KEY, opts);
const db = new pg.Client({ connectionString: env.SUPABASE_DB_URL });

let passed = 0;
const step = async (name, fn) => {
  const t = Date.now();
  try {
    await fn();
    passed++;
    console.log(`  ok   ${name} (${Date.now() - t}ms)`);
  } catch (e) {
    console.log(`  FAIL ${name}\n       ${e?.stack ?? e}`);
    throw e;
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForEmail(addr, predicate, timeoutMs = 15000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const q = encodeURIComponent(`to:"${addr}"`);
    const list = await (await fetch(`${MAILPIT}/api/v1/search?query=${q}&limit=20`)).json();
    for (const m of list.messages ?? []) {
      const full = await (await fetch(`${MAILPIT}/api/v1/message/${m.ID}`)).json();
      if (predicate(full)) return full;
    }
    await sleep(250);
  }
  throw new Error(`no matching email for ${addr} within ${timeoutMs}ms`);
}
const verifyLink = (msg) => {
  const hrefs = [...(msg.HTML ?? '').matchAll(/href="([^"]+)"/g)].map((m) => m[1].replaceAll('&amp;', '&'));
  const link = hrefs.find((h) => h.includes('/auth/v1/verify'));
  if (!link) throw new Error(`no /auth/v1/verify link in email: ${hrefs.join(', ')}`);
  return link;
};

let userId;
let session;
let userClient;

console.log(`smoke test against ${URL_} (user ${email})`);
await db.connect();
try {
  await step('setup: temp table with RLS + public bucket + storage policy + edge function', async () => {
    await db.query(`
      create table public.${table} (
        id bigint generated always as identity primary key,
        user_id uuid not null default auth.uid(),
        body text not null
      );
      alter table public.${table} enable row level security;
      create policy "own rows read"   on public.${table} for select to authenticated using (user_id = auth.uid());
      create policy "own rows insert" on public.${table} for insert to authenticated with check (user_id = auth.uid());
      insert into storage.buckets (id, name, public) values ('${bucket}', '${bucket}', true);
      create policy "smoke ${rand} upload own folder" on storage.objects for insert to authenticated
        with check (bucket_id = '${bucket}' and (storage.foldername(name))[1] = auth.uid()::text);
      create policy "smoke ${rand} read" on storage.objects for select to authenticated
        using (bucket_id = '${bucket}');
    `);
    await mkdir(fnDir, { recursive: true });
    await writeFile(
      join(fnDir, 'index.ts'),
      `import { createClient } from "npm:@supabase/supabase-js@2";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer /i, "");
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  const { data: { user }, error } = await admin.auth.getUser(jwt);
  if (error || !user) return new Response(JSON.stringify({ error: error?.message ?? "no user" }), { status: 401, headers: { ...cors, "content-type": "application/json" } });
  const { data: full, error: e2 } = await admin.auth.admin.getUserById(user.id);
  const { count } = await admin.from("${table}").select("*", { count: "exact", head: true });
  const body = await req.json().catch(() => null);
  return Response.json({ id: full?.user?.id, email: full?.user?.email, adminError: e2?.message ?? null,
    allRowsVisibleToServiceRole: count, echo: body, path: new URL(req.url).pathname,
    hasAnonKey: !!Deno.env.get("SUPABASE_ANON_KEY") }, { headers: cors });
});
`,
    );
    // PostgREST reloads its schema cache via the DDL event trigger; wait for it.
    for (let i = 0; i < 40; i++) {
      const { error } = await admin.from(table).select('id').limit(1);
      if (!error) return;
      await sleep(250);
    }
    throw new Error('PostgREST never saw the temp table');
  });

  await step('sign up requires email confirmation (no session returned)', async () => {
    const { data, error } = await anon.auth.signUp({ email, password, options: { emailRedirectTo: `${SITE}/auth/callback` } });
    assert.equal(error, null, error?.message);
    assert.ok(data.user?.id, 'user id returned');
    assert.equal(data.session, null, 'no session before confirmation');
    userId = data.user.id;
  });

  await step('sign in BEFORE confirming is rejected', async () => {
    const { data, error } = await anon.auth.signInWithPassword({ email, password });
    assert.ok(error, 'expected an error');
    assert.equal(data.session, null);
    assert.match(error.code ?? error.message, /email_not_confirmed|Email not confirmed/i);
  });

  await step('confirmation email arrives in Mailpit; token-hash link confirms the account', async () => {
    const msg = await waitForEmail(email, (m) => /confirm/i.test(m.Subject));
    const hrefs = [...(msg.HTML ?? '').matchAll(/href="([^"]+)"/g)].map((m) => m[1].replaceAll('&amp;', '&'));
    // Branded templates link to the site with a one-time token hash, which the page spends with verifyOtp.
    const link = hrefs.find((h) => h.includes('token_hash='));
    assert.ok(link, `no token_hash link in email: ${hrefs.join(', ')}`);
    assert.ok(link.startsWith(`${SITE}/auth/confirm?`), link);
    const u = new URL(link);
    const { data, error } = await anon.auth.verifyOtp({
      token_hash: u.searchParams.get('token_hash'),
      type: u.searchParams.get('type'),
    });
    assert.equal(error, null, error?.message);
    assert.ok(data.session?.access_token);
  });

  await step('sign in after confirming works', async () => {
    const { data, error } = await anon.auth.signInWithPassword({ email, password });
    assert.equal(error, null, error?.message);
    assert.ok(data.session?.access_token);
    session = data.session;
    userClient = createClient(URL_, env.SUPABASE_ANON_KEY, {
      ...opts,
      global: { headers: { Authorization: `Bearer ${session.access_token}` } },
    });
  });

  await step('RLS via /rest/v1: anon blocked, user sees only own row', async () => {
    const other = '00000000-0000-4000-8000-000000000001';
    await db.query(`insert into public.${table} (user_id, body) values ($1, 'someone else')`, [other]);
    const ins = await userClient.from(table).insert({ body: 'mine' }).select().single();
    assert.equal(ins.error, null, ins.error?.message);
    assert.equal(ins.data.user_id, userId);

    const mine = await userClient.from(table).select('*');
    assert.equal(mine.error, null, mine.error?.message);
    assert.deepEqual(mine.data.map((r) => r.body), ['mine']);

    const anonRead = await anonOnly.from(table).select('*');
    assert.equal(anonRead.error, null);
    assert.equal(anonRead.data.length, 0, 'anon must see no rows');
    const anonWrite = await anonOnly.from(table).insert({ body: 'x', user_id: other });
    assert.ok(anonWrite.error, 'anon insert must fail');
    assert.equal(anonWrite.error.code, '42501');

    const all = await admin.from(table).select('*');
    assert.equal(all.data.length, 2, 'service_role bypasses RLS');

    const noKey = await fetch(`${URL_}/rest/v1/${table}`);
    assert.equal(noKey.status, 401, 'requests without apikey are rejected by the gateway');
  });

  await step('edge function: CORS preflight, JWT required, invoke with user JWT, service key works inside', async () => {
    const pre = await fetch(`${URL_}/functions/v1/${fnName}`, {
      method: 'OPTIONS',
      headers: { Origin: SITE, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type' },
    });
    assert.equal(pre.status, 200);
    assert.equal(pre.headers.get('access-control-allow-origin'), '*');
    const noAuth = await fetch(`${URL_}/functions/v1/${fnName}`, { method: 'POST' });
    assert.equal(noAuth.status, 401, 'verify_jwt rejects missing Authorization');
    const bad = await fetch(`${URL_}/functions/v1/${fnName}`, { method: 'POST', headers: { Authorization: 'Bearer nope' } });
    assert.equal(bad.status, 401);

    const { data, error } = await userClient.functions.invoke(fnName, { body: { hello: 'world' } });
    assert.equal(error, null, error?.message);
    assert.equal(data.id, userId);
    assert.equal(data.email, email);
    assert.equal(data.adminError, null);
    assert.equal(data.allRowsVisibleToServiceRole, 2);
    assert.deepEqual(data.echo, { hello: 'world' });
    assert.equal(data.path, `/${fnName}`);
    assert.equal(data.hasAnonKey, true);
    const missing = await userClient.functions.invoke(`does-not-exist-${rand}`);
    assert.equal(missing.error?.context?.status, 404);
  });

  await step('storage: authenticated upload, public URL fetch, RLS on storage.objects', async () => {
    const path = `${userId}/hello.txt`;
    const content = `hello from ${rand}`;
    const up = await userClient.storage.from(bucket).upload(path, new Blob([content], { type: 'text/plain' }));
    assert.equal(up.error, null, up.error?.message);
    assert.equal(up.data.path, path);

    const { data: pub } = userClient.storage.from(bucket).getPublicUrl(path);
    assert.equal(pub.publicUrl, `${URL_}/storage/v1/object/public/${bucket}/${path}`);
    const res = await fetch(pub.publicUrl);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'text/plain');
    assert.equal(await res.text(), content);
    const ranged = await fetch(pub.publicUrl, { headers: { Range: 'bytes=0-4' } });
    assert.equal(ranged.status, 206);
    assert.equal(await ranged.text(), 'hello');

    const dup = await userClient.storage.from(bucket).upload(path, new Blob(['again']));
    assert.ok(dup.error, 'duplicate upload without upsert must fail');
    const wrongFolder = await userClient.storage.from(bucket).upload(`someone-else/x.txt`, new Blob(['x']));
    assert.ok(wrongFolder.error, 'RLS must block upload outside own folder');
    const anonUp = await anonOnly.storage.from(bucket).upload(`${userId}/anon.txt`, new Blob(['x']));
    assert.ok(anonUp.error, 'anon upload must be blocked by RLS');

    const dl = await userClient.storage.from(bucket).download(path);
    assert.equal(dl.error, null, dl.error?.message);
    assert.equal(await dl.data.text(), content);
    const signed = await userClient.storage.from(bucket).createSignedUrl(path, 60);
    assert.equal(signed.error, null, signed.error?.message);
    assert.equal(await (await fetch(signed.data.signedUrl)).text(), content);
    const listed = await userClient.storage.from(bucket).list(userId);
    assert.deepEqual(listed.data.map((o) => o.name), ['hello.txt']);
  });

  await step('password recovery email arrives and its token-hash link signs the user in for recovery', async () => {
    const { error } = await anon.auth.resetPasswordForEmail(email, { redirectTo: `${SITE}/reset-password` });
    assert.equal(error, null, error?.message);
    const msg = await waitForEmail(email, (m) => /reset/i.test(m.Subject));
    const hrefs = [...(msg.HTML ?? '').matchAll(/href="([^"]+)"/g)].map((m) => m[1].replaceAll('&amp;', '&'));
    const link = hrefs.find((h) => h.includes('token_hash='));
    assert.ok(link?.startsWith(`${SITE}/reset-password?`), `no reset link: ${hrefs.join(', ')}`);
    const u = new URL(link);
    assert.equal(u.searchParams.get('type'), 'recovery');
    const { data, error: vErr } = await anon.auth.verifyOtp({ token_hash: u.searchParams.get('token_hash'), type: 'recovery' });
    assert.equal(vErr, null, vErr?.message);
    assert.ok(data.session?.access_token);
  });
} finally {
  // cleanup (best effort)
  await db.query(`drop table if exists public.${table}`).catch(() => {});
  if (userId) {
    await admin.storage.from(bucket).remove([`${userId}/hello.txt`]).catch(() => {});
    await admin.auth.admin.deleteUser(userId).catch(() => {});
  }
  await db.query(`delete from storage.objects where bucket_id = $1`, [bucket]).catch(() => {});
  await db.query(`delete from storage.buckets where id = $1`, [bucket]).catch(() => {});
  await db.query(`drop policy if exists "smoke ${rand} upload own folder" on storage.objects`).catch(() => {});
  await db.query(`drop policy if exists "smoke ${rand} read" on storage.objects`).catch(() => {});
  await rm(join(rootDir, '.local', 'storage', bucket), { recursive: true, force: true });
  await rm(fnDir, { recursive: true, force: true });
  await db.end();
}
console.log(`\nSMOKE PASSED (${passed} steps)`);
