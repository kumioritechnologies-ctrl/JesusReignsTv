-- =============================================================================
-- 20261220100000_payments_ops.sql
-- Payments operations (docs/PAYMENTS.md §6.2, §6.3, §14):
--
--   1. Abandoned gifts. A checkout the giver never paid used to stay `pending`
--      for ever. expire_abandoned_gifts() marks such donations (and their
--      never-started subscriptions) `cancelled` and stamps `abandoned_at`.
--      Rows are kept. A late, genuine gateway notification can still mark an
--      abandoned gift paid: the lifecycle guard allows cancelled -> paid ONLY
--      for rows that carry abandoned_at.
--   2. Payment notifications needing attention. payment_events gets
--      attention_notified_at (alert email sent, once per event) and
--      handled_at / handled_by / handled_note (finance dealt with it by hand).
--      queue_payment_attention_alerts() queues one digest email per finance
--      user for events that have been given up on.
--   3. Guest gifts. link_guest_gifts(user) attaches gifts, recurring gifts and
--      the partner record made WITHOUT an account to the account whose
--      CONFIRMED email matches. A trigger on auth.users calls it when an email
--      becomes confirmed (sign-up confirmation, or a confirmed email change).
--   4. admin_donation_totals / admin_subscription_totals accept the filter
--      value 'abandoned'.
--
-- Every function here is callable by service_role only (edge functions and the
-- auth trigger); browsers cannot run any of it. Nothing needs a superuser.
-- =============================================================================

-- ---------------------------------------------------------------- columns
alter table public.donations     add column abandoned_at timestamptz;
alter table public.subscriptions add column abandoned_at timestamptz;

comment on column public.donations.abandoned_at is
  'Set when a checkout that never received a payment notification was expired (status cancelled). A late gateway notification may still mark it paid.';
comment on column public.subscriptions.abandoned_at is
  'Set when a recurring gift whose first payment never arrived was expired (status cancelled, started_at null).';

alter table public.payment_events
  add column attention_notified_at timestamptz,
  add column handled_at            timestamptz,
  add column handled_by            uuid references auth.users (id) on delete set null,
  add column handled_note          text check (char_length(handled_note) <= 1000);

comment on column public.payment_events.attention_notified_at is
  'When finance staff were emailed about this notification (payment_needs_attention). Set once.';
comment on column public.payment_events.handled_at is
  'Finance marked this notification as dealt with by hand (admin-finance mark_payment_event_handled).';

create index donations_pending_created_idx on public.donations (created_at) where status = 'pending';
create index subscriptions_pending_created_idx on public.subscriptions (created_at) where status = 'pending';
-- Guest gifts are looked up by email when an account's email is confirmed.
create index donations_guest_email_idx on public.donations (lower(donor_email)) where user_id is null;
create index subscriptions_guest_email_idx on public.subscriptions (lower(donor_email)) where user_id is null;
create index payment_events_attention_idx on public.payment_events (received_at)
  where attention_notified_at is null and handled_at is null;

