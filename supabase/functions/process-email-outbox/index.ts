// process-email-outbox — drains public.email_outbox and delivers each email.
//
//   POST /process-email-outbox              (scheduler; header `x-cron-secret: <CRON_SECRET>`)
//        -> { ok: true, summary: { batches, claimed, sent, retried, failed, cancelled, unrecorded, unresolved, durationMs } }
//   POST /process-email-outbox/unsubscribe?token=<uuid>   (RFC 8058 one-click unsubscribe, sent by mail providers)
//   GET  /process-email-outbox/unsubscribe?token=<uuid>   -> 303 to the site's /newsletter/unsubscribe page
//
// verify_jwt = false (supabase/config.toml): the scheduler authenticates with CRON_SECRET, compared in
// constant time. See docs/EMAILS.md for configuration, scheduling and the delivery guarantees.

import { adminClient } from '../_shared/auth.ts';
import { handle, HttpError, json, requireEnv } from '../_shared/http.ts';
import { loadEmailConfig } from '../_shared/email/config.ts';
import { createProvider } from '../_shared/email/provider.ts';
import { databaseStore } from './store.ts';
import { processOutbox } from './worker.ts';
import { secretsMatch } from './secret.ts';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MIN_SECRET_LENGTH = 32;

async function requireCronSecret(req: Request): Promise<void> {
  const expected = requireEnv('CRON_SECRET');
  if (expected.length < MIN_SECRET_LENGTH) throw new Error(`CRON_SECRET must be at least ${MIN_SECRET_LENGTH} characters`);
  const given = req.headers.get('x-cron-secret') ?? '';
  if (!(await secretsMatch(given, expected))) throw new HttpError(401, 'Not authorised.', 'unauthorised');
}

async function runWorker(req: Request): Promise<Response> {
  if (req.method !== 'POST') throw new HttpError(405, 'Use POST.', 'method_not_allowed');
  await requireCronSecret(req);

  const cfg = loadEmailConfig();
  const provider = createProvider(cfg);
  try {
    const summary = await processOutbox(databaseStore(adminClient()), provider, {
      siteUrl: cfg.siteUrl,
      oneClickUnsubscribeBase: cfg.oneClickUnsubscribeBase,
      messageIdDomain: cfg.messageIdDomain,
      batchSize: cfg.batchSize,
      timeBudgetMs: cfg.timeBudgetMs,
      sendTimeoutMs: cfg.sendTimeoutMs,
      concurrency: cfg.concurrency,
    });
    if (summary.claimed > 0) console.log(JSON.stringify({ level: 'info', msg: 'outbox run', ...summary }));
    return json(req, { ok: true, summary });
  } finally {
    await provider.close();
  }
}

async function unsubscribe(req: Request, url: URL): Promise<Response> {
  const token = url.searchParams.get('token') ?? '';
  if (req.method === 'GET') {
    // A person (or a client) opening the List-Unsubscribe URL: show the site's confirmation page.
    const site = new URL('/newsletter/unsubscribe', requireEnv('SITE_URL'));
    if (UUID_RE.test(token)) site.searchParams.set('token', token);
    return new Response(null, { status: 303, headers: { Location: site.toString(), 'Cache-Control': 'no-store' } });
  }
  if (req.method !== 'POST') throw new HttpError(405, 'Use POST.', 'method_not_allowed');
  if (!UUID_RE.test(token)) throw new HttpError(400, 'This unsubscribe link is not valid.', 'invalid_token');
  const { error } = await adminClient().rpc('unsubscribe_newsletter', { token });
  if (error) throw error;
  // Same answer whether or not the token matched a subscriber: reveals nothing.
  return json(req, { ok: true, message: 'You have been unsubscribed.' });
}

Deno.serve(
  handle(async (req) => {
    const url = new URL(req.url);
    const sub = url.pathname.replace(/^\/(functions\/v1\/)?process-email-outbox/, '').replace(/\/+$/, '');
    if (sub === '') return await runWorker(req);
    if (sub === '/unsubscribe') return await unsubscribe(req, url);
    throw new HttpError(404, 'Not found.', 'not_found');
  }),
);
