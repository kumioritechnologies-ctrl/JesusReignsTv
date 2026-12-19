-- =============================================================================
-- 20261220110006_event_change_emails_same_details.sql
-- Review fix for 20261220110002: registrants were emailed "the date or venue has
-- changed" when nothing they can see had changed.
--
-- The admin event form works in whole minutes and stores an empty field as null. An
-- event whose stored time carries seconds (created by SQL, an import or the seed), or
-- whose venue text was stored as '' or with stray blanks, therefore looked "changed"
-- the first time staff saved the form without touching the date or venue, and every
-- registrant got an email showing the same details as before. The comparison now
-- ignores seconds and blank-only differences. Nothing else in the function changed.
-- =============================================================================

create or replace function public.tg_events_notify_registrants()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  -- Compared the way a registrant reads them: times to the minute, text without stray blanks,
  -- and an empty field the same as a missing one.
  _date boolean := (date_trunc('minute', new.starts_at), date_trunc('minute', new.ends_at), new.timezone)
                   is distinct from (date_trunc('minute', old.starts_at), date_trunc('minute', old.ends_at), old.timezone);
  _venue boolean := (new.is_online, nullif(btrim(new.venue_name), ''), nullif(btrim(new.address), ''),
                     nullif(btrim(new.city), ''), nullif(btrim(new.country), ''))
                    is distinct from
                    (old.is_online, nullif(btrim(old.venue_name), ''), nullif(btrim(old.address), ''),
                     nullif(btrim(old.city), ''), nullif(btrim(old.country), ''));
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
