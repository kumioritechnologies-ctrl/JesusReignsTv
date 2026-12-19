-- process-email-outbox: per-recipient limits on emails anyone can trigger for any address
-- (supabase/functions/process-email-outbox/policy.ts). The worker looks up recent sent/sending
-- rows by recipient for every such email; without this index that is a scan of the whole outbox.
create index if not exists email_outbox_recipient_recent_idx
  on public.email_outbox (recipient_email, updated_at)
  where status in ('sent', 'sending');
