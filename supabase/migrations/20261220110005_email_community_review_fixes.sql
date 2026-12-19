-- =============================================================================
-- 20261220110005_email_community_review_fixes.sql
-- Fixes from the review of the email and community work (2026122011000x).
--
--   1. A confirmation link issued BEFORE the person last unsubscribed is dead. Before
--      this, a link that was never used (the address was confirmed another way, for
--      example by its signed-in owner) stayed valid for its 48 hours and could put the
--      address back on the list after an unsubscribe.
--   2. An unsubscribe is for the address, not for one database row:
--        * a giver's partner-updates link switches off every guest partner record with
--          that address (duplicate records used to keep the address in the audience);
--        * a member's partner-updates link also switches off guest partner records
--          with the member's address;
--        * the newsletter and a member's "ministry updates" preference are the same
--          emails to the reader, so opting out of one opts the same address out of
--          the other. Before this, someone on both lists who unsubscribed was told
--          they would get no more ministry update emails and then got the next one
--          through the other list.
--   3. Two internal helper functions were callable through the API. Harmless, but
--      nothing outside the database needs them.
-- =============================================================================

-- ---------------------------------------------------------------- 1. confirmation links
-- Same as 20261220110001, except that a link from before the last unsubscribe does not
-- count for the 10 minute throttle (it no longer works, so a new one must be sent).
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
       and not (_s.status = 'unsubscribed' and _s.unsubscribed_at is not null and c.created_at < _s.unsubscribed_at)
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

-- Same as 20261220110001, plus: 'expired' for a link issued before the last unsubscribe.
create or replace function public.confirm_newsletter(token text)
returns text
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  _c public.newsletter_confirmations;
  _status public.newsletter_status;
  _unsubscribed_at timestamptz;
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
  select s.status, s.unsubscribed_at into _status, _unsubscribed_at
    from public.newsletter_subscribers s where s.id = _c.subscriber_id for update;
  if _c.used_at is not null then
    -- pressing the button twice is fine; a used link never re-subscribes someone who left since
    return case when _status = 'subscribed' then 'confirmed' else 'expired' end;
  end if;
  if _c.expires_at < now() then
    return 'expired';
  end if;
  if _status = 'unsubscribed' and _unsubscribed_at is not null and _c.created_at < _unsubscribed_at then
    -- the person unsubscribed after this link was sent: only a link they ask for afterwards counts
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

-- ---------------------------------------------------------------- 2. unsubscribing an address
-- True when something was switched off; false when the token is unknown or there was
-- nothing left to switch off. Only ever switches things OFF, and only for the address
-- the token was emailed to.
create or replace function public.unsubscribe_email_list(token uuid, list text default 'newsletter')
returns boolean
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  _t public.email_list_tokens;
  _email text;
  _changed boolean := false;
begin
  if unsubscribe_email_list.list is null or unsubscribe_email_list.list = 'newsletter' then
    select lower(s.email) into _email from public.newsletter_subscribers s
     where s.unsubscribe_token = unsubscribe_email_list.token;
    if not found then
      return false;
    end if;
    _changed := public.unsubscribe_newsletter(unsubscribe_email_list.token);
    -- the same emails reach a member through their "ministry updates" preference
    update public.profiles p set pref_ministry_updates = false
     where lower(p.email) = _email and p.pref_ministry_updates;
    return _changed or found;
  end if;
  if unsubscribe_email_list.list not in ('ministry', 'events', 'partners') then
    return false;
  end if;
  select * into _t from public.email_list_tokens t where t.token = unsubscribe_email_list.token;
  if not found then
    return false;
  end if;

  if _t.partner_id is not null then
    if unsubscribe_email_list.list <> 'partners' then
      return false;
    end if;
    select lower(pt.email) into _email from public.partners pt where pt.id = _t.partner_id;
    -- this record, and any other record of a giver without an account at the same address
    update public.partners pt set receive_updates = false
     where pt.receive_updates
       and (pt.id = _t.partner_id or (pt.user_id is null and lower(pt.email) = _email));
    return found;
  end if;

  select lower(p.email) into _email from public.profiles p where p.id = _t.user_id;
  if unsubscribe_email_list.list = 'ministry' then
    update public.profiles p set pref_ministry_updates = false where p.id = _t.user_id and p.pref_ministry_updates;
    _changed := found;
    -- the same emails reach this address through the newsletter
    update public.newsletter_subscribers s set status = 'unsubscribed'
     where s.email = _email and s.status = 'subscribed';
    _changed := _changed or found;
  elsif unsubscribe_email_list.list = 'events' then
    update public.profiles p set pref_event_updates = false where p.id = _t.user_id and p.pref_event_updates;
    _changed := found;
  else
    update public.profiles p set pref_partner_updates = false where p.id = _t.user_id and p.pref_partner_updates;
    _changed := found;
    update public.partners pt set receive_updates = false
     where pt.receive_updates
       and (pt.user_id = _t.user_id or (pt.user_id is null and lower(pt.email) = _email));
    _changed := _changed or found;
  end if;
  return _changed;
end
$$;
revoke execute on function public.unsubscribe_email_list(uuid, text) from public;
grant execute on function public.unsubscribe_email_list(uuid, text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------- 3. internal helpers
revoke execute on function public.newsletter_token_hash(text) from public, anon, authenticated;
grant execute on function public.newsletter_token_hash(text) to service_role;
revoke execute on function public.ministry_update_check_audiences(text[]) from public, anon, authenticated;
grant execute on function public.ministry_update_check_audiences(text[]) to service_role;
