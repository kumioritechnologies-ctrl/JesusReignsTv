-- =============================================================================
-- 20261220110004_ministry_updates.sql
-- Ministry updates: an email written by leadership and sent to people who asked for it.
--
--   * Who may send: super_admin and ministry_admin (can_send_updates()). Checked inside
--     every function here; the admin screen is only a convenience.
--   * Audiences (one or more per update):
--       newsletter  newsletter_subscribers with status 'subscribed' (confirmed; never 'pending')
--       ministry    members with profiles.pref_ministry_updates
--       events      members with profiles.pref_event_updates
--       partners    members with profiles.pref_partner_updates, and givers who ticked
--                   "partner updates" (partners.receive_updates). For a member who has a
--                   partner record, the partner record's choice is the one that counts.
--     Members count only with a verified email address and no pending account deletion.
--     One email per address per update, however many audiences the address is in.
--   * Sending: send_ministry_update() records the update (who, what, to whom, how many)
--     and queues the first batch into email_outbox; queue_ministry_update_batches(),
--     called by the email worker on every run, queues the rest. No client loop.
--   * Every email carries an unsubscribe link for the list the person is on
--     (unsubscribe_email_list), and the worker re-checks the choice just before sending
--     (email_list_still_wanted), so an opt-out made after queueing is honoured.
--   * The subject and body are plain text. They are stored once, on the update row; the
--     queued emails only reference it.
-- =============================================================================

create or replace function public.can_send_updates()
returns boolean language sql stable security definer set search_path = ''
as $$ select public.has_any_role(auth.uid(), array['super_admin', 'ministry_admin']::public.app_role[]) $$;
grant execute on function public.can_send_updates() to anon, authenticated, service_role;

-- ---------------------------------------------------------------- unsubscribe tokens
-- Newsletter subscribers already have newsletter_subscribers.unsubscribe_token. Members
-- and givers get one token each here, created the first time they are sent an update.
create table public.email_list_tokens (
  token       uuid primary key default gen_random_uuid(),
  user_id     uuid unique references auth.users (id) on delete cascade,
  partner_id  uuid unique references public.partners (id) on delete cascade,
  created_at  timestamptz not null default now(),
  constraint email_list_tokens_one_owner check (num_nonnulls(user_id, partner_id) = 1)
);
alter table public.email_list_tokens enable row level security;
-- No policies: service_role and the SECURITY DEFINER functions below only.
revoke all on public.email_list_tokens from anon, authenticated;
grant all on public.email_list_tokens to service_role;

-- ---------------------------------------------------------------- the record of what was sent
create table public.ministry_updates (
  id               uuid primary key default gen_random_uuid(),
  subject          text not null check (char_length(btrim(subject)) between 3 and 150 and subject !~ '[[:cntrl:]]'),
  body             text not null check (char_length(btrim(body)) between 10 and 10000),
  audiences        text[] not null check (
                     cardinality(audiences) between 1 and 4
                     and audiences <@ array['newsletter', 'ministry', 'events', 'partners']::text[]
                   ),
  status           text not null default 'queueing' check (status in ('queueing', 'queued')),
  recipient_count  integer not null check (recipient_count > 0),  -- the number the sender confirmed
  queued_count     integer not null default 0 check (queued_count >= 0),
  cursor_email     text not null default '',                      -- last address queued (batches go in address order)
  created_by       uuid references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  completed_at     timestamptz
);
create index ministry_updates_created_idx on public.ministry_updates (created_at desc);
create index ministry_updates_queueing_idx on public.ministry_updates (created_at) where status = 'queueing';

alter table public.ministry_updates enable row level security;

create policy "ministry_updates: senders read"
  on public.ministry_updates for select to authenticated
  using ((select public.can_send_updates()));
-- No INSERT/UPDATE/DELETE policy: an update is created only by send_ministry_update() and
-- cannot be edited or removed by any client, so the record of who sent what stays intact.

revoke all on public.ministry_updates from anon, authenticated;
grant select on public.ministry_updates to authenticated;
grant all on public.ministry_updates to service_role;

-- Also in the admin activity feed (who, when, the subject line).
create trigger ministry_updates_audit
  after insert or delete on public.ministry_updates
  for each row execute function public.tg_audit('newsletter', 'subject');

