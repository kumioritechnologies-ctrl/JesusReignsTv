// The outbox drain loop, free of I/O details so it can be unit-tested with fakes.
// index.ts wires it to the database (store.ts) and to the configured provider.

import { describeError, isPermanent } from '../_shared/email/errors.ts';
import { headerSafe } from '../_shared/email/escape.ts';
import type { EmailProvider, OutgoingEmail } from '../_shared/email/provider.ts';
import { renderEmail, type RenderedEmail, safePersonName } from '../_shared/email/templates.ts';

export interface OutboxRow {
  id: string;
  template_key: string;
  recipient_email: string;
  recipient_name: string | null;
  payload: unknown;
  attempts: number;
  max_attempts: number;
  created_at: string;
  related_table: string | null;
  related_id: string | null;
}

export interface OutboxStore {
  /** claim_email_batch: atomically moves due rows to `sending` and increments attempts. */
  claim(batchSize: number): Promise<OutboxRow[]>;
  /** mark_email_sent */
  markSent(row: OutboxRow, providerMessageId: string | null): Promise<void>;
  /** mark_email_failed: back to `pending` with 2^attempts minutes backoff, or `failed` at max_attempts. */
  markRetry(row: OutboxRow, error: string): Promise<void>;
  /** A failure that can never succeed: `failed` now, no further attempts. */
  markPermanentFailure(row: OutboxRow, error: string): Promise<void>;
  /** The email is no longer wanted (e.g. the person unsubscribed before it went out). */
  markCancelled(row: OutboxRow, reason: string): Promise<void>;
  /** Null if the email should still go out; otherwise the reason it should not. */
  skipReason(row: OutboxRow, rendered: RenderedEmail): Promise<string | null>;
}

export interface WorkerOptions {
  siteUrl: string;
  oneClickUnsubscribeBase: string;
  messageIdDomain: string;
  batchSize: number;
  timeBudgetMs: number;
  sendTimeoutMs: number;
  concurrency: number;
  now?: () => number;
  log?: (level: 'info' | 'warn' | 'error', msg: string, extra?: Record<string, unknown>) => void;
}

export interface RunSummary {
  batches: number;
  claimed: number;
  sent: number;
  retried: number;
  failed: number;
  cancelled: number;
  /** Sent, but recording that in the database failed (see docs/EMAILS.md "Guarantees"). */
  unrecorded: number;
  /** The outcome could not be written; the row is reclaimed after 15 minutes. */
  unresolved: number;
  durationMs: number;
}

type Outcome = 'sent' | 'retried' | 'failed' | 'cancelled' | 'unrecorded' | 'unresolved';

const defaultLog: NonNullable<WorkerOptions['log']> = (level, msg, extra) => {
  const line = JSON.stringify({ level, msg, ...extra });
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
};

async function withRetries<T>(fn: () => Promise<T>, attempts = 3, baseDelayMs = 200): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      last = err;
      if (i < attempts - 1) await new Promise((r) => setTimeout(r, baseDelayMs * 4 ** i));
    }
  }
  throw last;
}

/** Run `fn` over `items` with at most `limit` in flight. */
async function pool<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const lanes = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++]!;
      await fn(item);
    }
  });
  await Promise.all(lanes);
}

export function buildOutgoing(row: OutboxRow, rendered: RenderedEmail, opts: Pick<WorkerOptions, 'oneClickUnsubscribeBase' | 'messageIdDomain'>): OutgoingEmail {
  const headers: Record<string, string> = {
    // Our outbox id: lets support trace any message, and stops Gmail collapsing similar emails into one thread.
    'X-Entity-Ref-ID': row.id,
    // RFC 3834: automated mail; well-behaved autoresponders will not reply to it.
    'Auto-Submitted': 'auto-generated',
  };
  if (rendered.category === 'subscription' && rendered.unsubscribeToken) {
    const oneClick = new URL(opts.oneClickUnsubscribeBase);
    oneClick.searchParams.set('token', rendered.unsubscribeToken);
    if (rendered.unsubscribeList && rendered.unsubscribeList !== 'newsletter') oneClick.searchParams.set('list', rendered.unsubscribeList);
    // RFC 2369 + RFC 8058 one-click: mailbox providers POST "List-Unsubscribe=One-Click" to this URL.
    headers['List-Unsubscribe'] = `<${oneClick.toString()}>`;
    headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
  }
  return {
    // The display name comes from a form anyone can fill in: only a plausible person's name is used.
    to: { email: row.recipient_email, name: safePersonName(row.recipient_name) },
    subject: headerSafe(rendered.subject, 250),
    html: rendered.html,
    text: rendered.text,
    headers,
    messageId: `<${row.id}@${opts.messageIdDomain}>`,
    idempotencyKey: `email-outbox/${row.id}`,
  };
}

