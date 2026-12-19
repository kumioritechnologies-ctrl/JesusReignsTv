-- =============================================================================
-- 20261220130001_abuse_protection_review_fixes.sql
-- Review fixes for 20261220130000_abuse_protection.sql. Only public.submission_guard changes
-- (same signature, same grants); tables, triggers and limits are untouched.
--
--   1. A member with a confirmed address is counted by ACCOUNT only. Before, the per-sender
--      count also matched the address, so an anonymous sender could type a member's address
--      a few times and lock that member out of the form for a day.
--   2. "Guest" rows are rows with no account OR with an account whose address is not
--      confirmed. Before, only rows with no account were counted, so the whole-form caps and
--      the guest event caps never filled up for senders signed in to unconfirmed accounts
--      (which cost nothing to create wherever sign-up hands out a session before confirmation).
--   3. Newsletter: a confirmed member skips the whole-form cap only for their own address.
--      Before, one confirmed account could queue confirmation emails to unlimited strangers.
--   4. The per-sender lock is taken on the account as well as the address, so parallel
--      requests from one account with different addresses typed in cannot slip past the count.
-- =============================================================================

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
  _own_mail text;
  _verified boolean;
  _exempt boolean;
  -- a row is a "guest" row unless it belongs to an account whose address is confirmed
  _guest constant text := '(t.user_id is null or not exists (select 1 from auth.users u where u.id = t.user_id and u.email_confirmed_at is not null))';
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
  if _uid is not null then
    _own_mail := public.current_user_verified_email();
  end if;
  _verified := _own_mail is not null;
  -- The newsletter has no per-sender count, so a confirmed account is only "its own protection"
  -- there when it subscribes its own address. For anyone else's address the whole-form cap applies.
  _exempt := _verified and (_form <> 'newsletter' or _mail is not distinct from _own_mail);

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

  -- 2. per sender. A member with a confirmed address is counted by account only: rows that
  --    strangers sent with the member's address typed in must not lock the member out, and the
  --    address the member types cannot move them to a fresh count. Everyone else is counted by
  --    the address on the form (whoever sent those rows) and, if signed in, by account as well.
  if _table is not null and _l.per_sender_max is not null and (_mail is not null or _uid is not null) then
    -- one sender's submissions are checked one at a time, so parallel requests cannot slip past
    -- the count. Account lock first, then address lock: always the same order, so no deadlock.
    if _uid is not null then
      perform pg_advisory_xact_lock(hashtextextended('submission:' || _form || ':uid:' || _uid::text, 0));
    end if;
    if _verified then
      execute format('select count(*) from public.%I t where t.created_at > $1 and t.user_id = $2', _table)
        into _n using now() - _l.per_sender_window, _uid;
    else
      if _mail is not null then
        perform pg_advisory_xact_lock(hashtextextended('submission:' || _form || ':' || _mail, 0));
      end if;
      execute format(
        'select count(*) from public.%I t where t.created_at > $1 and (($2::text is not null and t.email = $2) or ($3::uuid is not null and t.user_id = $3))',
        _table)
        into _n using now() - _l.per_sender_window, _mail, _uid;
    end if;
    if _n >= _l.per_sender_max then
      raise sqlstate 'PT429' using
        message = 'You have sent this form several times recently. Please wait a while before sending it again.',
        detail = 'rate_limited:sender';
    end if;
  end if;

  if _exempt then
    return; -- a confirmed account is its own protection; the caps below are for everyone else
  end if;

  -- 3. the form as a whole, for senders without a confirmed account
  if _l.overall_max is not null then
    if _form = 'newsletter' then
      select count(*) into _n from public.newsletter_subscribers s
       where s.status = 'pending' and s.created_at > now() - _l.overall_window;
    else
      execute format('select count(*) from public.%I t where ' || _guest || ' and t.created_at > $1', _table)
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
     where r.event_id = _event_id and (r.user_id is null or not exists (select 1 from auth.users u where u.id = r.user_id and u.email_confirmed_at is not null))
       and r.created_at > now() - _l.per_event_window;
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
     where r.email = _mail and (r.user_id is null or not exists (select 1 from auth.users u where u.id = r.user_id and u.email_confirmed_at is not null))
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
       where r.event_id = _event_id and (r.user_id is null or not exists (select 1 from auth.users u where u.id = r.user_id and u.email_confirmed_at is not null))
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
