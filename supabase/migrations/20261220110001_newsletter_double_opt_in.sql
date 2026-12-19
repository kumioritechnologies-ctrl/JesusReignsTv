-- =============================================================================
-- 20261220110001_newsletter_double_opt_in.sql
-- Newsletter double opt-in (docs/SECURITY.md "Newsletter double opt-in (POPIA)").
--
--   * A new address is stored as 'pending'. It becomes 'subscribed' only when the person
--     presses the button on the page the emailed link opens (confirm_newsletter).
--     A pending address receives the confirmation email and nothing else.
--   * The link carries a random 244-bit token. Only its SHA-256 hash is stored
--     (newsletter_confirmations, service_role only), it expires after 48 hours and
--     works once.
--   * Someone who unsubscribed can come back by themselves: entering the address in the
--     newsletter form again sends a fresh confirmation link. The address stays
--     'unsubscribed' until that link is confirmed, so a stranger still cannot override
--     an opt-out (sec-data-newsletter-resubscribe-forged-consent stays fixed).
--   * A signed-in member whose VERIFIED account address is the one being subscribed has
--     already proven they own it: they are subscribed at once, as before.
--   * No client, staff included, can create a confirmed subscription for someone else:
--     a row inserted by staff starts 'pending' and the person is emailed the link.
--
-- Addresses subscribed before this migration stay subscribed (confirmed_at is null for
-- them: they were accepted under single opt-in).
-- =============================================================================

alter table public.newsletter_subscribers
  add column if not exists confirmed_at timestamptz;

comment on column public.newsletter_subscribers.confirmed_at is
  'When the person confirmed the address (emailed link, or a verified account). Null: pending, or subscribed before double opt-in.';

-- ---------------------------------------------------------------- tokens
-- One row per subscriber: the latest confirmation link. Never readable by any client.
create table public.newsletter_confirmations (
  subscriber_id  uuid primary key references public.newsletter_subscribers (id) on delete cascade,
  token_hash     text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at     timestamptz not null,
  used_at        timestamptz,
  created_at     timestamptz not null default now()
);

alter table public.newsletter_confirmations enable row level security;
-- No policies: only service_role (BYPASSRLS) and the SECURITY DEFINER functions below touch it.
revoke all on public.newsletter_confirmations from anon, authenticated;
grant all on public.newsletter_confirmations to service_role;

-- SHA-256 of a confirmation token, as lower-case hex. Core functions only (no pgcrypto).
create or replace function public.newsletter_token_hash(token text)
returns text
language sql immutable
set search_path = ''
as $$ select encode(sha256(convert_to(token, 'UTF8')), 'hex') $$;