-- ---------------------------------------------------------------- donation lifecycle
-- Same guard as before, plus: cancelled -> paid for an ABANDONED gift (a late
-- gateway notification). A gift cancelled any other way stays terminal.
--   pending  -> paid | failed | cancelled
--   failed   -> paid (late success) | cancelled
--   cancelled (abandoned_at set) -> paid (late success)
--   paid     -> refunded
--   refunded, cancelled (not abandoned): terminal
create or replace function public.tg_donations_lifecycle()
returns trigger
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
begin
  if tg_op = 'INSERT' then
    if new.status not in ('pending', 'paid', 'failed') then
      raise exception 'A new donation must be pending, paid or failed (got %)', new.status using errcode = '23514';
    end if;
    new.abandoned_at := null;
  elsif new.status is distinct from old.status then
    if not (
         (old.status = 'pending'   and new.status in ('paid', 'failed', 'cancelled'))
      or (old.status = 'failed'    and new.status in ('paid', 'cancelled'))
      or (old.status = 'cancelled' and new.status = 'paid' and old.abandoned_at is not null)
      or (old.status = 'paid'      and new.status = 'refunded')
    ) then
      raise exception 'Invalid donation status transition % -> %', old.status, new.status using errcode = '23514';
    end if;
  end if;

  if tg_op = 'UPDATE' then
    new.receipt_number := coalesce(old.receipt_number, new.receipt_number);
    new.created_at := old.created_at;
    -- abandoned_at is set exactly once, at the moment a pending gift is expired, and never changed afterwards.
    if old.abandoned_at is not null then
      new.abandoned_at := old.abandoned_at;
    elsif new.abandoned_at is not null and not (old.status = 'pending' and new.status = 'cancelled') then
      raise exception 'abandoned_at can only be set when a pending donation is expired' using errcode = '23514';
    end if;
  end if;

  if new.status = 'paid' then
    new.paid_at := coalesce(new.paid_at, now());
    if new.receipt_number is null then
      new.receipt_number := public.next_receipt_number();
    end if;
  elsif new.status = 'failed' then
    new.failed_at := coalesce(new.failed_at, now());
  elsif new.status = 'refunded' then
    new.refunded_at := coalesce(new.refunded_at, now());
    if new.refunded_amount_cents = 0 then
      new.refunded_amount_cents := new.amount_cents;
    end if;
  end if;
  return new;
end
$$;

revoke execute on function public.tg_donations_lifecycle() from public, anon, authenticated;

-- ---------------------------------------------------------------- 1. abandoned gifts
-- Called by the reconcile job (payfast-itn/reconcile). Returns how many rows were expired.
--   * donations: `pending`, started through a card gateway, older than p_older_than, and with no
--     notification still waiting to be dealt with (an unprocessed, unhandled payment_events row for
--     the gift means money may have moved: finance must look at it first).
--   * subscriptions: `pending`, never started, older than p_older_than, with no pending or paid charge.
-- Nothing is deleted. Safe to run concurrently (row locks, skip locked) and repeatedly.
create or replace function public.expire_abandoned_gifts(
  p_older_than interval default interval '7 days',
  p_limit      integer  default 500
)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  _limit  integer := least(greatest(coalesce(p_limit, 500), 1), 5000);
  _cutoff timestamptz;
  _donations bigint;
  _subscriptions bigint;
begin
  if p_older_than is null or p_older_than < interval '1 hour' then
    raise exception 'p_older_than must be at least 1 hour' using errcode = '22023';
  end if;
  _cutoff := now() - p_older_than;

  with picked as (
    select d.id
      from public.donations d
     where d.status = 'pending'
       and d.created_at < _cutoff
       and d.provider not in ('eft', 'manual')
       and not exists (
             select 1 from public.payment_events e
              where e.processed_at is null
                and e.handled_at is null
                and (e.donation_id = d.id or e.payload ->> 'm_payment_id' = d.id::text))
     order by d.created_at
     limit _limit
       for update of d skip locked
  ), expired as (
    update public.donations d
       set status = 'cancelled', abandoned_at = now()
      from picked
     where d.id = picked.id and d.status = 'pending'
    returning d.id
  )
  select count(*) into _donations from expired;

  with picked as (
    select s.id
      from public.subscriptions s
     where s.status = 'pending'
       and s.started_at is null
       and s.created_at < _cutoff
       and not exists (
             select 1 from public.donations d
              where d.subscription_id = s.id and d.status in ('pending', 'paid', 'refunded'))
     order by s.created_at
     limit _limit
       for update of s skip locked
  ), expired as (
    update public.subscriptions s
       set status = 'cancelled', abandoned_at = now()
      from picked
     where s.id = picked.id and s.status = 'pending'
    returning s.id
  )
  select count(*) into _subscriptions from expired;

  return jsonb_build_object('donations', _donations, 'subscriptions', _subscriptions);