-- ---------------------------------------------------------------- audience
-- Everyone an update to these audiences would reach right now, one row per address.
-- `list` is the audience the address is counted under (the first that applies), which
-- decides the unsubscribe link it gets. Internal: returns addresses, so no client may call it.
create or replace function public.ministry_update_recipients(target_audiences text[])
returns table (email text, full_name text, list text, user_id uuid, partner_id uuid, newsletter_token uuid)
language sql stable security definer
set search_path = ''
as $$
  with members as (
    select p.id, p.email,
           nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), '') as full_name,
           p.pref_ministry_updates, p.pref_event_updates,
           -- a member's partner record, when they have one, carries their partner-updates choice
           coalesce(pt.receive_updates, p.pref_partner_updates) as wants_partner_updates
      from public.profiles p
      join auth.users u on u.id = p.id
      left join public.partners pt on pt.user_id = p.id
     where u.email_confirmed_at is not null
       and p.deletion_requested_at is null
       and p.email is not null
  ),
  candidates as (
    select s.email, s.full_name, 'newsletter'::text as list, 1 as priority,
           null::uuid as user_id, null::uuid as partner_id, s.unsubscribe_token as newsletter_token
      from public.newsletter_subscribers s
     where 'newsletter' = any (target_audiences) and s.status = 'subscribed'
    union all
    select m.email, m.full_name, 'ministry', 2, m.id, null, null
      from members m where 'ministry' = any (target_audiences) and m.pref_ministry_updates
    union all
    select m.email, m.full_name, 'events', 3, m.id, null, null
      from members m where 'events' = any (target_audiences) and m.pref_event_updates
    union all
    select m.email, m.full_name, 'partners', 4, m.id, null, null
      from members m where 'partners' = any (target_audiences) and m.wants_partner_updates
    union all
    select pt.email, pt.full_name, 'partners', 5, null, pt.id, null
      from public.partners pt
     where 'partners' = any (target_audiences)
       and pt.user_id is null and pt.receive_updates and pt.status <> 'inactive'
  )
  select distinct on (lower(c.email))
         lower(c.email), c.full_name, c.list, c.user_id, c.partner_id, c.newsletter_token
    from candidates c
   where public.is_valid_email(c.email)
   order by lower(c.email), c.priority
$$;
revoke execute on function public.ministry_update_recipients(text[]) from public, anon, authenticated;
grant execute on function public.ministry_update_recipients(text[]) to service_role;

create or replace function public.ministry_update_check_audiences(target_audiences text[])
returns void
language plpgsql immutable
set search_path = ''
as $$
begin
  if target_audiences is null or cardinality(target_audiences) < 1 or cardinality(target_audiences) > 4
     or not target_audiences <@ array['newsletter', 'ministry', 'events', 'partners']::text[] then
    raise exception 'Choose at least one audience: newsletter, ministry, events or partners' using errcode = '22023';
  end if;
end
$$;

-- The number shown to the sender before they confirm. Returns a count only, never addresses.
create or replace function public.count_ministry_update_recipients(audiences text[])
returns integer
language plpgsql stable security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.can_send_updates() then
    raise exception 'Only a ministry administrator can send ministry updates' using errcode = '42501';
  end if;
  perform public.ministry_update_check_audiences(count_ministry_update_recipients.audiences);
  return (select count(*)::integer from public.ministry_update_recipients(count_ministry_update_recipients.audiences));
end
$$;
revoke execute on function public.count_ministry_update_recipients(text[]) from public, anon;
grant execute on function public.count_ministry_update_recipients(text[]) to authenticated, service_role;

-- ---------------------------------------------------------------- queueing
-- Queue the next batch of one update into email_outbox. Batches go in address order from
-- cursor_email, and the dedupe key (update + address) means an address can never be
-- queued twice for the same update. Returns the number of emails queued by this call.
create or replace function public.queue_ministry_update_batch(target_update_id uuid, batch_size integer default 500)
returns integer
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  _u public.ministry_updates;
  _limit integer := least(greatest(coalesce(batch_size, 500), 1), 2000);
  _batch jsonb;
  _seen integer;
  _queued integer;
  _last text;
begin
  select * into _u from public.ministry_updates u where u.id = target_update_id for update skip locked;
  if not found or _u.status <> 'queueing' then
    return 0;
  end if;

  select coalesce(jsonb_agg(to_jsonb(b)), '[]'::jsonb), count(*)::integer, max(b.email)
    into _batch, _seen, _last
    from (
      select r.email, r.full_name, r.list, r.user_id, r.partner_id, r.newsletter_token
        from public.ministry_update_recipients(_u.audiences) r
       where r.email > _u.cursor_email
       order by r.email
       limit _limit
    ) b;

  -- everyone without a newsletter token needs a token for their unsubscribe link
  insert into public.email_list_tokens (user_id)
  select distinct b.user_id
    from jsonb_to_recordset(_batch) as b(user_id uuid, newsletter_token uuid)
   where b.newsletter_token is null and b.user_id is not null
  on conflict (user_id) do nothing;
  insert into public.email_list_tokens (partner_id)
  select distinct b.partner_id
    from jsonb_to_recordset(_batch) as b(partner_id uuid, newsletter_token uuid)
   where b.newsletter_token is null and b.partner_id is not null
  on conflict (partner_id) do nothing;

  insert into public.email_outbox (template_key, recipient_email, recipient_name, payload, related_table, related_id, dedupe_key)
  select 'ministry_update', b.email, left(b.full_name, 200),
         jsonb_build_object(
           'update_id', _u.id,
           'list', b.list,
           'unsubscribe_token', coalesce(b.newsletter_token, tu.token, tp.token)
         ),
         'ministry_updates', _u.id,
         'ministry_update:' || _u.id::text || ':' || md5(b.email)
    from jsonb_to_recordset(_batch)
           as b(email text, full_name text, list text, user_id uuid, partner_id uuid, newsletter_token uuid)
    left join public.email_list_tokens tu on tu.user_id = b.user_id
    left join public.email_list_tokens tp on tp.partner_id = b.partner_id
  on conflict (dedupe_key) do nothing;
  get diagnostics _queued = row_count;

  update public.ministry_updates u
     set queued_count = u.queued_count + _queued,
         cursor_email = coalesce(_last, u.cursor_email),
         status = case when _seen < _limit then 'queued' else 'queueing' end,
         completed_at = case when _seen < _limit then now() end
   where u.id = _u.id;
  return _queued;
