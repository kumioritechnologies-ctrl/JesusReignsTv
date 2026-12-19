-- =============================================================================
-- 20261220110002_event_change_emails.sql
-- Tell registrants when an event they registered for is cancelled, postponed, put back
-- on, or has its date, time or venue changed.
--
-- An AFTER UPDATE trigger on events records one row in event_change_notices per change
-- and queues one `event_update` email per active registration (registered or waitlisted;
-- members and guests alike) through email_outbox. The dedupe key
-- `event_update:<notice id>:<registration id>` makes it one email per registrant per
-- change, whatever is retried. The emails are rendered from the payload snapshot taken
-- here, so each one describes the change it was queued for.
--
-- What counts as a change worth an email (only for events people could register for:
-- status published or postponed, and not already over):
--   cancelled   published/postponed -> cancelled
--   postponed   published -> postponed
--   reinstated  cancelled -> published, or postponed -> published with the same details
--   changed     starts_at, ends_at, timezone, is_online, venue_name, address, city or country
--               differ while the event stays published/postponed
-- Edits to the title, description, poster, capacity, contact details etc. send nothing.
-- =============================================================================

create table public.event_change_notices (
  id             uuid primary key default gen_random_uuid(),
  event_id       uuid not null references public.events (id) on delete cascade,
  change         text not null check (change in ('cancelled', 'postponed', 'reinstated', 'changed')),
  date_changed   boolean not null default false,
  venue_changed  boolean not null default false,
  recipients     integer not null default 0 check (recipients >= 0),
  created_by     uuid references auth.users (id) on delete set null,
  created_at     timestamptz not null default now()
);
create index event_change_notices_event_idx on public.event_change_notices (event_id, created_at desc);

alter table public.event_change_notices enable row level security;

-- Event staff can see what was sent and to how many people. Rows are written only by the trigger.
create policy "event_change_notices: event managers read"
  on public.event_change_notices for select to authenticated
  using ((select public.can_manage_events()));

revoke all on public.event_change_notices from anon, authenticated;
grant select on public.event_change_notices to authenticated;
grant all on public.event_change_notices to service_role;

create or replace function public.tg_events_notify_registrants()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  _date boolean := (new.starts_at, new.ends_at, new.timezone) is distinct from (old.starts_at, old.ends_at, old.timezone);
  _venue boolean := (new.is_online, new.venue_name, new.address, new.city, new.country)
                    is distinct from (old.is_online, old.venue_name, old.address, old.city, old.country);
  _change text;
  _notice uuid;
  _n integer;
  _payload jsonb;
begin
  if old.status in ('published', 'postponed') and new.status = 'cancelled' then
    _change := 'cancelled';
  elsif old.status = 'cancelled' and new.status = 'published' then
    _change := 'reinstated';
  elsif old.status = 'published' and new.status = 'postponed' then
    _change := 'postponed';
  elsif old.status in ('published', 'postponed') and new.status in ('published', 'postponed') and (_date or _venue) then
    _change := 'changed';
  elsif old.status = 'postponed' and new.status = 'published' then
    _change := 'reinstated';
  else
    return null;
  end if;

  -- An event that was already over before and after the edit: nobody needs an email.
  if coalesce(old.ends_at, old.starts_at) < now() and coalesce(new.ends_at, new.starts_at) < now() then
    return null;
  end if;

  insert into public.event_change_notices (event_id, change, date_changed, venue_changed, created_by)
  values (new.id, _change, _date, _venue, auth.uid())
  returning id into _notice;

  _payload := jsonb_build_object(
    'notice_id', _notice,
    'change', _change,
    'date_changed', _date,
    'venue_changed', _venue,
    'event_id', new.id,
    'event_title', new.title,
    'event_slug', new.slug,
    'starts_at', new.starts_at,
    'ends_at', new.ends_at,
    'timezone', new.timezone,
    'is_online', new.is_online,
    'venue_name', new.venue_name,
    'address', new.address,
    'city', new.city,
    'country', new.country,
    'contact_email', new.contact_email,
    'contact_phone', new.contact_phone,
    'previous_starts_at', old.starts_at,
    'previous_ends_at', old.ends_at,
    'previous_timezone', old.timezone,
    'previous_is_online', old.is_online,
    'previous_venue_name', old.venue_name,
    'previous_address', old.address,
    'previous_city', old.city,
    'previous_country', old.country
  );

  insert into public.email_outbox (template_key, recipient_email, recipient_name, payload, related_table, related_id, dedupe_key)
  select 'event_update', r.email, left(r.full_name, 200),
         _payload || jsonb_build_object('registration_id', r.id, 'registration_status', r.status, 'attendees_count', r.attendees_count),
         'event_registrations', r.id,
         'event_update:' || _notice::text || ':' || r.id::text
    from public.event_registrations r
   where r.event_id = new.id
     and r.status in ('registered', 'waitlisted')
     and public.is_valid_email(r.email)
  on conflict (dedupe_key) do nothing;
  get diagnostics _n = row_count;

  update public.event_change_notices set recipients = _n where id = _notice;
  return null;
end
$$;
revoke execute on function public.tg_events_notify_registrants() from public, anon, authenticated;

drop trigger if exists events_notify_registrants on public.events;
create trigger events_notify_registrants
  after update on public.events
  for each row execute function public.tg_events_notify_registrants();