-- Issue (or replace) the confirmation link for a subscriber and queue the email.
-- Throttled: an address that was sent a link in the last 10 minutes is not sent another,
-- so the form cannot be used to flood a mailbox (the email worker also limits
-- newsletter_confirm per recipient per day; docs/EMAILS.md §4a).
create or replace function public.newsletter_issue_confirmation(target_subscriber_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  _s public.newsletter_subscribers;
  _token text;
  _expires timestamptz := now() + interval '48 hours';
begin
  select * into _s from public.newsletter_subscribers s where s.id = target_subscriber_id for update;
  if not found or _s.status = 'subscribed' then
    return;
  end if;
  if exists (
    select 1 from public.newsletter_confirmations c
     where c.subscriber_id = _s.id and c.used_at is null and c.created_at > now() - interval '10 minutes'
  ) then
    return;
  end if;

  -- Two v4 UUIDs = 244 random bits, 64 hex characters. Only the hash is stored.
  _token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.newsletter_confirmations (subscriber_id, token_hash, expires_at)
  values (_s.id, public.newsletter_token_hash(_token), _expires)
  on conflict (subscriber_id) do update
     set token_hash = excluded.token_hash, expires_at = excluded.expires_at, used_at = null, created_at = now();

  perform public.enqueue_email(
    'newsletter_confirm', _s.email, _s.full_name,
    jsonb_build_object('confirm_token', _token, 'expires_at', _expires),
    'newsletter_subscribers', _s.id
  );
end
$$;
revoke execute on function public.newsletter_issue_confirmation(uuid) from public, anon, authenticated;
grant execute on function public.newsletter_issue_confirmation(uuid) to service_role;

-- ---------------------------------------------------------------- row guard
create or replace function public.tg_newsletter_protect()
returns trigger
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
begin
  new.email := lower(btrim(new.email));
  new.full_name := nullif(btrim(new.full_name), '');
  if tg_op = 'INSERT' and public.is_client_role() then
    if not public.can_manage_members() then
      new.user_id := auth.uid();
    end if;
    -- Nobody subscribes an address on its owner's behalf. Staff may record an opt-out
    -- ('unsubscribed'); anything else starts unconfirmed and the owner is emailed the link.
    if new.status is distinct from 'unsubscribed' then
      new.status := 'pending';
    end if;
    new.consent_at := now();
    new.confirmed_at := null;
    new.unsubscribe_token := gen_random_uuid();
    new.unsubscribed_at := case when new.status = 'unsubscribed' then now() end;
    new.created_at := now();
  end if;
  if tg_op = 'UPDATE' then
    new.unsubscribe_token := old.unsubscribe_token;
    if public.is_client_role() then
      -- consent, confirmation and the address they belong to are not editable by clients
      new.email := old.email;
      new.consent_at := old.consent_at;
      new.confirmed_at := old.confirmed_at;
      if new.status is distinct from old.status and new.status <> 'unsubscribed' then
        raise exception 'Only the subscriber can confirm or re-subscribe an address' using errcode = '42501';
      end if;
    end if;
    if new.status = 'unsubscribed' and old.status <> 'unsubscribed' then
      new.unsubscribed_at := now();
    elsif new.status = 'subscribed' and old.status <> 'subscribed' then
      new.unsubscribed_at := null;
      new.consent_at := now();
      new.confirmed_at := now();
    end if;
  end if;
  return new;
end
$$;
revoke execute on function public.tg_newsletter_protect() from public, anon, authenticated;

-- Welcome on becoming subscribed; confirmation link for a row that starts pending.
create or replace function public.tg_newsletter_notify()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if new.status = 'subscribed' and (tg_op = 'INSERT' or old.status <> 'subscribed') then
    perform public.enqueue_email(
      'newsletter_welcome', new.email, new.full_name,
      jsonb_build_object('unsubscribe_token', new.unsubscribe_token),
      'newsletter_subscribers', new.id
    );
  elsif tg_op = 'INSERT' and new.status = 'pending' then
    perform public.newsletter_issue_confirmation(new.id);
  end if;
  return null;
end
$$;
revoke execute on function public.tg_newsletter_notify() from public, anon, authenticated;

-- ---------------------------------------------------------------- subscribe
-- Idempotent and silent: the same (void) result whatever the state of the address, so
-- it reveals nothing about who is on the list.
--   new address                -> stored 'pending' + confirmation email
--   pending or unsubscribed    -> a fresh confirmation email (throttled); the row is not changed
--   subscribed                 -> nothing
--   caller's own verified address (signed in) -> subscribed at once, linked to the account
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

-- ---------------------------------------------------------------- confirm
-- Called by the /newsletter/confirm page when the visitor presses the button.
--   'confirmed' the address is now (or already was, through this same link) subscribed
--   'expired'   the link is too old, was replaced by a newer one's use, or the person has
--               unsubscribed since: they should ask for a new link
--   'invalid'   not a link we issued
create or replace function public.confirm_newsletter(token text)
returns text
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  _c public.newsletter_confirmations;
  _status public.newsletter_status;
begin
  if confirm_newsletter.token is null or confirm_newsletter.token !~ '^[0-9a-f]{64}$' then
    return 'invalid';
  end if;
  select * into _c from public.newsletter_confirmations c
   where c.token_hash = public.newsletter_token_hash(confirm_newsletter.token)
   for update;
  if not found then
    return 'invalid';
  end if;
  select s.status into _status from public.newsletter_subscribers s where s.id = _c.subscriber_id for update;
  if _c.used_at is not null then
    -- pressing the button twice is fine; a used link never re-subscribes someone who left since
    return case when _status = 'subscribed' then 'confirmed' else 'expired' end;
  end if;
  if _c.expires_at < now() then
    return 'expired';
  end if;
  update public.newsletter_confirmations c set used_at = now() where c.subscriber_id = _c.subscriber_id;
  if _status <> 'subscribed' then
    update public.newsletter_subscribers s set status = 'subscribed' where s.id = _c.subscriber_id;
  end if;
  return 'confirmed';
end
$$;
revoke execute on function public.confirm_newsletter(text) from public;
grant execute on function public.confirm_newsletter(text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------- housekeeping
-- The confirmation token is in the queued email's payload (service_role only) because the
-- worker needs it to build the link. Once the email is sent or cancelled it is removed, so
-- the database keeps only the hash.
create or replace function public.tg_email_outbox_scrub()
returns trigger
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
begin
  if new.template_key = 'newsletter_confirm' and new.status in ('sent', 'cancelled') and new.payload ? 'confirm_token' then
    new.payload := new.payload - 'confirm_token';
  end if;
  return new;
end
$$;
revoke execute on function public.tg_email_outbox_scrub() from public, anon, authenticated;

drop trigger if exists email_outbox_scrub on public.email_outbox;
create trigger email_outbox_scrub
  before update of status on public.email_outbox
  for each row execute function public.tg_email_outbox_scrub();

-- Addresses that were never confirmed are personal data we have no reason to keep.
-- Deletes 'pending' subscribers older than max_age_days whose link has expired, and
-- used/expired links of the same age. Run from the scheduled maintenance call
-- (process-email-outbox/maintenance; docs/EMAILS.md §7). Returns the subscribers deleted.
create or replace function public.purge_unconfirmed_newsletter(max_age_days integer default 30)
returns integer
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  _n integer;
  _cutoff timestamptz;
begin
  if max_age_days is null or max_age_days < 3 or max_age_days > 3650 then
    raise exception 'max_age_days must be between 3 and 3650' using errcode = '22023';
  end if;
  _cutoff := now() - make_interval(days => max_age_days);

  delete from public.newsletter_subscribers s
   where s.status = 'pending'
     and s.created_at < _cutoff
     and not exists (
       select 1 from public.newsletter_confirmations c
        where c.subscriber_id = s.id and c.used_at is null and c.expires_at >= now()
     );
  get diagnostics _n = row_count;

  delete from public.newsletter_confirmations c
   where coalesce(c.used_at, c.expires_at) < _cutoff;
  return _n;
end
$$;
revoke execute on function public.purge_unconfirmed_newsletter(integer) from public, anon, authenticated;
grant execute on function public.purge_unconfirmed_newsletter(integer) to service_role;
