-- =============================================================================
-- 20261218100300_events.sql
-- Events (conferences, revivals, services, outreach, prayer meetings, special
-- events) and event registrations (anonymous visitors and members).
-- =============================================================================

create table public.events (
  id                    uuid primary key default gen_random_uuid(),
  slug                  text not null unique check (public.is_valid_slug(slug)),
  title                 text not null check (char_length(title) between 1 and 200),
  event_type            public.event_type not null default 'service',
  status                public.event_status not null default 'draft',
  summary               text check (char_length(summary) <= 500),
  description           text check (char_length(description) <= 20000),
  starts_at             timestamptz not null,
  ends_at               timestamptz,
  timezone              text not null default 'Africa/Johannesburg' check (char_length(timezone) <= 64),
  -- location
  is_online             boolean not null default false,
  online_url            text check (online_url is null or public.is_valid_https_url(online_url)),
  venue_name            text check (char_length(venue_name) <= 200),
  address               text check (char_length(address) <= 500),
  city                  text check (char_length(city) <= 100),
  country               text check (char_length(country) <= 100),
  poster_url            text check (poster_url is null or public.is_valid_https_url(poster_url)),
  -- registration: either an external link, or on-site registration (event_registrations)
  registration_url      text check (registration_url is null or public.is_valid_https_url(registration_url)),
  registration_enabled  boolean not null default false,
  capacity              integer check (capacity > 0),  -- total attendees; null = unlimited
  -- contact information shown publicly on the event page
  contact_name          text check (char_length(contact_name) <= 150),
  contact_email         text check (contact_email is null or public.is_valid_email(contact_email)),
  contact_phone         text check (contact_phone is null or public.is_valid_phone(contact_phone)),
  is_featured           boolean not null default false,
  is_placeholder        boolean not null default false,
  created_by            uuid references auth.users (id) on delete set null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint events_end_after_start check (ends_at is null or ends_at >= starts_at)
);
create index events_starts_at_idx on public.events (starts_at);
create index events_status_starts_at_idx on public.events (status, starts_at);

