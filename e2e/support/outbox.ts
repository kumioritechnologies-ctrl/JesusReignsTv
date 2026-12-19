/**
 * The transactional email outbox (docs/EMAILS.md). Locally there is no scheduler:
 * call runEmailWorker() to drain public.email_outbox into Mailpit.
 */
import { CRON_SECRET, SUPABASE_URL } from './env';
import { query, waitFor } from './db';

export type OutboxStatus = 'pending' | 'sending' | 'sent' | 'failed' | 'cancelled';

export interface OutboxRow {
  id: string;
  template_key: string;
  recipient_email: string;
  recipient_name: string | null;
  payload: Record<string, unknown>;
  status: OutboxStatus;
  attempts: number;
  last_error: string | null;
  scheduled_at: Date;
  sent_at: Date | null;
  related_table: string | null;
  related_id: string | null;
  dedupe_key: string | null;
  created_at: Date;
}

export interface WorkerSummary {
  batches: number;
  claimed: number;
  sent: number;
  retried: number;
  failed: number;
  cancelled: number;
  unrecorded: number;
  unresolved: number;
  durationMs: number;
}

/**
 * POST /functions/v1/process-email-outbox with the x-cron-secret header (EMAILS.md §7 "Local").
 * The worker drains every due row, not just yours; that is harmless (other engineers' rows
 * would be sent by the scheduler anyway). Throws on a non-2xx response.
 */
export async function runEmailWorker(): Promise<WorkerSummary> {
  if (!CRON_SECRET) throw new Error('runEmailWorker: CRON_SECRET is not set in dev/functions.env');
  const res = await fetch(`${SUPABASE_URL}/functions/v1/process-email-outbox`, {
    method: 'POST',
    headers: { 'x-cron-secret': CRON_SECRET, 'Content-Type': 'application/json' },
    body: '{}',
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`process-email-outbox: ${res.status} ${text}`);
  return (JSON.parse(text) as { summary: WorkerSummary }).summary;
}

/** All outbox rows for a recipient (case-insensitive), optionally one template, oldest first. */
export async function outboxRows(recipient: string, templateKey?: string): Promise<OutboxRow[]> {
  return query<OutboxRow & Record<string, unknown>>(
    `select * from public.email_outbox
      where lower(recipient_email) = lower($1) and ($2::text is null or template_key = $2)
      order by created_at, id`,
    [recipient, templateKey ?? null],
  );
}

/**
 * Wait until an outbox row exists for (template_key, recipient) — and, if `status` is given,
 * has that status — and return the newest one. Default timeout 10 s.
 *   const row = await waitForOutbox('prayer_request_received', email);
 *   await runEmailWorker();
 *   await waitForOutbox('prayer_request_received', email, { status: 'sent' });
 */
export async function waitForOutbox(
  templateKey: string,
  recipient: string,
  opts: { status?: OutboxStatus; timeoutMs?: number } = {},
): Promise<OutboxRow> {
  return waitFor(
    async () => {
      const rows = await outboxRows(recipient, templateKey);
      const match = rows.filter((r) => !opts.status || r.status === opts.status);
      return match[match.length - 1];
    },
    { timeoutMs: opts.timeoutMs ?? 10_000, message: `email_outbox ${templateKey} → ${recipient}${opts.status ? ` (${opts.status})` : ''}` },
  );
}