end
$$;
revoke execute on function public.queue_ministry_update_batch(uuid, integer) from public, anon, authenticated;
grant execute on function public.queue_ministry_update_batch(uuid, integer) to service_role;

-- Called by the email worker on every run: continue any update that is still queueing.
-- Returns the number of emails queued.
create or replace function public.queue_ministry_update_batches(batch_size integer default 500, max_batches integer default 10)
returns integer
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  _total integer := 0;
  _left integer := least(greatest(coalesce(max_batches, 10), 1), 100);
  _id uuid;
  _n integer;
begin
  while _left > 0 loop
    select u.id into _id from public.ministry_updates u
     where u.status = 'queueing' order by u.created_at, u.id limit 1 for update skip locked;
    exit when not found;
    _n := public.queue_ministry_update_batch(_id, batch_size);
    _total := _total + _n;
    _left := _left - 1;
  end loop;
  return _total;
end
$$;
revoke execute on function public.queue_ministry_update_batches(integer, integer) from public, anon, authenticated;
grant execute on function public.queue_ministry_update_batches(integer, integer) to service_role;

-- ---------------------------------------------------------------- send
-- The only way an update is created. `update_id` is chosen by the caller so a repeated
-- request (double click, retry after a dropped connection) returns the first result
-- instead of sending twice. `expected_recipients` must be the count the sender was shown
-- and confirmed: if the audience has changed since, nothing is sent and they are asked to
-- look at the new number.
create or replace function public.send_ministry_update(
  update_id            uuid,
  subject              text,
  body                 text,
  audiences            text[],
  expected_recipients  integer
)
returns public.ministry_updates
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  _subject text := btrim(regexp_replace(coalesce(send_ministry_update.subject, ''), '\s+', ' ', 'g'));
  _body text := btrim(replace(coalesce(send_ministry_update.body, ''), E'\r\n', E'\n'));
  _audiences text[];
  _count integer;
  _u public.ministry_updates;
begin
  if auth.uid() is null or not public.can_send_updates() then
    raise exception 'Only a ministry administrator can send ministry updates' using errcode = '42501';
  end if;
  if send_ministry_update.update_id is null then
    raise exception 'update_id is required' using errcode = '22023';
  end if;

  -- Serialise on the id, then answer a repeat of the same request with the first result.
  perform pg_advisory_xact_lock(hashtextextended('ministry_update:' || send_ministry_update.update_id::text, 0));
  select * into _u from public.ministry_updates u where u.id = send_ministry_update.update_id;
  if found then
    if _u.created_by is distinct from auth.uid() then
      raise exception 'This update was sent by someone else' using errcode = '42501';
    end if;
    return _u;
  end if;

  perform public.ministry_update_check_audiences(send_ministry_update.audiences);
  select array_agg(distinct a order by a) into _audiences from unnest(send_ministry_update.audiences) a;
  if char_length(_subject) < 3 or char_length(_subject) > 150 then
    raise exception 'The subject must be between 3 and 150 characters' using errcode = '22023';
  end if;
  if char_length(_body) < 10 or char_length(_body) > 10000 then
    raise exception 'The message must be between 10 and 10,000 characters' using errcode = '22023';
  end if;

  select count(*)::integer into _count from public.ministry_update_recipients(_audiences);
  if _count = 0 then
    raise exception 'Nobody in the chosen audience can be emailed right now' using errcode = 'P0001', hint = 'no_recipients';
  end if;
  if send_ministry_update.expected_recipients is distinct from _count then
    raise exception 'The audience has changed: this update would now go to % people', _count
      using errcode = 'P0001', hint = 'recipient_count_changed';
  end if;

  insert into public.ministry_updates (id, subject, body, audiences, recipient_count, created_by)
  values (send_ministry_update.update_id, _subject, _body, _audiences, _count, auth.uid())
  returning * into _u;

  perform public.queue_ministry_update_batch(_u.id, 500);
  select * into _u from public.ministry_updates u where u.id = _u.id;
  return _u;
