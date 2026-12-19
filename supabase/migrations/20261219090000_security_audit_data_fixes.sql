-- =============================================================================
-- 20261219090000_security_audit_data_fixes.sql
-- Fixes for the data-security audit of 2026-12-18 (see docs/SECURITY.md):
--   1. sec-data-payment-events-token-leak         billing token + ITN signature moved out of
--                                                  payment_events.payload into service_role-only
--                                                  payment_event_secrets
--   2. sec-data-testimony-image-repoint           moderators can no longer attach another file /
--                                                  video to a testimony; a public testimony image must
--                                                  live in the author's own folder
--   3. sec-data-newsletter-resubscribe-forged-consent
--                                                  an unsubscribed address is re-subscribed only by its
--                                                  verified owner; clients can never flip it back
--   4. sec-data-event-registration-squatting      the verified email owner replaces a registration
--                                                  someone else made with their address; duplicates are
--                                                  accepted silently (no 23505 attendance oracle);
--                                                  guests may book at most 5 places
--   5. sec-data-newsletter-enumeration            no direct client INSERT into newsletter_subscribers
--                                                  (except member managers); the RPC is the only way in
--   6. sec-data-finance-forge-processed-refund    finance INSERTs into refund_requests are sanitised
--                                                  like their UPDATEs
-- =============================================================================

-- ---------------------------------------------------------------- shared helper
-- The caller's auth email, but only once it has been confirmed. Used where owning an
-- address grants something (re-subscribing it, replacing a registration made with it).
create or replace function public.current_user_verified_email()
returns text
language sql stable security definer
set search_path = ''
as $$
  select lower(u.email::text) from auth.users u
  where u.id = auth.uid() and u.email_confirmed_at is not null
$$;
revoke execute on function public.current_user_verified_email() from public, anon;
grant execute on function public.current_user_verified_email() to authenticated, service_role;

-- =============================================================================
-- 1. payment_events: gateway secrets never readable by finance staff
-- =============================================================================
-- Payload keys that are gateway secrets. `token` is the PayFast recurring billing token
-- (the same value as subscription_provider_tokens.token). `signature` is an MD5 over the
-- fields plus the merchant passphrase, so together with the other fields it allows an
-- offline guess at the passphrase. Both are needed only to re-verify a stored event,
-- which the payment functions do as service_role.
create table public.payment_event_secrets (
  payment_event_id  uuid primary key references public.payment_events (id) on delete cascade,
  fields            jsonb not null default '{}'::jsonb check (jsonb_typeof(fields) = 'object'),
  created_at        timestamptz not null default now()
);
alter table public.payment_event_secrets enable row level security;
-- No policies: service_role only (like subscription_provider_tokens).
revoke all on public.payment_event_secrets from anon, authenticated;
grant all on public.payment_event_secrets to service_role;

-- Existing rows: move the secrets out, then strip them from the readable payload.
insert into public.payment_event_secrets (payment_event_id, fields)
select e.id,
       (select jsonb_object_agg(k, e.payload -> k) from unnest(array['token', 'signature']) k where e.payload ? k)
from public.payment_events e
where e.payload ?| array['token', 'signature']
on conflict (payment_event_id) do update set fields = public.payment_event_secrets.fields || excluded.fields;
update public.payment_events
   set payload = payload - array['token', 'signature']
 where payload ?| array['token', 'signature'];

-- Every future write (webhook, rejected notifications, anything else) is redacted the same
-- way, whatever the writer sends. AFTER trigger so the secrets row is only written for rows
-- that were really inserted (upserts with ON CONFLICT DO NOTHING fire BEFORE triggers too).
create or replace function public.tg_payment_events_redact()
returns trigger
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
declare
  _secret jsonb;
begin
  if not (new.payload ?| array['token', 'signature']) then
    return null;
  end if;
  select jsonb_object_agg(k, new.payload -> k) into _secret
    from unnest(array['token', 'signature']) k where new.payload ? k;
  insert into public.payment_event_secrets (payment_event_id, fields)
  values (new.id, _secret)
  on conflict (payment_event_id) do update set fields = public.payment_event_secrets.fields || excluded.fields;
  update public.payment_events set payload = payload - array['token', 'signature'] where id = new.id;
  return null;
end
$$;