create table public.event_registrations (
  id               uuid primary key default gen_random_uuid(),
  event_id         uuid not null references public.events (id) on delete cascade,
  user_id          uuid default auth.uid() references auth.users (id) on delete set null,
  full_name        text not null check (char_length(btrim(full_name)) between 2 and 150),
  email            text not null check (public.is_valid_email(email)),
  phone            text check (phone is null or public.is_valid_phone(phone)),
  attendees_count  integer not null default 1 check (attendees_count between 1 and 20),
  notes            text check (char_length(notes) <= 2000),
  status           public.registration_status not null default 'registered',
  cancelled_at     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index event_registrations_event_idx on public.event_registrations (event_id, status);
create index event_registrations_user_idx on public.event_registrations (user_id);
-- one active registration per email per event
create unique index event_registrations_event_email_key
  on public.event_registrations (event_id, lower(email)) where status <> 'cancelled';

alter table public.events enable row level security;
alter table public.event_registrations enable row level security;

-- ---------------------------------------------------------------- policies
-- Everything except drafts is public (published / postponed / cancelled / completed
-- are shown with a status badge).
create policy "events: public read non-draft"
  on public.events for select
  to anon, authenticated
  using (status <> 'draft' or (select public.can_manage_events()));

create policy "events: event managers insert"
  on public.events for insert to authenticated
  with check ((select public.can_manage_events()));
create policy "events: event managers update"
  on public.events for update to authenticated
  using ((select public.can_manage_events()))
  with check ((select public.can_manage_events()));
create policy "events: event managers delete"
  on public.events for delete to authenticated
  using ((select public.can_manage_events()));

-- Anonymous + members may register. Insert WITHOUT reading back (no .select()).
create policy "event_registrations: anyone registers"
  on public.event_registrations for insert
  to anon, authenticated
  with check (
    status in ('registered', 'waitlisted')
    and user_id is not distinct from (select auth.uid())
  );
create policy "event_registrations: event managers insert any"
  on public.event_registrations for insert to authenticated
  with check ((select public.can_manage_events()));

create policy "event_registrations: read own or event managers"
  on public.event_registrations for select to authenticated
  using (user_id = (select auth.uid()) or (select public.can_manage_events()));

-- Members may only cancel their own registration (enforced by trigger).
create policy "event_registrations: update own or event managers"
  on public.event_registrations for update to authenticated
  using (user_id = (select auth.uid()) or (select public.can_manage_events()))
  with check (user_id = (select auth.uid()) or (select public.can_manage_events()));

create policy "event_registrations: event managers delete"
  on public.event_registrations for delete to authenticated
  using ((select public.can_manage_events()));

-- ---------------------------------------------------------------- triggers
create or replace function public.tg_events_defaults()
returns trigger
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(new.created_by, auth.uid());
  else
    new.created_by := old.created_by;
  end if;
  return new;
end
$$;

create trigger events_defaults
  before insert or update on public.events
  for each row execute function public.tg_events_defaults();

-- Registration availability. SECURITY DEFINER: counts registrations the caller
-- cannot see. Returns 'registered' / 'waitlisted', or raises if registration is closed.
create or replace function public.event_registration_slot(target_event_id uuid, requested integer, exclude_registration_id uuid default null)
returns public.registration_status
language plpgsql stable security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  _e public.events;
  _taken integer;
begin
  select * into _e from public.events where id = target_event_id;
  if not found or _e.status <> 'published' then
    raise exception 'Registration is not open for this event' using errcode = 'P0001';
  end if;
  if not _e.registration_enabled then
    raise exception 'This event does not take on-site registrations' using errcode = 'P0001';
  end if;
  if coalesce(_e.ends_at, _e.starts_at) < now() then
    raise exception 'This event has already taken place' using errcode = 'P0001';
  end if;
  if _e.capacity is null then
    return 'registered';
  end if;
  select coalesce(sum(r.attendees_count), 0) into _taken
    from public.event_registrations r
   where r.event_id = target_event_id
     and r.status in ('registered', 'attended')
     and r.id is distinct from exclude_registration_id;
  if _taken + requested <= _e.capacity then
    return 'registered';
  end if;
  return 'waitlisted';
end
$$;

create or replace function public.tg_event_registrations_protect()
returns trigger
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
declare
  _staff boolean := (not public.is_client_role()) or public.can_manage_events();
begin
  new.email := lower(btrim(new.email));
  new.full_name := btrim(new.full_name);

  if tg_op = 'INSERT' then
    if not _staff then
      new.user_id := auth.uid();
      new.cancelled_at := null;
      new.created_at := now();
      new.status := public.event_registration_slot(new.event_id, new.attendees_count);
    end if;
    return new;
  end if;

  -- UPDATE
  if not _staff then
    -- the registrant may only cancel; every other column is frozen
    if new.status is distinct from old.status and new.status <> 'cancelled' then
      raise exception 'You can only cancel a registration' using errcode = '42501';
    end if;
    new.id := old.id;
    new.event_id := old.event_id;
    new.user_id := old.user_id;
    new.full_name := old.full_name;
    new.email := old.email;
    new.phone := old.phone;
    new.attendees_count := old.attendees_count;
    new.notes := old.notes;
    new.created_at := old.created_at;
  end if;
  if new.status = 'cancelled' and old.status <> 'cancelled' then
    new.cancelled_at := now();
  elsif new.status <> 'cancelled' then
    new.cancelled_at := null;
  end if;
  return new;
end
$$;

create trigger event_registrations_protect
  before insert or update on public.event_registrations
  for each row execute function public.tg_event_registrations_protect();

create or replace function public.tg_event_registrations_notify()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  _e public.events;
begin
  select * into _e from public.events where id = new.event_id;
  perform public.enqueue_email(
    'event_registration_confirmation', new.email, new.full_name,
    jsonb_build_object(
      'registration_id', new.id,
      'registration_status', new.status,
      'attendees_count', new.attendees_count,
      'event_id', _e.id,
      'event_title', _e.title,
      'event_slug', _e.slug,
      'starts_at', _e.starts_at,
      'ends_at', _e.ends_at,
      'timezone', _e.timezone,
      'is_online', _e.is_online,
      'venue_name', _e.venue_name,
      'address', _e.address,
      'city', _e.city,
      'country', _e.country,
      'contact_email', _e.contact_email,
      'contact_phone', _e.contact_phone
    ),
    'event_registrations', new.id, 'event_registration:' || new.id::text
  );
  return null;
end
$$;

create trigger event_registrations_notify
  after insert on public.event_registrations
  for each row execute function public.tg_event_registrations_notify();

create trigger events_updated_at
  before update on public.events
  for each row execute function public.tg_set_updated_at();
create trigger event_registrations_updated_at
  before update on public.event_registrations
  for each row execute function public.tg_set_updated_at();

create trigger events_audit
  after insert or update or delete on public.events
  for each row execute function public.tg_audit('events', 'title');
create trigger event_registrations_audit
  after insert or update or delete on public.event_registrations
  for each row execute function public.tg_audit('events');

-- Public count of confirmed places (for "x places left"); no personal data.
create or replace function public.get_event_registration_counts(target_event_id uuid)
returns table (registered_attendees bigint, waitlisted_attendees bigint, capacity integer)
language sql stable security definer
set search_path = ''
as $$
  select
    coalesce(sum(r.attendees_count) filter (where r.status in ('registered', 'attended')), 0)::bigint,
    coalesce(sum(r.attendees_count) filter (where r.status = 'waitlisted'), 0)::bigint,
    e.capacity
  from public.events e
  left join public.event_registrations r on r.event_id = e.id
  where e.id = target_event_id and e.status <> 'draft'
  group by e.id, e.capacity
$$;

-- ---------------------------------------------------------------- privileges
revoke all on public.events, public.event_registrations from anon, authenticated;
grant select on public.events to anon;
grant insert on public.event_registrations to anon;
grant select, insert, update, delete on public.events, public.event_registrations to authenticated;
grant all on public.events, public.event_registrations to service_role;

revoke execute on function public.tg_events_defaults() from public, anon, authenticated;
revoke execute on function public.tg_event_registrations_protect() from public, anon, authenticated;
revoke execute on function public.tg_event_registrations_notify() from public, anon, authenticated;
-- event_registration_slot is called from the (invoker) protect trigger, so API roles need EXECUTE.
grant execute on function public.event_registration_slot(uuid, integer, uuid) to anon, authenticated, service_role;
grant execute on function public.get_event_registration_counts(uuid) to anon, authenticated, service_role;
