-- =============================================================================
-- 20261218100700_admin_stats.sql
-- Admin dashboard statistics. All SECURITY DEFINER with the role check INSIDE
-- the function (they aggregate tables the caller may not read row-by-row).
-- Non-staff callers get SQLSTATE 42501.
--   get_admin_overview          any staff; each figure is NULL unless the caller's
--                               role covers that area (see docs/SCHEMA.md)
--   get_finance_summary         finance_manager / super_admin
--   get_partner_stats           finance_manager / super_admin
--   get_contributions_by_category finance_manager / super_admin
-- Recent activity: select from audit_log (RLS limits rows to the caller's domains).
-- =============================================================================

-- True when the request runs as service_role (edge functions). The 'role' GUC is
-- set by PostgREST and is not changed by SECURITY DEFINER; API clients cannot
-- set it to service_role (no role membership).
create or replace function public.is_service_role()
returns boolean
language sql stable
set search_path = ''
as $$ select coalesce(current_setting('role', true), '') = 'service_role' $$;

create or replace function public.get_admin_overview(since timestamptz default (now() - interval '30 days'))
returns table (
  total_members            bigint,
  new_members              bigint,
  members_pending_deletion bigint,
  upcoming_events          bigint,
  new_event_registrations  bigint,
  new_prayer_requests      bigint,
  pending_testimonies      bigint,
  new_contact_submissions  bigint,
  newsletter_subscribers   bigint,
  published_videos         bigint
)
language plpgsql stable security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  _since timestamptz := coalesce(since, now() - interval '30 days');
  _svc boolean := public.is_service_role();
  _members boolean := _svc or public.can_manage_members();
  _events boolean := _svc or public.can_manage_events();
  _prayer boolean := _svc or public.can_manage_prayer();
  _media boolean := _svc or public.can_manage_media();
begin
  if not (_svc or public.is_staff()) then
    raise exception 'Not authorised' using errcode = '42501';
  end if;

  return query select
    case when _members then (select count(*) from public.profiles) end,
    case when _members then (select count(*) from public.profiles p where p.created_at >= _since) end,
    case when _members then (select count(*) from public.profiles p where p.deletion_requested_at is not null) end,
    case when _events then (select count(*) from public.events e
                            where e.status = 'published' and e.starts_at >= now()) end,
    case when _events then (select count(*) from public.event_registrations r where r.created_at >= _since) end,
    -- "new" = not yet picked up (pending); confidential ones only counted for leadership
    case when _prayer then (select count(*) from public.prayer_requests pr
                            where pr.status = 'pending'
                              and (not pr.is_confidential or _svc or public.can_view_confidential_prayer())) end,
    case when _prayer then (select count(*) from public.testimonies t where t.status = 'pending') end,
    case when _members then (select count(*) from public.contact_submissions c where c.status = 'new') end,
    case when _members then (select count(*) from public.newsletter_subscribers n where n.status = 'subscribed') end,
    case when _media then (select count(*) from public.videos v where v.is_published and v.published_at <= now()) end;
end
$$;

-- Per-currency money summary for a period [period_start, period_end).
create or replace function public.get_finance_summary(
  period_start timestamptz default date_trunc('month', now()),
  period_end   timestamptz default now()
)
returns table (
  currency                  text,
  monthly_recurring_cents   bigint,  -- sum of ACTIVE monthly subscriptions (committed per month)
  annual_recurring_cents    bigint,  -- sum of ACTIVE annual subscriptions (committed per year)
  active_subscriptions      bigint,
  once_off_received_cents   bigint,  -- paid once-off donations in the period
  recurring_received_cents  bigint,  -- paid monthly/annual donations in the period
  total_received_cents      bigint,
  refunded_cents            bigint,  -- refunds recorded in the period
  paid_donation_count       bigint
)
language plpgsql stable security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not (public.can_manage_finance() or public.is_service_role()) then
    raise exception 'Not authorised' using errcode = '42501';
  end if;

  return query
  with currencies as (
    select s.currency from public.subscriptions s where s.status = 'active'
    union
    select d.currency from public.donations d
     where d.paid_at >= period_start and d.paid_at < period_end
  ),
  subs as (
    select s.currency,
           coalesce(sum(s.amount_cents) filter (where s.frequency = 'monthly'), 0)::bigint as monthly,
           coalesce(sum(s.amount_cents) filter (where s.frequency = 'annual'), 0)::bigint as annual,
           count(*)::bigint as n
      from public.subscriptions s
     where s.status = 'active'
     group by s.currency
  ),
  received as (
    select d.currency,
           coalesce(sum(d.amount_cents) filter (where d.frequency = 'once'), 0)::bigint as once_off,
           coalesce(sum(d.amount_cents) filter (where d.frequency <> 'once'), 0)::bigint as recurring,
           coalesce(sum(d.amount_cents), 0)::bigint as total,
           count(*)::bigint as n
      from public.donations d
     where d.status in ('paid', 'refunded')
       and d.paid_at >= period_start and d.paid_at < period_end
     group by d.currency
  ),
  refunds as (
    select d.currency, coalesce(sum(d.refunded_amount_cents), 0)::bigint as refunded
      from public.donations d
     where d.refunded_at >= period_start and d.refunded_at < period_end
     group by d.currency
  )
  select c.currency,
         coalesce(s.monthly, 0), coalesce(s.annual, 0), coalesce(s.n, 0),
         coalesce(r.once_off, 0), coalesce(r.recurring, 0), coalesce(r.total, 0),
         coalesce(f.refunded, 0), coalesce(r.n, 0)
    from currencies c
    left join subs s on s.currency = c.currency
    left join received r on r.currency = c.currency
    left join refunds f on f.currency = c.currency
   order by c.currency;
end
$$;

create or replace function public.get_partner_stats()
returns table (
  active_partners          bigint,
  total_partners           bigint,
  new_partners_30d         bigint,
  active_subscriptions     bigint,
  past_due_subscriptions   bigint,
  pending_cancellations    bigint,
  open_refund_requests     bigint,
  new_partnership_offers   bigint
)
language plpgsql stable security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not (public.can_manage_finance() or public.is_service_role()) then
    raise exception 'Not authorised' using errcode = '42501';
  end if;
  return query select
    (select count(*) from public.partners p where p.status = 'active'),
    (select count(*) from public.partners),
    (select count(*) from public.partners p where p.created_at >= now() - interval '30 days'),
    (select count(*) from public.subscriptions s where s.status = 'active'),
    (select count(*) from public.subscriptions s where s.status = 'past_due'),
    (select count(*) from public.subscriptions s
      where s.cancel_requested_at is not null and s.status <> 'cancelled'),
    (select count(*) from public.refund_requests r where r.status in ('requested', 'approved')),
    (select count(*) from public.partnership_offers o where o.status = 'new');
end
$$;

-- Paid contributions grouped by partnership category (null category = "Unassigned").
create or replace function public.get_contributions_by_category(
  period_start timestamptz default date_trunc('year', now()),
  period_end   timestamptz default now()
)
returns table (
  partnership_category_id  uuid,
  category_name            text,
  currency                 text,
  total_cents              bigint,
  donation_count           bigint
)
language plpgsql stable security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not (public.can_manage_finance() or public.is_service_role()) then
    raise exception 'Not authorised' using errcode = '42501';
  end if;
  return query
  select d.partnership_category_id,
         coalesce(c.name, 'Unassigned')::text,
         d.currency,
         sum(d.amount_cents - d.refunded_amount_cents)::bigint,
         count(*)::bigint
    from public.donations d
    left join public.partnership_categories c on c.id = d.partnership_category_id
   where d.status in ('paid', 'refunded')
     and d.paid_at >= period_start and d.paid_at < period_end
   group by d.partnership_category_id, c.name, c.sort_order, d.currency
   order by c.sort_order nulls last, d.currency;
end
$$;

revoke execute on function public.get_admin_overview(timestamptz) from public, anon;
revoke execute on function public.get_finance_summary(timestamptz, timestamptz) from public, anon;
revoke execute on function public.get_partner_stats() from public, anon;
revoke execute on function public.get_contributions_by_category(timestamptz, timestamptz) from public, anon;
grant execute on function public.get_admin_overview(timestamptz) to authenticated, service_role;
grant execute on function public.get_finance_summary(timestamptz, timestamptz) to authenticated, service_role;
grant execute on function public.get_partner_stats() to authenticated, service_role;
grant execute on function public.get_contributions_by_category(timestamptz, timestamptz) to authenticated, service_role;