end
$$;

revoke execute on function public.expire_abandoned_gifts(interval, integer) from public, anon, authenticated;
grant execute on function public.expire_abandoned_gifts(interval, integer) to service_role;

-- ---------------------------------------------------------------- 2. alerts for notifications needing attention
-- A notification has been "given up on" when nothing will retry it any more:
--   * it was rejected after its signature verified (event_id rejected:…);
--   * its processing failed for a reason that will not change (amount mismatch, unknown reference, …);
--   * it is still unprocessed after p_give_up_after (the reconcile job retries for that long);
--   * it was processed, but with a warning that needs a person (processing_error set).
-- Queues ONE digest email (template payment_needs_attention) per finance user for the events not yet
-- notified, and stamps attention_notified_at so no event is ever announced twice. With no finance
-- user to tell, nothing is stamped and the events are picked up by a later run.
create or replace function public.queue_payment_attention_alerts(
  p_give_up_after interval default interval '7 days',
  p_limit         integer  default 20
)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  _limit  integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  _ids    uuid[];
  _events jsonb;
  _first  uuid;
  _emails integer := 0;
  _r      record;
begin
  if p_give_up_after is null or p_give_up_after < interval '1 hour' then
    raise exception 'p_give_up_after must be at least 1 hour' using errcode = '22023';
  end if;

  with picked as (
    select e.id, e.event_id, e.processing_error, e.received_at, e.processed_at
      from public.payment_events e
     where e.attention_notified_at is null
       and e.handled_at is null
       and e.signature_verified
       and (
             (e.processed_at is not null and e.processing_error is not null)
          or (e.processed_at is null and (
                 e.event_id like 'rejected:%'
              or (e.processing_error is not null
                  and e.processing_error not like 'not\_confirmed:%'
                  and e.processing_error not like 'processing\_failed:%')
              or e.received_at < now() - p_give_up_after))
           )
     order by e.received_at, e.id
     limit _limit
       for update of e skip locked
  )
  select array_agg(p.id order by p.received_at, p.id),
         jsonb_agg(jsonb_build_object(
                     'event_row_id', p.id,
                     'event_id', left(p.event_id, 120),
                     'problem', left(coalesce(p.processing_error, 'not processed in time'), 300),
                     'received_at', p.received_at,
                     'processed', p.processed_at is not null)
                   order by p.received_at, p.id)
    into _ids, _events
    from picked p;

  if _ids is null then
    return jsonb_build_object('events', 0, 'emails', 0);
  end if;
  _first := _ids[1];

  for _r in
    select distinct on (lower(u.email)) u.id, lower(u.email) as email,
           nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), '') as full_name
      from public.user_roles ur
      join auth.users u on u.id = ur.user_id
      left join public.profiles p on p.id = u.id
     where ur.role in ('finance_manager', 'super_admin')
       and u.email is not null
       and u.email_confirmed_at is not null
     order by lower(u.email), u.id
  loop
    if public.enqueue_email(
         'payment_needs_attention', _r.email, _r.full_name,
         jsonb_build_object('count', cardinality(_ids), 'events', _events),
         'payment_events', _first,
         'payment_needs_attention:' || _first::text || ':' || _r.id::text
       ) is not null then
      _emails := _emails + 1;
    end if;
  end loop;

  if _emails = 0 then
    return jsonb_build_object('events', 0, 'emails', 0, 'waiting', cardinality(_ids));
  end if;

  update public.payment_events set attention_notified_at = now() where id = any (_ids);
  return jsonb_build_object('events', cardinality(_ids), 'emails', _emails);
end
$$;

revoke execute on function public.queue_payment_attention_alerts(interval, integer) from public, anon, authenticated;
grant execute on function public.queue_payment_attention_alerts(interval, integer) to service_role;

