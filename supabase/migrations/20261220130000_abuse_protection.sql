-- =============================================================================
-- 20261220130000_abuse_protection.sql
-- Abuse protection for the public forms (docs/SECURITY.md "Abuse protection"):
--   1. submission_limits      per-form flood limits and the CAPTCHA switch (super_admin only)
--   2. captcha_passes         proof that an edge function verified a CAPTCHA token for one
--                             specific submission (service_role only)
--   3. submission_guard()     enforces both for prayer requests, contact messages, testimonies,
--                             partnership offers, event registrations and newsletter sign-ups,
--                             whatever client sent the row
--   4. guest event places     caps on places held by people whose address is not confirmed
--
-- Nothing here uses the caller's IP address or any other request header: the keys are the
-- address typed on the form, the signed-in account, the event, and the form as a whole.
-- Exempt: staff (any role in user_roles), service_role and the database owner.
-- Signed-in members with a confirmed address are exempt from the CAPTCHA, from the
-- whole-form caps and from the guest caps; only the per-sender cap applies to them.
--
-- Errors use PostgREST's custom status codes so the website can tell them apart:
--   PT429  a limit was reached   (HTTP 429; detail starts with 'rate_limited:')
--   PT403  the check is missing  (HTTP 403; detail = 'captcha_required')
-- =============================================================================

-- ---------------------------------------------------------------- settings
create table public.submission_limits (
  form                         text primary key check (form in (
                                 'prayer_request', 'contact', 'testimony', 'partnership_offer',
                                 'event_registration', 'newsletter')),
  -- one sender = the address typed on the form, or the signed-in account
  per_sender_max               integer check (per_sender_max > 0),
  per_sender_window            interval check (per_sender_window > interval '0'),
  -- everyone without a confirmed account, together
  overall_max                  integer check (overall_max > 0),
  overall_window               interval check (overall_window > interval '0'),
  -- event_registration only: guests (no confirmed account), per event
  per_event_max                integer check (per_event_max > 0),
  per_event_window             interval check (per_event_window > interval '0'),
  -- event_registration only: places guests may newly hold in one event with a capacity,
  -- per per_event_window: greatest(min places, percent of capacity)
  guest_hold_min_places        integer check (guest_hold_min_places > 0),
  guest_hold_capacity_percent  integer check (guest_hold_capacity_percent between 1 and 100),
  -- event_registration only: upcoming events one guest address may be registered for at once
  guest_open_events_max        integer check (guest_open_events_max > 0),
  -- when true, a sender without a confirmed account needs a CAPTCHA pass (see captcha_passes)
  require_captcha              boolean not null default false,
  updated_at                   timestamptz not null default now(),
  constraint submission_limits_sender_pair check ((per_sender_max is null) = (per_sender_window is null)),
  constraint submission_limits_overall_pair check ((overall_max is null) = (overall_window is null)),
  constraint submission_limits_event_pair check ((per_event_max is null) = (per_event_window is null))
);

alter table public.submission_limits enable row level security;

create policy "submission_limits: super_admin reads"
  on public.submission_limits for select to authenticated
  using ((select public.is_super_admin()));
create policy "submission_limits: super_admin updates"
  on public.submission_limits for update to authenticated
  using ((select public.is_super_admin()))
  with check ((select public.is_super_admin()));
-- no insert / delete policy: the six rows below are the whole table

create trigger submission_limits_updated_at
  before update on public.submission_limits
  for each row execute function public.tg_set_updated_at();

revoke all on public.submission_limits from anon;
revoke insert, delete, truncate on public.submission_limits from authenticated;

insert into public.submission_limits
  (form, per_sender_max, per_sender_window, overall_max, overall_window,
   per_event_max, per_event_window, guest_hold_min_places, guest_hold_capacity_percent, guest_open_events_max)
values
  ('prayer_request',     5,    '24 hours', 120, '1 hour', null, null,     null, null, null),
  ('contact',            5,    '24 hours', 60,  '1 hour', null, null,     null, null, null),
  ('testimony',          3,    '24 hours', 40,  '1 hour', null, null,     null, null, null),
  ('partnership_offer',  3,    '24 hours', 40,  '1 hour', null, null,     null, null, null),
  ('event_registration', 10,   '24 hours', 300, '1 hour', 60,   '1 hour', 10,   50,   3),
  -- per address the confirmation link is already limited to one per 10 minutes
  -- (newsletter_issue_confirmation); only the whole-form cap is added here
  ('newsletter',         null, null,       200, '1 hour', null, null,     null, null, null)
