// OutboxStore backed by the database, using the service_role RPCs from docs/SCHEMA.md §8.
//
// claim_email_batch / mark_email_sent / mark_email_failed are used exactly as documented.
// Two outcomes the RPCs do not cover are written directly (service_role owns email_outbox):
//   * permanent failure -> status 'failed' at once (no pointless retries of an unknown template)
//   * cancelled         -> status 'cancelled' (the email is no longer wanted: opted out, request
//                          withdrawn, or a per-recipient limit reached; see skipReason and policy.ts)
// Ministry updates keep their subject and body once, on the ministry_updates row: claim() adds
// them to the payload of each claimed `ministry_update` row before it is rendered (hydrate()).
// Both updates are fenced on (status = 'sending', attempts = the attempts we claimed with): every
// claim increments attempts, so if the row was ever reclaimed by another run the update is a no-op.

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import type { RenderedEmail } from '../_shared/email/templates.ts';
import { deletionSkipReason, lookbackHours, type PeerRow, rateLimitSkipReason, UNVERIFIED_TRIGGER_LIMITS } from './policy.ts';
import type { OutboxRow, OutboxStore } from './worker.ts';

const ROW_COLUMNS = ['id', 'template_key', 'recipient_email', 'recipient_name', 'payload', 'attempts', 'max_attempts', 'created_at', 'related_table', 'related_id'] as const;

const PEER_COLUMNS = 'id, template_key, status, created_at, sent_at, locked_at';

/** SHA-256 of a newsletter confirmation token as lower-case hex: public.newsletter_token_hash(). */
export async function confirmTokenHash(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Why a newsletter confirmation email should not go out any more, or null. `confirmation` is the
 * subscriber's current newsletter_confirmations row; `tokenHash` is the hash of this email's token.
 */
export function confirmationSkipReason(
  subscriber: { status: string } | null,
  confirmation: { token_hash: string; expires_at: string; used_at: string | null } | null,
  tokenHash: string | null,
  nowMs: number,
): string | null {
  if (!subscriber) return 'the newsletter sign-up no longer exists';
  if (subscriber.status === 'subscribed') return 'the address is already confirmed';
  if (!confirmation || tokenHash === null || confirmation.token_hash !== tokenHash) return 'a newer confirmation link replaced this one';
  if (confirmation.used_at !== null) return 'the confirmation link was already used';
  if (Date.parse(confirmation.expires_at) <= nowMs) return 'the confirmation link expired before the email was sent';
  return null;
}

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

  // Add the subject and body of the referenced ministry_updates row to each ministry_update
  // payload. If the update no longer exists the payload is left as it is and the row fails to
  // render ("payload.subject is required"), which is the right outcome: there is nothing to send.
  const hydrate = async (rows: OutboxRow[]): Promise<OutboxRow[]> => {
    const ids = new Set<string>();
    for (const r of rows) {
      if (r.template_key !== 'ministry_update' || !r.payload || typeof r.payload !== 'object') continue;
      const id = (r.payload as Record<string, unknown>).update_id;
      if (typeof id === 'string') ids.add(id);
    }
    if (ids.size === 0) return rows;
    const { data, error } = await db.from('ministry_updates').select('id, subject, body').in('id', [...ids]);
    if (error) throw error;
    const byId = new Map(((data ?? []) as Array<{ id: string; subject: string; body: string }>).map((u) => [u.id, u]));
    return rows.map((r) => {
      if (r.template_key !== 'ministry_update' || !r.payload || typeof r.payload !== 'object') return r;
      const update = byId.get(String((r.payload as Record<string, unknown>).update_id));
      return update ? { ...r, payload: { ...(r.payload as Record<string, unknown>), subject: update.subject, body: update.body } } : r;
    });
  };

  return {
    async claim(batchSize) {
      const { data, error } = await db.rpc('claim_email_batch', { batch_size: batchSize });
      if (error) throw error;
      const rows = ((data ?? []) as Record<string, unknown>[]).map(pick);
      try {
        return await hydrate(rows);
      } catch (err) {
        // The rows are already claimed, but the content of the ministry updates could not be read
        // (a transient database error). Put those rows back for a later run instead of rendering
        // them without content, which would fail them for good; send the rest of the batch now.
        const message = `Could not load the ministry update: ${err instanceof Error ? err.message : String(err)}`;
        console.warn(JSON.stringify({ level: 'warn', msg: 'could not load ministry update content', error: message }));
        const rest: OutboxRow[] = [];
        for (const r of rows) {
          if (r.template_key !== 'ministry_update') {
            rest.push(r);
            continue;
          }
          // If even this fails the row stays `sending` and is reclaimed after 15 minutes.
          await db.rpc('mark_email_failed', { email_id: r.id, error_message: message }).then(() => undefined, () => undefined);
        }
        return rest;
      }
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
      if (rendered.category === 'subscription' && rendered.unsubscribeList && rendered.unsubscribeList !== 'newsletter') {
        // A member's ministry / event / partner updates choice, or a giver's partner updates choice.
        if (!rendered.unsubscribeToken) return 'subscription email without an unsubscribe token';
        const { data, error } = await db.rpc('email_list_still_wanted', { token: rendered.unsubscribeToken, list: rendered.unsubscribeList });
        if (error) throw error;
        if (data !== true) return 'the recipient has opted out of these emails';
      } else if (rendered.category === 'subscription') {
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

      // The double opt-in link: only while it is still the current, unused, unexpired link of an
      // address that has not been confirmed yet.
      if (row.template_key === 'newsletter_confirm' && row.related_table === 'newsletter_subscribers' && row.related_id) {
        const { data: subscriber, error } = await db.from('newsletter_subscribers').select('status').eq('id', row.related_id).maybeSingle();
        if (error) throw error;
        const { data: confirmation, error: confError } = await db
          .from('newsletter_confirmations')
          .select('token_hash, expires_at, used_at')
          .eq('subscriber_id', row.related_id)
          .maybeSingle();
        if (confError) throw confError;
        const token = row.payload && typeof row.payload === 'object' ? (row.payload as Record<string, unknown>).confirm_token : null;
        const reason = confirmationSkipReason(
          subscriber as { status: string } | null,
          confirmation as { token_hash: string; expires_at: string; used_at: string | null } | null,
          typeof token === 'string' ? await confirmTokenHash(token) : null,
          now(),
        );
        if (reason) return reason;
      }

      // Do not confirm a registration the person has already cancelled.
      if (row.template_key === 'event_registration_confirmation' && row.related_table === 'event_registrations' && row.related_id) {
        const { data, error } = await db.from('event_registrations').select('status').eq('id', row.related_id).maybeSingle();
        if (error) throw error;
        if (!data) return 'the registration no longer exists';
        if (data.status === 'cancelled') return 'the registration was cancelled before the confirmation was sent';
      }

      // News about an event goes only to people who are still registered for it.
      if (row.template_key === 'event_update' && row.related_table === 'event_registrations' && row.related_id) {
        const { data, error } = await db.from('event_registrations').select('status').eq('id', row.related_id).maybeSingle();
        if (error) throw error;
        if (!data) return 'the registration no longer exists';
        if (data.status === 'cancelled') return 'the registration was cancelled before the email was sent';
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