-- ---------------------------------------------------------------- 3. guest gifts -> account
-- Attach everything given WITHOUT an account, under the email address this account has CONFIRMED,
-- to the account. The address and its confirmation are read from auth.users here, never taken from
-- the caller, so the function cannot be pointed at an address the account does not own.
-- Idempotent. Returns what was linked.
create or replace function public.link_guest_gifts(p_user_id uuid)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  _email text;
  _confirmed timestamptz;
  _anonymous boolean;
  _own uuid;
  _donations bigint := 0;
  _subscriptions bigint := 0;
  _partner_linked boolean := false;
begin
  select lower(btrim(u.email)), u.email_confirmed_at, coalesce((to_jsonb(u) ->> 'is_anonymous')::boolean, false)
    into _email, _confirmed, _anonymous
    from auth.users u
   where u.id = p_user_id;
  if not found or _email is null or _email = '' or _confirmed is null or _anonymous then
    return jsonb_build_object('donations', 0, 'subscriptions', 0, 'partner_linked', false);
  end if;

  update public.donations d set user_id = p_user_id
   where d.user_id is null and lower(d.donor_email) = _email;
  get diagnostics _donations = row_count;

  update public.subscriptions s set user_id = p_user_id
   where s.user_id is null and lower(s.donor_email) = _email;
  get diagnostics _subscriptions = row_count;

  -- One partner record per account (partners.user_id is unique). If the account has none yet, it
  -- takes over the oldest guest record with this address; gifts on any other guest record with this
  -- address are moved to the account's record. Other partner rows themselves are left for finance.
  select p.id into _own from public.partners p where p.user_id = p_user_id;
  if _own is null then
    update public.partners p set user_id = p_user_id
     where p.id = (select g.id from public.partners g
                    where g.user_id is null and g.email = _email
                    order by g.created_at, g.id
                    limit 1
                      for update skip locked)
    returning p.id into _own;
    _partner_linked := _own is not null;
  end if;
  if _own is not null then
    update public.donations d set partner_id = _own
     where d.user_id = p_user_id
       and d.partner_id in (select g.id from public.partners g where g.user_id is null and g.email = _email);
    update public.subscriptions s set partner_id = _own
     where s.user_id = p_user_id
       and s.partner_id in (select g.id from public.partners g where g.user_id is null and g.email = _email);
  end if;

  return jsonb_build_object('donations', _donations, 'subscriptions', _subscriptions, 'partner_linked', _partner_linked);
end
$$;

revoke execute on function public.link_guest_gifts(uuid) from public, anon, authenticated;
grant execute on function public.link_guest_gifts(uuid) to service_role;

-- Runs when an account's email becomes confirmed: a new account created already confirmed, the
-- confirmation of a sign-up, or a confirmed change to another address. A side effect of an auth
-- operation: it must never abort sign-up or confirmation, so failures are logged, not raised.
create or replace function public.handle_user_email_verified()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if new.email is null or new.email_confirmed_at is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.email_confirmed_at is not null and old.email is not distinct from new.email then
    return new;
  end if;
  begin
    perform public.link_guest_gifts(new.id);
  exception when others then
    raise warning 'handle_user_email_verified: guest gifts not linked for %: % (%)', new.id, sqlerrm, sqlstate;
  end;
  return new;
end
$$;

revoke execute on function public.handle_user_email_verified() from public, anon, authenticated;

create trigger on_auth_user_email_verified_insert
  after insert on auth.users
  for each row execute function public.handle_user_email_verified();

create trigger on_auth_user_email_verified_update
  after update of email, email_confirmed_at on auth.users
  for each row execute function public.handle_user_email_verified();

-- Accounts that already exist with a confirmed address: link what they gave as guests before today.
do $$
declare
  _u record;