on conflict (form) do nothing;

-- ---------------------------------------------------------------- CAPTCHA passes
-- The browser cannot be trusted to say "the CAPTCHA was solved". The captcha-pass edge
-- function checks the token with the CAPTCHA provider and then records a pass for exactly
-- one submission: the hash below covers the form, the address, the event and the text, so a
-- pass cannot be collected for one message and spent on another. A pass works once and
-- expires after 10 minutes. No client can read or write this table.
create table public.captcha_passes (
  id            uuid primary key default gen_random_uuid(),
  form          text not null references public.submission_limits (form) on delete cascade,
  subject_hash  text not null check (subject_hash ~ '^[0-9a-f]{64}$'),
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null,
  used_at       timestamptz
);
create index captcha_passes_lookup_idx on public.captcha_passes (form, subject_hash) where used_at is null;
create index captcha_passes_expires_idx on public.captcha_passes (expires_at);

alter table public.captcha_passes enable row level security;
-- RLS on, no policies: service_role only
revoke all on public.captcha_passes from anon, authenticated;

create or replace function public.captcha_subject(_form text, _email text, _body text, _event_id uuid)
returns text
language sql immutable
set search_path = ''
as $$
  select encode(sha256(convert_to(
    _form || chr(31)
      || lower(regexp_replace(coalesce(_email, ''), '^\s+|\s+$', '', 'g')) || chr(31)
      || coalesce(_event_id::text, '') || chr(31)
      || regexp_replace(coalesce(_body, ''), '^\s+|\s+$', '', 'g'),
    'UTF8')), 'hex')