end
$$;
revoke execute on function public.send_ministry_update(uuid, text, text, text[], integer) from public, anon;
grant execute on function public.send_ministry_update(uuid, text, text, text[], integer) to authenticated, service_role;

-- Delivery progress for the admin screen: counts only.
create or replace function public.get_ministry_update_delivery(update_ids uuid[])
returns table (update_id uuid, waiting bigint, sent bigint, failed bigint, not_sent bigint)
language plpgsql stable security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.can_send_updates() then
    raise exception 'Only a ministry administrator can see ministry updates' using errcode = '42501';
  end if;
  return query
  select o.related_id,
         count(*) filter (where o.status in ('pending', 'sending')),
         count(*) filter (where o.status = 'sent'),
         count(*) filter (where o.status = 'failed'),
         count(*) filter (where o.status = 'cancelled')
    from public.email_outbox o
   where o.related_table = 'ministry_updates'
     and o.template_key = 'ministry_update'
     and o.related_id = any (coalesce(get_ministry_update_delivery.update_ids, '{}'::uuid[]))
   group by o.related_id;
end
$$;
revoke execute on function public.get_ministry_update_delivery(uuid[]) from public, anon;
grant execute on function public.get_ministry_update_delivery(uuid[]) to authenticated, service_role;

-- ---------------------------------------------------------------- opting out
-- Does the owner of this unsubscribe token still want emails for this list?
-- Used by the email worker just before each send.
create or replace function public.email_list_still_wanted(token uuid, list text)
returns boolean
language plpgsql stable security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  _t public.email_list_tokens;
begin
  if email_list_still_wanted.list = 'newsletter' then
    return exists (
      select 1 from public.newsletter_subscribers s
       where s.unsubscribe_token = email_list_still_wanted.token and s.status = 'subscribed'
    );
  end if;
  select * into _t from public.email_list_tokens t where t.token = email_list_still_wanted.token;
  if not found then
    return false;
  end if;
  if _t.partner_id is not null then
    return email_list_still_wanted.list = 'partners' and exists (
      select 1 from public.partners pt
       where pt.id = _t.partner_id and pt.user_id is null and pt.receive_updates and pt.status <> 'inactive'
    );
  end if;
  return exists (
    select 1
      from public.profiles p
      join auth.users u on u.id = p.id
      left join public.partners pt on pt.user_id = p.id
     where p.id = _t.user_id
       and u.email_confirmed_at is not null
       and p.deletion_requested_at is null
       and case email_list_still_wanted.list
             when 'ministry' then p.pref_ministry_updates
             when 'events' then p.pref_event_updates
             when 'partners' then coalesce(pt.receive_updates, p.pref_partner_updates)
             else false
           end
  );
end
$$;
revoke execute on function public.email_list_still_wanted(uuid, text) from public, anon, authenticated;
grant execute on function public.email_list_still_wanted(uuid, text) to service_role;

-- The unsubscribe link in every ministry update (and the one-click List-Unsubscribe
-- request mail providers send). True when something was switched off; false when the
-- token is unknown or the person had already opted out. Works without signing in.
create or replace function public.unsubscribe_email_list(token uuid, list text default 'newsletter')
returns boolean
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  _t public.email_list_tokens;
  _changed boolean := false;
begin
  if unsubscribe_email_list.list is null or unsubscribe_email_list.list = 'newsletter' then
    return public.unsubscribe_newsletter(unsubscribe_email_list.token);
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
    update public.partners pt set receive_updates = false where pt.id = _t.partner_id and pt.receive_updates;
    return found;
  end if;

  if unsubscribe_email_list.list = 'ministry' then
    update public.profiles p set pref_ministry_updates = false where p.id = _t.user_id and p.pref_ministry_updates;
    _changed := found;
  elsif unsubscribe_email_list.list = 'events' then
    update public.profiles p set pref_event_updates = false where p.id = _t.user_id and p.pref_event_updates;
    _changed := found;
  else
    update public.profiles p set pref_partner_updates = false where p.id = _t.user_id and p.pref_partner_updates;
    _changed := found;
    update public.partners pt set receive_updates = false where pt.user_id = _t.user_id and pt.receive_updates;
    _changed := _changed or found;
  end if;
  return _changed;
end
$$;
revoke execute on function public.unsubscribe_email_list(uuid, text) from public;
grant execute on function public.unsubscribe_email_list(uuid, text) to anon, authenticated, service_role;