begin
  for _u in
    select u.id
      from auth.users u
     where u.email is not null
       and u.email_confirmed_at is not null
       and (exists (select 1 from public.donations d where d.user_id is null and lower(d.donor_email) = lower(u.email))
         or exists (select 1 from public.subscriptions s where s.user_id is null and lower(s.donor_email) = lower(u.email)))
  loop
    perform public.link_guest_gifts(_u.id);
  end loop;
end
$$;

-- ---------------------------------------------------------------- 4. finance totals: 'abandoned'
-- Same functions as 20261218170000, with one more status filter value:
--   'abandoned' = cancelled rows that carry abandoned_at (checkouts that were never paid).
create or replace function public.admin_donation_totals(
  p_status      text default null,               -- null/'' = any; 'received' = paid or refunded; 'abandoned'; else a donation_status
  p_date_from   timestamptz default null,        -- inclusive
  p_date_to     timestamptz default null,        -- exclusive
  p_category    text default null,               -- null/'' = any; 'none' = no category; else a category uuid
  p_project_id  uuid default null,
  p_frequency   public.donation_frequency default null,
  p_provider    public.payment_provider default null,
  p_search      text default null,               -- substring of name, email, receipt number or payment reference
  p_partner_id  uuid default null
)
returns table (
  currency              text,
  matching_count        bigint,  -- every row matching the filters, whatever its status
  received_count        bigint,  -- of those, money that actually arrived (paid or refunded)
  received_gross_cents  bigint,
  refunded_cents        bigint,
  received_net_cents    bigint   -- gross minus refunds: what the ministry kept
)
language plpgsql stable security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  _status   text := nullif(btrim(coalesce(p_status, '')), '');
  _category text := nullif(btrim(coalesce(p_category, '')), '');
  _cat_id   uuid;
  _by_paid  boolean;
  _search   text := nullif(left(btrim(coalesce(p_search, '')), 100), '');
  _pattern  text;