$$;
revoke execute on function public.captcha_subject(text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.captcha_subject(text, text, text, uuid) to service_role;

-- Called by the captcha-pass edge function after the provider accepted the token.
create or replace function public.issue_captcha_pass(form text, email text default null, body text default null, event_id uuid default null)
returns void
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not exists (select 1 from public.submission_limits l where l.form = issue_captcha_pass.form) then
    raise exception 'Unknown form' using errcode = '22023';
  end if;
  -- housekeeping: spent and expired passes are of no use to anyone
  delete from public.captcha_passes p where p.expires_at < now() - interval '1 hour';
  insert into public.captcha_passes (form, subject_hash, expires_at)
  values (issue_captcha_pass.form,
          public.captcha_subject(issue_captcha_pass.form, issue_captcha_pass.email, issue_captcha_pass.body, issue_captcha_pass.event_id),
          now() + interval '10 minutes');
end
$$;
revoke execute on function public.issue_captcha_pass(text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.issue_captcha_pass(text, text, text, uuid) to service_role;

-- ---------------------------------------------------------------- indexes for the counts
create index prayer_requests_email_created_idx on public.prayer_requests (email, created_at) where email is not null;
create index contact_submissions_email_created_idx on public.contact_submissions (email, created_at);
create index testimonies_email_created_idx on public.testimonies (email, created_at) where email is not null;
create index partnership_offers_email_created_idx on public.partnership_offers (email, created_at);
create index event_registrations_email_created_idx on public.event_registrations (email, created_at);
create index event_registrations_guest_event_created_idx on public.event_registrations (event_id, created_at) where user_id is null;

create index prayer_requests_guest_created_idx on public.prayer_requests (created_at) where user_id is null;
create index contact_submissions_guest_created_idx on public.contact_submissions (created_at) where user_id is null;
create index testimonies_guest_created_idx on public.testimonies (created_at) where user_id is null;
create index partnership_offers_guest_created_idx on public.partnership_offers (created_at) where user_id is null;
create index event_registrations_guest_created_idx on public.event_registrations (created_at) where user_id is null;
create index newsletter_subscribers_pending_created_idx on public.newsletter_subscribers (created_at) where status = 'pending';

-- ---------------------------------------------------------------- the guard
-- SECURITY DEFINER: it counts rows the sender cannot see. Not callable by clients (its
-- answers would say who has written in); it runs from the triggers below and from
-- subscribe_newsletter. "Client" is decided by the role PostgREST switched to, which
-- stays visible inside SECURITY DEFINER functions (current_user does not).
create or replace function public.submission_guard(
  _form text, _email text, _body text,
  _event_id uuid default null, _places integer default null, _status text default null)
returns void
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  _l public.submission_limits;
  _uid uuid := auth.uid();
  _mail text := nullif(lower(btrim(coalesce(_email, ''))), '');
  _verified boolean;
  _table text;
  _n bigint;
  _capacity integer;
  _allowed integer;
begin
  if coalesce(current_setting('role', true), '') not in ('anon', 'authenticated') then
    return; -- service_role, the database owner, scheduled jobs
  end if;
  if _uid is not null and public.is_staff() then
    return;
  end if;
  select * into _l from public.submission_limits l where l.form = _form;
  if not found then
    return;
  end if;
  _verified := _uid is not null and public.current_user_verified_email() is not null;

  -- 1. CAPTCHA pass (only when switched on, only for people without a confirmed account)
  if _l.require_captcha and not _verified then
    update public.captcha_passes p
       set used_at = now()
     where p.id = (
       select c.id from public.captcha_passes c
        where c.form = _form
          and c.subject_hash = public.captcha_subject(_form, _mail, _body, _event_id)
          and c.used_at is null
          and c.expires_at > now()
        order by c.created_at
        limit 1
        for update skip locked);
    if not found then
      raise sqlstate 'PT403' using
        message = 'Please complete the security check and send the form again.',
        detail = 'captcha_required';
    end if;
  end if;

  _table := case _form
    when 'prayer_request' then 'prayer_requests'
    when 'contact' then 'contact_submissions'
    when 'testimony' then 'testimonies'
    when 'partnership_offer' then 'partnership_offers'
    when 'event_registration' then 'event_registrations'
  end;

  -- 2. per sender: the address on the form, or the signed-in account
  if _table is not null and _l.per_sender_max is not null and (_mail is not null or _uid is not null) then
    -- one sender's submissions are checked one at a time, so parallel requests cannot slip past the count
    perform pg_advisory_xact_lock(hashtextextended('submission:' || _form || ':' || coalesce(_mail, _uid::text), 0));
    execute format(
      'select count(*) from public.%I t where t.created_at > $1 and (($2::text is not null and t.email = $2) or ($3::uuid is not null and t.user_id = $3))',
      _table)
      into _n using now() - _l.per_sender_window, _mail, _uid;
    if _n >= _l.per_sender_max then
      raise sqlstate 'PT429' using
        message = 'You have sent this form several times recently. Please wait a while before sending it again.',
        detail = 'rate_limited:sender';
    end if;
  end if;

  if _verified then
    return; -- a confirmed account is its own protection; the caps below are for everyone else
  end if;

  -- 3. the form as a whole, for senders without a confirmed account
  if _l.overall_max is not null then
    if _form = 'newsletter' then
      select count(*) into _n from public.newsletter_subscribers s
       where s.status = 'pending' and s.created_at > now() - _l.overall_window;
    else
      execute format('select count(*) from public.%I t where t.user_id is null and t.created_at > $1', _table)
        into _n using now() - _l.overall_window;
    end if;
    if _n >= _l.overall_max then
      raise sqlstate 'PT429' using
        message = 'We are receiving a lot of messages right now. Please try again later, or sign in to send this now.',
        detail = 'rate_limited:overall';
    end if;
  end if;

  if _form <> 'event_registration' or _event_id is null then
    return;
  end if;

  -- 4. guest registrations, per event. These places are not backed by a confirmed address.
  perform pg_advisory_xact_lock(hashtextextended('submission:event:' || _event_id::text, 0));

  if _l.per_event_max is not null then
    select count(*) into _n from public.event_registrations r
     where r.event_id = _event_id and r.user_id is null and r.created_at > now() - _l.per_event_window;
    if _n >= _l.per_event_max then
      raise sqlstate 'PT429' using
        message = 'A lot of people are registering for this event right now. Please try again later, or sign in to register now.',
        detail = 'rate_limited:event';
    end if;
  end if;

  if _l.guest_open_events_max is not null and _mail is not null then
    select count(distinct r.event_id) into _n
      from public.event_registrations r
      join public.events e on e.id = r.event_id
     where r.email = _mail and r.user_id is null
       and r.status in ('registered', 'waitlisted')
       and r.event_id <> _event_id
       and coalesce(e.ends_at, e.starts_at) >= now();
    if _n >= _l.guest_open_events_max then
      raise sqlstate 'PT429' using
        message = 'This email address is already registered for several upcoming events. Sign in to register for more.',
        detail = 'rate_limited:guest_events';
    end if;
  end if;

  if _status = 'registered' and _l.guest_hold_min_places is not null and _l.per_event_window is not null then
    select e.capacity into _capacity from public.events e where e.id = _event_id;
    if _capacity is not null then
      _allowed := greatest(_l.guest_hold_min_places,
                           ceil(_capacity * coalesce(_l.guest_hold_capacity_percent, 100) / 100.0)::integer);
      select coalesce(sum(r.attendees_count), 0) into _n from public.event_registrations r
       where r.event_id = _event_id and r.user_id is null
         and r.status in ('registered', 'attended')
         and r.created_at > now() - _l.per_event_window;
      if _n + coalesce(_places, 1) > _allowed then
        raise sqlstate 'PT429' using
          message = 'A lot of places for this event were booked in the last while. Please try again later, or sign in to register now.',
          detail = 'rate_limited:guest_places';
      end if;
    end if;
  end if;
end
$$;
revoke execute on function public.submission_guard(text, text, text, uuid, integer, text) from public, anon, authenticated;
grant execute on function public.submission_guard(text, text, text, uuid, integer, text) to service_role;

-- Row trigger for the five tables. Named *_zz_* so it runs after each table's "protect"
-- trigger: by then the address is normalised, created_at is the server's, the event
-- registration has its status, and a silently ignored duplicate registration never gets here.
create or replace function public.tg_submission_guard()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  _row jsonb := to_jsonb(new);
  _form text := tg_argv[0];
begin
  perform public.submission_guard(
    _form,
    _row ->> 'email',
    case _form
      when 'prayer_request' then _row ->> 'request'
      when 'testimony' then _row ->> 'body'
      when 'contact' then _row ->> 'message'
      when 'partnership_offer' then _row ->> 'message'
      else ''
    end,
    case when _form = 'event_registration' then (_row ->> 'event_id')::uuid end,
    case when _form = 'event_registration' then (_row ->> 'attendees_count')::integer end,
    case when _form = 'event_registration' then _row ->> 'status' end
  );
  return new;
end
$$;
revoke execute on function public.tg_submission_guard() from public, anon, authenticated;

create trigger prayer_requests_zz_submission_guard
  before insert on public.prayer_requests
  for each row execute function public.tg_submission_guard('prayer_request');
create trigger contact_zz_submission_guard
  before insert on public.contact_submissions
  for each row execute function public.tg_submission_guard('contact');
create trigger testimonies_zz_submission_guard
  before insert on public.testimonies
  for each row execute function public.tg_submission_guard('testimony');
create trigger partnership_offers_zz_submission_guard
  before insert on public.partnership_offers
  for each row execute function public.tg_submission_guard('partnership_offer');
create trigger event_registrations_zz_submission_guard
  before insert on public.event_registrations
  for each row execute function public.tg_submission_guard('event_registration');

-- ---------------------------------------------------------------- newsletter
-- Same function as 20261220110001_newsletter_double_opt_in.sql with one added line: the guard.
create or replace function public.subscribe_newsletter(email text, full_name text default null, source text default 'website')
returns void
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  _email text := lower(btrim(subscribe_newsletter.email));
  _name text := left(nullif(btrim(subscribe_newsletter.full_name), ''), 150);
  _owner boolean;
  _s public.newsletter_subscribers;
begin
  if not public.is_valid_email(_email) then
    raise exception 'Please enter a valid email address' using errcode = '22023';
  end if;
  -- CAPTCHA pass (when switched on) and the whole-form cap; staff and confirmed members pass
  perform public.submission_guard('newsletter', _email, '');
  _owner := coalesce(auth.uid() is not null and public.current_user_verified_email() = _email, false);

  insert into public.newsletter_subscribers (email, full_name, user_id, source, status, confirmed_at)
  values (_email, _name, case when _owner then auth.uid() end,
          coalesce(nullif(subscribe_newsletter.source, ''), 'website'),
          case when _owner then 'subscribed'::public.newsletter_status else 'pending'::public.newsletter_status end,
          case when _owner then now() end)
  on conflict (email) do nothing;
  if found then
    return; -- the triggers queue the confirmation (pending) or the welcome (owner)
  end if;

  select * into _s from public.newsletter_subscribers s where s.email = _email for update;
  if not found then
    return;
  end if;
  if _owner then
    update public.newsletter_subscribers s
       set status = 'subscribed',
           full_name = coalesce(s.full_name, _name),
           user_id = coalesce(s.user_id, auth.uid())
     where s.id = _s.id;
    return;
  end if;
  if _s.status in ('pending', 'unsubscribed') then
    perform public.newsletter_issue_confirmation(_s.id);
  end if;
end
$$;
revoke execute on function public.subscribe_newsletter(text, text, text) from public;
grant execute on function public.subscribe_newsletter(text, text, text) to anon, authenticated, service_role;
