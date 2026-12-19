// Scheduled housekeeping for the email tables (docs/EMAILS.md §9a).
//
//   POST /process-email-outbox/maintenance   (scheduler; header `x-cron-secret: <CRON_SECRET>`)
//
// 1. purge_email_outbox(retention_days): deletes outbox rows that are finished (sent or cancelled)
//    and older than the retention period. Rows that were not sent (pending, sending, failed) are
//    never deleted.
// 2. purge_unconfirmed_newsletter(max_age_days): deletes newsletter sign-ups that were never
//    confirmed, and old confirmation links.
//
// Both are database functions (service_role only); this file only reads the configuration and
// calls them, in batches, within a time budget.

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

export interface MaintenanceConfig {
  /** Finished outbox rows older than this many days are deleted. EMAIL_RETENTION_DAYS, default 90. */
  retentionDays: number;
  /** Unconfirmed newsletter sign-ups older than this many days are deleted. NEWSLETTER_PENDING_DAYS, default 30. */
  pendingDays: number;
}

export interface MaintenanceSummary {
  retentionDays: number;
  outboxDeleted: number;
  pendingDays: number;
  unconfirmedDeleted: number;
  /** True when the time budget ran out with rows still to delete; the next run continues. */
  more: boolean;
}

type Env = (name: string) => string | undefined;

function int(env: Env, name: string, def: number, min: number, max: number): number {
  const raw = env(name);
  if (raw === undefined || raw.trim() === '') return def;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${name} must be an integer between ${min} and ${max}`);
  return n;
}

/** Throws on a value outside the allowed range, so a typo can never shorten retention silently. */
export function loadMaintenanceConfig(env: Env = (n) => Deno.env.get(n)): MaintenanceConfig {
  return {
    retentionDays: int(env, 'EMAIL_RETENTION_DAYS', 90, 7, 3650),
    pendingDays: int(env, 'NEWSLETTER_PENDING_DAYS', 30, 3, 3650),
  };
}

const PURGE_BATCH = 5000;

export async function runMaintenance(
  db: Pick<SupabaseClient, 'rpc'>,
  cfg: MaintenanceConfig,
  opts: { timeBudgetMs?: number; now?: () => number } = {},
): Promise<MaintenanceSummary> {
  const now = opts.now ?? Date.now;
  const deadline = now() + (opts.timeBudgetMs ?? 30_000);
  const summary: MaintenanceSummary = {
    retentionDays: cfg.retentionDays,
    outboxDeleted: 0,
    pendingDays: cfg.pendingDays,
    unconfirmedDeleted: 0,
    more: false,
  };

  for (;;) {
    const { data, error } = await db.rpc('purge_email_outbox', { retention_days: cfg.retentionDays, max_rows: PURGE_BATCH });
    if (error) throw error;
    const deleted = typeof data === 'number' ? data : 0;
    summary.outboxDeleted += deleted;
    if (deleted < PURGE_BATCH) break;
    if (now() >= deadline) {
      summary.more = true;
      break;
    }
  }

  const { data, error } = await db.rpc('purge_unconfirmed_newsletter', { max_age_days: cfg.pendingDays });
  if (error) throw error;
  summary.unconfirmedDeleted = typeof data === 'number' ? data : 0;
  return summary;
}