begin
  if not public.can_manage_finance() then
    raise exception 'Not authorised' using errcode = '42501';
  end if;
  if _status is not null and _status not in ('received', 'abandoned')
     and not (_status = any (enum_range(null::public.donation_status)::text[])) then
    raise exception 'Unknown donation status %', _status using errcode = '22023';
  end if;
  if _category is not null and _category <> 'none' then
    begin
      _cat_id := _category::uuid;
    exception when invalid_text_representation then
      raise exception 'Category must be a category id or "none"' using errcode = '22023';
    end;
  end if;
  -- Received/paid/refunded views are dated by payment date; everything else by creation date.
  _by_paid := _status in ('received', 'paid', 'refunded');
  if _search is not null then
    _pattern := '%' || replace(replace(replace(_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  return query
  select d.currency,
         count(*)::bigint,
         count(*) filter (where d.status in ('paid', 'refunded'))::bigint,
         coalesce(sum(d.amount_cents) filter (where d.status in ('paid', 'refunded')), 0)::bigint,
         coalesce(sum(d.refunded_amount_cents) filter (where d.status in ('paid', 'refunded')), 0)::bigint,
         coalesce(sum(d.amount_cents - d.refunded_amount_cents) filter (where d.status in ('paid', 'refunded')), 0)::bigint
    from public.donations d
   where (_status is null
          or (_status = 'received' and d.status in ('paid', 'refunded'))
          or (_status = 'abandoned' and d.status = 'cancelled' and d.abandoned_at is not null)
          or d.status::text = _status)
     and (p_date_from is null or (case when _by_paid then d.paid_at else d.created_at end) >= p_date_from)
     and (p_date_to   is null or (case when _by_paid then d.paid_at else d.created_at end) <  p_date_to)
     and (_category is null
          or (_category = 'none' and d.partnership_category_id is null)
          or d.partnership_category_id = _cat_id)
     and (p_project_id is null or d.project_id = p_project_id)
     and (p_frequency  is null or d.frequency = p_frequency)
     and (p_provider   is null or d.provider = p_provider)
     and (p_partner_id is null or d.partner_id = p_partner_id)
     and (_pattern is null
          or d.donor_name ilike _pattern
          or d.donor_email::text ilike _pattern
          or d.receipt_number ilike _pattern
          or d.provider_payment_id ilike _pattern)
   group by d.currency
   order by (d.currency <> 'ZAR'), d.currency;
end
$$;

create or replace function public.admin_subscription_totals(
  p_status       text default null,              -- null/'' = any; 'cancel_requested'; 'abandoned'; else a subscription_status
  p_frequency    public.donation_frequency default null,
  p_category     text default null,              -- null/'' = any; 'none' = no category; else a category uuid
  p_created_from timestamptz default null,       -- inclusive
  p_created_to   timestamptz default null,       -- exclusive
  p_search       text default null               -- substring of name, email or gateway reference
)
returns table (
  currency               text,
  matching_count         bigint,
  active_monthly_count   bigint,
  active_monthly_cents   bigint,
  active_annual_count    bigint,
  active_annual_cents    bigint
)
language plpgsql stable security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  _status   text := nullif(btrim(coalesce(p_status, '')), '');
  _category text := nullif(btrim(coalesce(p_category, '')), '');
  _cat_id   uuid;
  _search   text := nullif(left(btrim(coalesce(p_search, '')), 100), '');
  _pattern  text;
begin
  if not public.can_manage_finance() then
    raise exception 'Not authorised' using errcode = '42501';
  end if;
  if _status is not null and _status not in ('cancel_requested', 'abandoned')
     and not (_status = any (enum_range(null::public.subscription_status)::text[])) then
    raise exception 'Unknown subscription status %', _status using errcode = '22023';
  end if;
  if _category is not null and _category <> 'none' then
    begin
      _cat_id := _category::uuid;
    exception when invalid_text_representation then
      raise exception 'Category must be a category id or "none"' using errcode = '22023';
    end;
  end if;
  if _search is not null then
    _pattern := '%' || replace(replace(replace(_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  return query
  select s.currency,
         count(*)::bigint,
         count(*) filter (where s.status = 'active' and s.frequency = 'monthly')::bigint,
         coalesce(sum(s.amount_cents) filter (where s.status = 'active' and s.frequency = 'monthly'), 0)::bigint,
         count(*) filter (where s.status = 'active' and s.frequency = 'annual')::bigint,
         coalesce(sum(s.amount_cents) filter (where s.status = 'active' and s.frequency = 'annual'), 0)::bigint
    from public.subscriptions s
   where (_status is null
          or (_status = 'cancel_requested' and s.cancel_requested_at is not null and s.status <> 'cancelled')
          or (_status = 'abandoned' and s.status = 'cancelled' and s.abandoned_at is not null)
          or s.status::text = _status)
     and (p_frequency is null or s.frequency = p_frequency)
     and (_category is null
          or (_category = 'none' and s.partnership_category_id is null)
          or s.partnership_category_id = _cat_id)
     and (p_created_from is null or s.created_at >= p_created_from)
     and (p_created_to   is null or s.created_at <  p_created_to)
     and (_pattern is null
          or s.donor_name ilike _pattern
          or s.donor_email::text ilike _pattern
          or s.provider_subscription_id ilike _pattern)
   group by s.currency
   order by (s.currency <> 'ZAR'), s.currency;
end
$$;

revoke execute on function public.admin_donation_totals(text, timestamptz, timestamptz, text, uuid, public.donation_frequency, public.payment_provider, text, uuid) from public, anon;
revoke execute on function public.admin_subscription_totals(text, public.donation_frequency, text, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.admin_donation_totals(text, timestamptz, timestamptz, text, uuid, public.donation_frequency, public.payment_provider, text, uuid) to authenticated;
grant execute on function public.admin_subscription_totals(text, public.donation_frequency, text, timestamptz, timestamptz, text) to authenticated;
