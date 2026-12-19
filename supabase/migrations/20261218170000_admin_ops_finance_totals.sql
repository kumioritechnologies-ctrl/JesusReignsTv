-- Server-side totals for the admin Donations, Recurring and Partner screens.
--
-- Why: those screens show totals across EVERY row that matches the current
-- filters (not just the visible page). Summing in the browser meant downloading
-- every matching row, and a lifetime total for a partner was computed from only
-- their latest 50 gifts. These functions return one row per currency instead.
--
-- Both are SECURITY INVOKER: row-level security on donations/subscriptions
-- still applies, and they additionally refuse anyone who is not finance staff,
-- matching get_finance_summary.
--
-- Filter semantics mirror the admin list queries in
-- src/features/admin/ops/finance/queries.ts exactly, so the totals always
-- describe the same rows as the table under them.

create or replace function public.admin_donation_totals(
  p_status      text default null,               -- null/'' = any; 'received' = paid or refunded; else a donation_status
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
  if _status is not null and _status <> 'received'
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
  p_status       text default null,              -- null/'' = any; 'cancel_requested'; else a subscription_status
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
  if _status is not null and _status <> 'cancel_requested'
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