create trigger payment_events_redact
  after insert or update of payload on public.payment_events
  for each row execute function public.tg_payment_events_redact();
revoke execute on function public.tg_payment_events_redact() from public, anon, authenticated;

-- =============================================================================
-- 2. testimonies: moderators cannot publish someone else's image
-- =============================================================================
create or replace function public.tg_testimonies_protect()
returns trigger
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
declare
  _moderator boolean := (not public.is_client_role()) or public.can_manage_prayer();
begin
  new.email := nullif(lower(btrim(new.email)), '');
  new.submitter_name := btrim(new.submitter_name);

  if tg_op = 'INSERT' then
    if public.is_client_role() then
      new.user_id := auth.uid();
      new.status := 'pending';
      new.review_note := null;
      new.reviewed_by := null;
      new.reviewed_at := null;
      new.published_at := null;
      new.is_featured := false;
      new.created_at := now();
    end if;
    -- an uploaded image must live in the submitter's own folder: <uid>/<file>
    if new.image_path is not null and public.is_client_role()
       and split_part(new.image_path, '/', 1) <> coalesce(auth.uid()::text, '') then
      raise exception 'image_path must be inside your own upload folder' using errcode = '42501';
    end if;
    -- rows created already approved (service_role imports / admin tooling) are published now
    if new.status = 'approved' and new.published_at is null then
      new.published_at := now();
    end if;
    return new;
  end if;

  -- UPDATE
  if not _moderator then
    -- submitter editing a pending testimony: moderation fields frozen
    new.id := old.id;
    new.user_id := old.user_id;
    new.status := old.status;
    new.review_note := old.review_note;
    new.reviewed_by := old.reviewed_by;
    new.reviewed_at := old.reviewed_at;
    new.published_at := old.published_at;
    new.is_featured := old.is_featured;
    new.created_at := old.created_at;
    if new.image_path is distinct from old.image_path and new.image_path is not null
       and split_part(new.image_path, '/', 1) <> coalesce(auth.uid()::text, '') then
      raise exception 'image_path must be inside your own upload folder' using errcode = '42501';
    end if;
  elsif public.is_client_role() then
    -- moderators may not rewrite the author's words or consent choices
    new.user_id := old.user_id;
    new.submitter_name := old.submitter_name;
    new.email := old.email;
    new.body := old.body;
    new.consent_to_publish := old.consent_to_publish;
    new.name_display := old.name_display;
    new.created_at := old.created_at;
    -- ...nor attach media the author did not submit (that would publish another person's
    -- private upload under this author's consent). Removing the author's image/video is allowed.
    if new.image_path is distinct from old.image_path and new.image_path is not null then
      raise exception 'Moderators can remove a testimony image but not attach a different one' using errcode = '42501';
    end if;
    if new.video_url is distinct from old.video_url and new.video_url is not null then
      raise exception 'Moderators can remove a testimony video link but not change it' using errcode = '42501';
    end if;
  end if;

  if new.status is distinct from old.status then
    new.reviewed_by := coalesce(auth.uid(), new.reviewed_by);
    new.reviewed_at := now();
    if new.status = 'approved' and new.published_at is null then
      new.published_at := now();
    end if;
  end if;
  return new;
end
$$;
revoke execute on function public.tg_testimonies_protect() from public, anon, authenticated;

-- A testimony image is public only when it is in the folder of the testimony's own author.
create or replace function public.is_public_testimony_image(object_name text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.testimonies t
    where t.image_path = object_name
      and t.user_id is not null
      and split_part(object_name, '/', 1) = t.user_id::text
      and t.status = 'approved' and t.consent_to_publish
      and t.published_at is not null and t.published_at <= now()
  )
$$;
grant execute on function public.is_public_testimony_image(text) to anon, authenticated, service_role;

-- The public view shows the same rule: an image path outside the author's folder is hidden.
create or replace view public.public_testimonies
with (security_barrier = true)
as
select
  t.id,
  case t.name_display
    when 'anonymous' then 'Anonymous'
    when 'first_name_only' then split_part(t.submitter_name, ' ', 1)
    else t.submitter_name
  end as display_name,
  t.title,
  t.body,
  case when t.user_id is not null and split_part(t.image_path, '/', 1) = t.user_id::text
       then t.image_path end as image_path,
  t.video_url,
  t.is_featured,
  t.published_at
from public.testimonies t
where t.status = 'approved'
  and t.consent_to_publish
  and t.published_at is not null
  and t.published_at <= now();

-- =============================================================================
-- 3 + 5. newsletter: no forged re-subscription, no membership oracle
-- =============================================================================
-- 5: the RPC is the only client way in. Member managers keep a direct INSERT (admin tooling).
drop policy if exists "newsletter_subscribers: anyone subscribes" on public.newsletter_subscribers;
create policy "newsletter_subscribers: member managers insert"
  on public.newsletter_subscribers for insert to authenticated
  with check ((select public.can_manage_members()));
revoke insert on public.newsletter_subscribers from anon;

-- 3: no client (staff included) can turn an opt-out back into a subscription; consent is
-- only re-recorded by subscribe_newsletter for the address's verified owner.
create or replace function public.tg_newsletter_protect()
returns trigger
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
begin
  new.email := lower(btrim(new.email));
  new.full_name := nullif(btrim(new.full_name), '');
  if tg_op = 'INSERT' and public.is_client_role() and not public.can_manage_members() then
    new.user_id := auth.uid();
    new.status := 'subscribed';
    new.consent_at := now();
    new.unsubscribe_token := gen_random_uuid();
    new.unsubscribed_at := null;
    new.created_at := now();
  end if;
  if tg_op = 'UPDATE' then
    new.unsubscribe_token := old.unsubscribe_token;
    if public.is_client_role() then
      new.consent_at := old.consent_at;
      if new.status = 'subscribed' and old.status <> 'subscribed' then
        raise exception 'Only the subscriber can re-subscribe an address that unsubscribed' using errcode = '42501';
      end if;
    end if;
    if new.status = 'unsubscribed' and old.status <> 'unsubscribed' then
      new.unsubscribed_at := now();
    elsif new.status = 'subscribed' and old.status <> 'subscribed' then
      new.unsubscribed_at := null;
      new.consent_at := now();
    end if;
  end if;
  return new;
end
$$;
revoke execute on function public.tg_newsletter_protect() from public, anon, authenticated;

-- Idempotent and silent: the same (void) result whether the address is new, already
-- subscribed, or unsubscribed, so it reveals nothing. A row that exists is changed only
-- when the caller is signed in with that address verified: then an opt-out is reversed
-- (fresh consent_at) and the row is linked to the account. Anyone else changes nothing.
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
begin
  if not public.is_valid_email(_email) then
    raise exception 'Please enter a valid email address' using errcode = '22023';
  end if;
  _owner := coalesce(auth.uid() is not null and public.current_user_verified_email() = _email, false);

  insert into public.newsletter_subscribers (email, full_name, user_id, source)
  values (_email, _name, case when _owner then auth.uid() end,
          coalesce(nullif(subscribe_newsletter.source, ''), 'website'))
  on conflict (email) do nothing;
  if found or not _owner then
    return;
  end if;

  update public.newsletter_subscribers s
     set status = 'subscribed',
         full_name = coalesce(s.full_name, _name),
         user_id = coalesce(s.user_id, auth.uid())
   where s.email = _email;
end
$$;
revoke execute on function public.subscribe_newsletter(text, text, text) from public;
grant execute on function public.subscribe_newsletter(text, text, text) to anon, authenticated, service_role;

-- =============================================================================
-- 4. event registrations: no squatting / lockout, no attendance oracle
-- =============================================================================
-- Called only from tg_event_registrations_protect (refuses direct RPC calls, so its answer
-- cannot be used to test whether an address is registered). For an active registration of
-- (event, email) that is not the caller's own:
--   * the caller is signed in and that email is their verified address -> it is cancelled
--     (the owner of the address replaces whoever registered it) and 'released' is returned
--   * otherwise -> 'taken'
-- 'own' = the caller's own registration; 'none' = no active registration.
create or replace function public.event_registration_resolve_conflict(target_event_id uuid, target_email text)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  _id uuid;
  _user uuid;
begin
  if pg_trigger_depth() = 0 then
    raise exception 'Internal function' using errcode = '42501';
  end if;
  select r.id, r.user_id into _id, _user
    from public.event_registrations r
   where r.event_id = target_event_id and lower(r.email) = lower(btrim(target_email)) and r.status <> 'cancelled'
   for update;
  if not found then
    return 'none';
  end if;
  if _user is not null and _user = auth.uid() then
    return 'own';
  end if;
  if auth.uid() is not null and public.current_user_verified_email() = lower(btrim(target_email)) then
    update public.event_registrations set status = 'cancelled' where id = _id;
    return 'released';
  end if;
  return 'taken';
end
$$;
revoke execute on function public.event_registration_resolve_conflict(uuid, text) from public;
-- the protect trigger runs as the caller (invoker), so the API roles need EXECUTE
grant execute on function public.event_registration_resolve_conflict(uuid, text) to anon, authenticated, service_role;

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
      -- guests (no verified identity) may hold at most 5 places per registration
      if auth.uid() is null and new.attendees_count > 5 then
        raise exception 'Guests can register up to 5 people. Sign in to register a larger group.' using errcode = '23514';
      end if;
      -- an address someone else already registered: its verified owner replaces that
      -- registration; anyone else gets the same success response but nothing is stored
      if public.event_registration_resolve_conflict(new.event_id, new.email) = 'taken' then
        return null;
      end if;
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
revoke execute on function public.tg_event_registrations_protect() from public, anon, authenticated;

-- =============================================================================
-- 6. refund_requests: finance inserts are sanitised too
-- =============================================================================
create or replace function public.tg_refund_requests_protect()
returns trigger
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
declare
  _finance boolean := (not public.is_client_role()) or public.can_manage_finance();
  _amount bigint;
  _owner uuid;
begin
  if tg_op = 'INSERT' then
    if public.is_client_role() and not public.can_manage_finance() then
      new.requested_by := auth.uid();
      new.status := 'requested';
      new.reviewed_by := null;
      new.reviewed_at := null;
      new.review_note := null;
      new.processed_at := null;
      new.provider_refund_id := null;
      new.created_at := now();
    elsif public.is_client_role() then
      -- finance staff: 'processed' and the gateway fields are set only by the payment service
      if new.status = 'processed' then
        raise exception 'Only the payment service can mark a refund processed' using errcode = '42501';
      end if;
      -- may record a request on the donor's behalf; any other requester becomes the caller
      select d.user_id into _owner from public.donations d where d.id = new.donation_id;
      if new.requested_by is null or new.requested_by is distinct from _owner then
        new.requested_by := auth.uid();
      end if;
      -- a request created already reviewed is reviewed by the caller, now
      if new.status in ('approved', 'rejected') then
        new.reviewed_by := auth.uid();
        new.reviewed_at := now();
      else
        new.reviewed_by := null;
        new.reviewed_at := null;
      end if;
      new.processed_at := null;
      new.provider_refund_id := null;
      new.created_at := now();
    end if;
  else
    if not _finance then
      raise exception 'Not authorised' using errcode = '42501';
    end if;
    new.donation_id := old.donation_id;
    new.requested_by := old.requested_by;
    new.created_at := old.created_at;
    -- 'processed' is set only by the refund edge function (service_role) after the gateway confirms
    if public.is_client_role() then
      if new.status = 'processed' and old.status <> 'processed' then
        raise exception 'Only the payment service can mark a refund processed' using errcode = '42501';
      end if;
      new.processed_at := old.processed_at;
      new.provider_refund_id := old.provider_refund_id;
      -- the reviewer is stamped from the session below, never taken from the client
      new.reviewed_by := old.reviewed_by;
      new.reviewed_at := old.reviewed_at;
    end if;
    if new.status is distinct from old.status then
      if new.status in ('approved', 'rejected') then
        new.reviewed_by := coalesce(auth.uid(), new.reviewed_by);
        new.reviewed_at := now();
      elsif new.status = 'processed' then
        new.processed_at := coalesce(new.processed_at, now());
      end if;
    end if;
  end if;

  -- amount may not exceed what is still refundable
  select d.amount_cents - d.refunded_amount_cents into _amount
    from public.donations d where d.id = new.donation_id;
  if new.amount_cents is not null and _amount is not null and new.amount_cents > _amount then
    raise exception 'Refund amount exceeds the refundable amount' using errcode = '23514';
  end if;
  return new;
end
$$;
revoke execute on function public.tg_refund_requests_protect() from public, anon, authenticated;
