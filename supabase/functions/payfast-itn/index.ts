// PayFast ITN (Instant Transaction Notification) webhook. verify_jwt = false (supabase/config.toml): PayFast
// cannot hold a Supabase JWT. It is authenticated by signature + source + merchant id + the server-to-server
// validate postback + matching the stored donation and amount. See docs/PAYMENTS.md §6.
//
//   POST /payfast-itn             the ITN itself (from PayFast)
//   POST /payfast-itn/reconcile   the scheduler (header x-cron-secret: CRON_SECRET): re-process notifications
//                                 whose processing failed earlier, expire abandoned gifts, and queue the alert email
//                                 for notifications that were given up on. docs/PAYMENTS.md §6.1 – §6.3.
import { adminClient } from '../_shared/auth.ts';
import { clientIp } from '../_shared/client-ip.ts';
import { abandonedGiftDays, itnDeadlineMs } from '../_shared/payments/config.ts';
import { processEvent, type ProcessOutcome, recordEvent, recordRejected, reprocessUnprocessedEvents } from '../_shared/payments/process.ts';
import { getProvider } from '../_shared/payments/providers.ts';

const MAX_BODY = 16 * 1024;
const MIN_SECRET_LENGTH = 32;

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;

const text = (body: string, status: number) => new Response(body, { status, headers: { 'Content-Type': 'text/plain' } });
const ok = () => new Response('', { status: 200 });

/** Constant-time comparison of the scheduler secret (hashed first, so length does not leak either). */
async function secretsMatch(given: string, expected: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(given)), crypto.subtle.digest('SHA-256', enc.encode(expected))]);
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i]! ^ y[i]!;
  return diff === 0;
}

async function reconcile(req: Request): Promise<Response> {
  const expected = Deno.env.get('CRON_SECRET') ?? '';
  if (expected.length < MIN_SECRET_LENGTH) {
    console.error('[payfast-itn] reconcile refused: CRON_SECRET is missing or shorter than 32 characters');
    return text('Not configured', 500);
  }
  if (!(await secretsMatch(req.headers.get('x-cron-secret') ?? '', expected))) return text('Not authorised', 401);
  try {
    // Optional {"min_age_ms": n} (0 – 1 h): how old an event must be before it is retried (default 2 minutes).
    let minAgeMs: number | undefined;
    const raw = (await req.text()).trim();
    if (raw) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return text('Body must be JSON', 400);
      }
      const v = (parsed as { min_age_ms?: unknown } | null)?.min_age_ms;
      if (v !== undefined) {
        if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0 || v > 3_600_000) return text('min_age_ms must be 0 to 3600000', 400);
        minAgeMs = v;
      }
    }
    const db = adminClient();
    const result = await reprocessUnprocessedEvents(db, getProvider, { minAgeMs });
    if (result.needs_attention.length) {
      console.error(`[payfast-itn] reconcile: ${result.needs_attention.length} payment notification(s) need attention`, result.needs_attention);
    }

    // Housekeeping after the retries. Each step stands alone: a failure is logged and reported as null, and never
    // hides the result of the retries above. Both are single database functions (migration 20261220100000).
    // 1. Checkouts that never received a payment notification (docs/PAYMENTS.md §6.2).
    let abandoned: { donations: number; subscriptions: number } | null = null;
    try {
      const { data, error } = await db.rpc('expire_abandoned_gifts', { p_older_than: `${abandonedGiftDays()} days` });
      if (error) throw error;
      abandoned = data as { donations: number; subscriptions: number };
      if (abandoned.donations || abandoned.subscriptions) {
        console.log(`[payfast-itn] reconcile: expired ${abandoned.donations} abandoned gift(s) and ${abandoned.subscriptions} unstarted recurring gift(s)`);
      }
    } catch (err) {
      console.error('[payfast-itn] reconcile: expiring abandoned gifts failed', err);
    }
    // 2. One alert email to finance staff per notification that has been given up on (docs/PAYMENTS.md §6.3).
    let alerts: { events: number; emails: number } | null = null;
    try {
      const { data, error } = await db.rpc('queue_payment_attention_alerts', {});
      if (error) throw error;
      alerts = data as { events: number; emails: number };
    } catch (err) {
      console.error('[payfast-itn] reconcile: queueing the finance alert failed', err);
    }
    return new Response(JSON.stringify({ ok: true, ...result, abandoned, alerts }), { headers: { 'Content-Type': 'application/json' } });
  } catch (err) {
    console.error('[payfast-itn] reconcile failed', err);
    return text('Reconcile failed', 500);
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return text('Method not allowed', 405);
  const path = new URL(req.url).pathname.replace(/\/+$/, '');
  if (path.endsWith('/reconcile')) return reconcile(req);

  const body = await req.text();
  if (body.length > MAX_BODY) return text('Too large', 413);

  try {
    const db = adminClient();
    const provider = getProvider('payfast');
    // The right-most (platform-appended) address, never the client-supplied left-most one. _shared/client-ip.ts.
    const sourceIp = clientIp(req.headers);
    const auth = await provider.verifyNotification({
      body,
      contentType: req.headers.get('content-type') ?? '',
      sourceIp,
    });
    if (!auth.ok) {
      // Unsigned bodies are only logged (no database row); signed ones are kept once per distinct body. process.ts.
      await recordRejected(db, 'payfast', auth, { sourceIp, bodyLength: body.length });
      // Non-200 so that a genuine notification rejected by a misconfiguration (e.g. a wrong passphrase) is
      // retried by PayFast once the configuration is fixed. Forged requests learn nothing from it.
      return text('Rejected', 400);
    }
    const n = auth.notification;
    const recorded = await recordEvent(db, n);
    if (recorded.state === 'replay') {
      console.log(`[payfast-itn] replay of ${n.eventId} ignored`);
      return ok();
    }

    // Process before answering, so that a failure we can recover from (the validate postback timed out or did
    // not answer VALID, a database error) is answered non-2xx and PayFast sends the notification again. The
    // validate postback has its own, shorter timeout (PAYFAST_VALIDATE_TIMEOUT_MS). If processing is still running
    // at the deadline we answer 503 too and let it finish in the background: the resend is then either a replay
    // (it finished) or a retry (it did not). The reconcile job is the backstop if PayFast stops resending.
    const work = processEvent(db, provider, recorded.eventRowId, n).then((o) => {
      console.log(`[payfast-itn] ${n.eventId}: ${o.plan}${o.detail ? ` (${o.detail})` : ''}${o.retryable ? ' [will retry]' : ''}`);
      return o;
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<'deadline'>((resolve) => {
      timer = setTimeout(() => resolve('deadline'), itnDeadlineMs());
    });
    const outcome: ProcessOutcome | 'deadline' = await Promise.race([work, deadline]);
    clearTimeout(timer);
    if (outcome === 'deadline') {
      if (typeof EdgeRuntime !== 'undefined' && EdgeRuntime?.waitUntil) EdgeRuntime.waitUntil(work);
      console.warn(`[payfast-itn] ${n.eventId}: still processing at the deadline; asking PayFast to resend`);
      return text('Processing, please resend', 503);
    }
    if (outcome.retryable) return text('Temporary error, please resend', 503);
    return ok();
  } catch (err) {
    // Could not even record the event (e.g. database unreachable): ask PayFast to retry.
    console.error('[payfast-itn] failed before the event was recorded', err);
    return text('Temporary error', 500);
  }
});
