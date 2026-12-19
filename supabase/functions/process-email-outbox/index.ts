// process-email-outbox — drains public.email_outbox and delivers each email.
//
//   POST /process-email-outbox              (scheduler; header `x-cron-secret: <CRON_SECRET>`)
//        -> { ok: true, summary: { batches, claimed, sent, retried, failed, cancelled, unrecorded, unresolved, durationMs } }
//        Before sending, it also queues the next batches of any ministry update still being queued.
//   POST /process-email-outbox/maintenance  (scheduler, daily; same header)
//        -> { ok: true, summary: { retentionDays, outboxDeleted, pendingDays, unconfirmedDeleted, more } }
//   POST /process-email-outbox/unsubscribe?token=<uuid>[&list=ministry|events|partners]
//        (RFC 8058 one-click unsubscribe, sent by mail providers)
//   GET  /process-email-outbox/unsubscribe?token=<uuid>[&list=...]  -> 303 to the site's /newsletter/unsubscribe page
//
// verify_jwt = false (supabase/config.toml): the scheduler authenticates with CRON_SECRET, compared in
// constant time. See docs/EMAILS.md for configuration, scheduling and the delivery guarantees.

import { adminClient } from '../_shared/auth.ts';
import { handle, HttpError, json, requireEnv } from '../_shared/http.ts';
import { loadEmailConfig } from '../_shared/email/config.ts';
import { describeError } from '../_shared/email/errors.ts';
import { createProvider } from '../_shared/email/provider.ts';
import { EMAIL_LISTS, type EmailList } from '../_shared/email/templates.ts';
import { loadMaintenanceConfig, runMaintenance } from './maintenance.ts';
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
    // Ministry updates are queued in batches (docs/EMAILS.md §4b). send_ministry_update() queues the
    // first batch; this continues any update that is not fully queued yet. A failure here must not
    // stop the emails that are already queued from going out.
    let updatesQueued = 0;
    try {
      const { data, error } = await adminClient().rpc('queue_ministry_update_batches', { batch_size: 500, max_batches: 10 });
      if (error) throw error;
      updatesQueued = typeof data === 'number' ? data : 0;
    } catch (err) {
      console.error(JSON.stringify({ level: 'error', msg: 'could not queue ministry update batches', error: describeError(err) }));
    }

    const outbox = await processOutbox(databaseStore(adminClient()), provider, {
      siteUrl: cfg.siteUrl,
      oneClickUnsubscribeBase: cfg.oneClickUnsubscribeBase,
      messageIdDomain: cfg.messageIdDomain,
      batchSize: cfg.batchSize,
      timeBudgetMs: cfg.timeBudgetMs,
      sendTimeoutMs: cfg.sendTimeoutMs,
      concurrency: cfg.concurrency,
    });
    const summary = { ...outbox, updatesQueued };
    if (summary.claimed > 0 || updatesQueued > 0) console.log(JSON.stringify({ level: 'info', msg: 'outbox run', ...summary }));
    return json(req, { ok: true, summary });
  } finally {
    await provider.close();
  }
}

async function maintenance(req: Request): Promise<Response> {
  if (req.method !== 'POST') throw new HttpError(405, 'Use POST.', 'method_not_allowed');
  await requireCronSecret(req);
  const summary = await runMaintenance(adminClient(), loadMaintenanceConfig());
  console.log(JSON.stringify({ level: 'info', msg: 'email maintenance', ...summary }));
  return json(req, { ok: true, summary });
}

/** The `list` query parameter: absent means the newsletter; anything unknown is refused. */
function listParam(url: URL): EmailList | null {
  const raw = url.searchParams.get('list');
  if (raw === null || raw === '') return 'newsletter';
  return (EMAIL_LISTS as readonly string[]).includes(raw) ? (raw as EmailList) : null;
}

async function unsubscribe(req: Request, url: URL): Promise<Response> {
  const token = url.searchParams.get('token') ?? '';
  const list = listParam(url);
  if (req.method === 'GET') {
    // A person (or a client) opening the List-Unsubscribe URL: show the site's confirmation page.
    const site = new URL('/newsletter/unsubscribe', requireEnv('SITE_URL'));
    if (UUID_RE.test(token)) site.searchParams.set('token', token);
    if (list && list !== 'newsletter') site.searchParams.set('list', list);
    return new Response(null, { status: 303, headers: { Location: site.toString(), 'Cache-Control': 'no-store' } });
  }
  if (req.method !== 'POST') throw new HttpError(405, 'Use POST.', 'method_not_allowed');
  if (!UUID_RE.test(token) || !list) throw new HttpError(400, 'This unsubscribe link is not valid.', 'invalid_token');
  const { error } = await adminClient().rpc('unsubscribe_email_list', { token, list });
  if (error) throw error;
  // Same answer whether or not the token matched a subscriber: reveals nothing.
  return json(req, { ok: true, message: 'You have been unsubscribed.' });
}

Deno.serve(
  handle(async (req) => {
    const url = new URL(req.url);
    const sub = url.pathname.replace(/^\/(functions\/v1\/)?process-email-outbox/, '').replace(/\/+$/, '');
    if (sub === '') return await runWorker(req);
    if (sub === '/maintenance') return await maintenance(req);
    if (sub === '/unsubscribe') return await unsubscribe(req, url);
    throw new HttpError(404, 'Not found.', 'not_found');
  }),
);
