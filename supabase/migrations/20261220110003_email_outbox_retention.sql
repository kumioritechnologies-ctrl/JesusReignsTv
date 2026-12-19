-- =============================================================================
-- 20261220110003_email_outbox_retention.sql
-- Retention for the email outbox (docs/EMAILS.md §9a).
--
-- email_outbox keeps every email ever queued, with the recipient's address. Rows that are
-- finished (sent, or cancelled because the email was no longer wanted) are deleted once
-- they are older than the retention period. Rows that were NOT sent are never deleted
-- here, whatever their age: pending and sending are still to go out, and failed rows
-- need someone to look at them.
--
-- Called by the scheduled maintenance request (process-email-outbox/maintenance, with the
-- cron secret). The period comes from EMAIL_RETENTION_DAYS (default 90). The minimum is
-- 7 days: the worker's per-recipient limits and the dedupe keys rely on recent rows.
-- =============================================================================

create index if not exists email_outbox_retention_idx
  on public.email_outbox (updated_at)
  where status in ('sent', 'cancelled');

create or replace function public.purge_email_outbox(retention_days integer default 90, max_rows integer default 10000)
returns integer
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  _n integer;
begin
  if retention_days is null or retention_days < 7 or retention_days > 3650 then
    raise exception 'retention_days must be between 7 and 3650' using errcode = '22023';
  end if;

  with doomed as (
    select o.id from public.email_outbox o
     where o.status in ('sent', 'cancelled')
       and o.updated_at < now() - make_interval(days => retention_days)
     order by o.updated_at
     limit least(greatest(coalesce(max_rows, 10000), 1), 50000)
     for update skip locked
  )
  delete from public.email_outbox o using doomed d where o.id = d.id;
  get diagnostics _n = row_count;
  return _n;
end
$$;
revoke execute on function public.purge_email_outbox(integer, integer) from public, anon, authenticated;
grant execute on function public.purge_email_outbox(integer, integer) to service_role;