export async function processOutbox(store: OutboxStore, provider: EmailProvider, opts: WorkerOptions): Promise<RunSummary> {
  const now = opts.now ?? Date.now;
  const log = opts.log ?? defaultLog;
  const started = now();
  const summary: RunSummary = { batches: 0, claimed: 0, sent: 0, retried: 0, failed: 0, cancelled: 0, unrecorded: 0, unresolved: 0, durationMs: 0 };

  // Record an outcome in the database. If even that fails (database unreachable), the row stays in
  // `sending` and claim_email_batch reclaims it after 15 minutes, so it is never lost.
  const settle = async (row: OutboxRow, action: () => Promise<void>, ok: Outcome): Promise<Outcome> => {
    try {
      await withRetries(action);
      return ok;
    } catch (err) {
      log('error', 'could not record outcome; the row will be reclaimed after 15 minutes', { id: row.id, outcome: ok, error: describeError(err) });
      return 'unresolved';
    }
  };

  const processRow = async (row: OutboxRow): Promise<Outcome> => {
    const ctx = {
      siteUrl: opts.siteUrl,
      recipientEmail: row.recipient_email,
      recipientName: row.recipient_name,
      createdAt: new Date(row.created_at),
    };

    let rendered: RenderedEmail;
    try {
      rendered = renderEmail(row.template_key, row.payload, ctx);
    } catch (err) {
      const msg = describeError(err);
      log('warn', 'render failed', { id: row.id, template: row.template_key, error: msg });
      return isPermanent(err)
        ? settle(row, () => store.markPermanentFailure(row, msg), 'failed')
        : settle(row, () => store.markRetry(row, msg), 'retried');
    }

    let skip: string | null;
    try {
      skip = await store.skipReason(row, rendered);
    } catch (err) {
      const msg = `Could not check whether the email is still wanted: ${describeError(err)}`;
      return settle(row, () => store.markRetry(row, msg), 'retried');
    }
    if (skip) {
      log('info', 'skipped', { id: row.id, template: row.template_key, reason: skip });
      return settle(row, () => store.markCancelled(row, skip!), 'cancelled');
    }

    const outgoing = buildOutgoing(row, rendered, opts);
    let providerMessageId: string | null;
    try {
      ({ providerMessageId } = await provider.send(outgoing, AbortSignal.timeout(opts.sendTimeoutMs)));
    } catch (err) {
      const msg = describeError(err);
      const permanent = isPermanent(err);
      log(permanent ? 'error' : 'warn', 'send failed', { id: row.id, template: row.template_key, attempt: row.attempts, permanent, error: msg });
      return permanent
        ? settle(row, () => store.markPermanentFailure(row, msg), 'failed')
        : settle(row, () => store.markRetry(row, msg), row.attempts >= row.max_attempts ? 'failed' : 'retried');
    }

    const outcome = await settle(row, () => store.markSent(row, providerMessageId), 'sent');
    if (outcome !== 'sent') return 'unrecorded';
    log('info', 'sent', { id: row.id, template: row.template_key, provider: provider.name, providerMessageId });
    return 'sent';
  };

  while (now() - started < opts.timeBudgetMs) {
    const rows = await store.claim(opts.batchSize);
    if (rows.length === 0) break;
    summary.batches++;
    summary.claimed += rows.length;
    await pool(rows, opts.concurrency, async (row) => {
      let outcome: Outcome;
      try {
        outcome = await processRow(row);
      } catch (err) {
        // Defensive: processRow handles its own errors; this only guards against a bug there.
        log('error', 'unexpected error processing row', { id: row.id, error: describeError(err) });
        outcome = 'unresolved';
      }
      if (outcome === 'sent') summary.sent++;
      else if (outcome === 'retried') summary.retried++;
      else if (outcome === 'failed') summary.failed++;
      else if (outcome === 'cancelled') summary.cancelled++;
      else if (outcome === 'unrecorded') summary.unrecorded++;
      else summary.unresolved++;
    });
    if (rows.length < opts.batchSize) break;
  }

  summary.durationMs = now() - started;
  return summary;
}
