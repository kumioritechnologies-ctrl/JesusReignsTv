// OutboxStore backed by the database, using the service_role RPCs from docs/SCHEMA.md §8.
//
// claim_email_batch / mark_email_sent / mark_email_failed are used exactly as documented.
// Two outcomes the RPCs do not cover are written directly (service_role owns email_outbox):
//   * permanent failure -> status 'failed' at once (no pointless retries of an unknown template)
//   * cancelled         -> status 'cancelled' (the email is no longer wanted: opted out, request
//                          withdrawn, or a per-recipient limit reached; see skipReason and policy.ts)
// Both updates are fenced on (status = 'sending', attempts = the attempts we claimed with): every
// claim increments attempts, so if the row was ever reclaimed by another run the update is a no-op.

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import type { RenderedEmail } from '../_shared/email/templates.ts';
import { deletionSkipReason, lookbackHours, type PeerRow, rateLimitSkipReason, UNVERIFIED_TRIGGER_LIMITS } from './policy.ts';
import type { OutboxRow, OutboxStore } from './worker.ts';

const ROW_COLUMNS = ['id', 'template_key', 'recipient_email', 'recipient_name', 'payload', 'attempts', 'max_attempts', 'created_at', 'related_table', 'related_id'] as const;

const PEER_COLUMNS = 'id, template_key, status, created_at, sent_at, locked_at';

function pick(raw: Record<string, unknown>): OutboxRow {
  const row = {} as Record<string, unknown>;
  for (const k of ROW_COLUMNS) row[k] = raw[k];
  return row as unknown as OutboxRow;
}

export function databaseStore(db: SupabaseClient, now: () => number = Date.now): OutboxStore {
  const fencedUpdate = async (row: OutboxRow, values: Record<string, unknown>) => {
    const { error } = await db
      .from('email_outbox')
      .update({ ...values, locked_at: null })
      .eq('id', row.id)
      .eq('status', 'sending')
      .eq('attempts', row.attempts);
    if (error) throw error;
  };

  return {
    async claim(batchSize) {
      const { data, error } = await db.rpc('claim_email_batch', { batch_size: batchSize });
      if (error) throw error;
      return ((data ?? []) as Record<string, unknown>[]).map(pick);
    },

    async markSent(row, providerMessageId) {
      const { error } = await db.rpc('mark_email_sent', { email_id: row.id, provider_message_id: providerMessageId });
      if (error) throw error;
    },

    async markRetry(row, message) {
      const { error } = await db.rpc('mark_email_failed', { email_id: row.id, error_message: message });
      if (error) throw error;
    },

    markPermanentFailure(row, message) {
      return fencedUpdate(row, { status: 'failed', last_error: `Permanent: ${message}`.slice(0, 2000) });
    },

    markCancelled(row, reason) {
      return fencedUpdate(row, { status: 'cancelled', last_error: `Not sent: ${reason}`.slice(0, 2000) });
    },

    async skipReason(row: OutboxRow, rendered: RenderedEmail) {
      // Subscription mail goes only to people who are still subscribed.
      if (rendered.category === 'subscription') {
        if (!rendered.unsubscribeToken) return 'subscription email without an unsubscribe token';
        const { data, error } = await db
          .from('newsletter_subscribers')
          .select('status')
          .eq('unsubscribe_token', rendered.unsubscribeToken)
          .maybeSingle();
        if (error) throw error;
        if (!data) return 'the newsletter subscription no longer exists';
        if (data.status !== 'subscribed') return 'the recipient has unsubscribed';
      }

      // Do not confirm a registration the person has already cancelled.
      if (row.template_key === 'event_registration_confirmation' && row.related_table === 'event_registrations' && row.related_id) {
        const { data, error } = await db.from('event_registrations').select('status').eq('id', row.related_id).maybeSingle();
        if (error) throw error;
        if (!data) return 'the registration no longer exists';
        if (data.status === 'cancelled') return 'the registration was cancelled before the confirmation was sent';
      }

      // The deletion notice goes out once per request, and only while that request is still pending.
      if (row.template_key === 'account_deletion_requested' && row.related_table === 'profiles' && row.related_id) {
        const { data: profile, error } = await db
          .from('profiles')
          .select('deletion_requested_at')
          .eq('id', row.related_id)
          .maybeSingle();
        if (error) throw error;
        const { data: siblings, error: sibError } = await db
          .from('email_outbox')
          .select(PEER_COLUMNS + ', payload')
          .eq('template_key', 'account_deletion_requested')
          .eq('related_table', 'profiles')
          .eq('related_id', row.related_id)
          .in('status', ['sent', 'sending'])
          .neq('id', row.id)
          .limit(500);
        if (sibError) throw sibError;
        const reason = deletionSkipReason(row, profile as { deletion_requested_at: string | null } | null, (siblings ?? []) as unknown as PeerRow[]);
        if (reason) return reason;
      }

      // Per-recipient limits on mail that anyone can trigger for any address (see policy.ts).
      if (Object.hasOwn(UNVERIFIED_TRIGGER_LIMITS, row.template_key)) {
        const nowMs = now();
        const since = new Date(nowMs - lookbackHours() * 3_600_000).toISOString();
        // updated_at >= since is implied by sent_at/locked_at >= since and narrows the scan; the
        // exact window check is in policy.ts. 200 rows is far above every limit.
        const { data: peers, error } = await db
          .from('email_outbox')
          .select(PEER_COLUMNS)
          .eq('recipient_email', row.recipient_email)
          .in('template_key', Object.keys(UNVERIFIED_TRIGGER_LIMITS))
          .in('status', ['sent', 'sending'])
          .gte('updated_at', since)
          .neq('id', row.id)
          .limit(200);
        if (error) throw error;
        const reason = rateLimitSkipReason(row, (peers ?? []) as unknown as PeerRow[], nowMs);
        if (reason) return reason;
      }

      return null;
    },
  };
}
