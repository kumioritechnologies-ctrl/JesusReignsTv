-- =============================================================================
-- 20261218100600_giving.sql
-- Partnership & giving: partnership categories, ministry projects, suggested
-- giving amounts, partners, donations, recurring subscriptions, payment webhook
-- events (idempotency), refund requests, non-financial partnership offers.
--
-- SECURITY MODEL
--   * donations / subscriptions / subscription_provider_tokens / payment_events
--     are NEVER writable by anon or authenticated. Only service_role (edge
--     functions, after verifying the gateway / webhook) writes them.
--   * Owners read their own donations/subscriptions; finance_manager and
--     super_admin read all. Provider tokens are service_role-only.
--   * Money is integer minor units (amount_cents) + ISO-4217 currency (default ZAR).
-- =============================================================================

-- ---------------------------------------------------------------- reference data
create table public.partnership_categories (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null unique check (public.is_valid_slug(slug)),
  name         text not null check (char_length(name) between 1 and 100),
  description  text check (char_length(description) <= 5000),
  sort_order   integer not null default 0,
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table public.projects (
  id                 uuid primary key default gen_random_uuid(),
  slug               text not null unique check (public.is_valid_slug(slug)),
  name               text not null check (char_length(name) between 1 and 150),
  summary            text check (char_length(summary) <= 500),
  description        text check (char_length(description) <= 20000),
  image_url          text check (image_url is null or public.is_valid_https_url(image_url)),
  -- optional, entered by finance only when the ministry confirms a figure (never invented)
  goal_amount_cents  bigint check (goal_amount_cents > 0),
  currency           text not null default 'ZAR' check (currency ~ '^[A-Z]{3}$'),
  is_active          boolean not null default true,
  is_placeholder     boolean not null default false,
  sort_order         integer not null default 0,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- Suggested giving amounts shown as buttons (editable by finance).
create table public.giving_options (
  id            uuid primary key default gen_random_uuid(),
  label         text check (char_length(label) <= 60),     -- optional display label, e.g. "R250"
  amount_cents  bigint not null check (amount_cents > 0),
  currency      text not null default 'ZAR' check (currency ~ '^[A-Z]{3}$'),
  frequency     public.donation_frequency,                 -- null = offered for every frequency
  sort_order    integer not null default 0,
  is_default    boolean not null default false,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint giving_options_unique_amount unique (currency, frequency, amount_cents)
);

-- ---------------------------------------------------------------- partners
create table public.partners (
  id                       uuid primary key default gen_random_uuid(),
  user_id                  uuid unique references auth.users (id) on delete set null,  -- null = giver without an account
  full_name                text not null check (char_length(btrim(full_name)) between 1 and 150),
  email                    text not null check (public.is_valid_email(email)),
  phone                    text check (phone is null or public.is_valid_phone(phone)),
  country                  text check (char_length(country) <= 100),
  partnership_category_id  uuid references public.partnership_categories (id) on delete set null,
  status                   public.partner_status not null default 'active',
  display_preference       public.donor_display_preference not null default 'anonymous',
  receive_updates          boolean not null default false,
  started_at               timestamptz not null default now(),
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);
create index partners_email_idx on public.partners (email);
create index partners_status_idx on public.partners (status);
create index partners_category_idx on public.partners (partnership_category_id);

-- ---------------------------------------------------------------- subscriptions
create table public.subscriptions (
  id                       uuid primary key default gen_random_uuid(),
  user_id                  uuid references auth.users (id) on delete set null,
  partner_id               uuid references public.partners (id) on delete set null,
  donor_name               text check (char_length(donor_name) <= 150),
  donor_email              text check (donor_email is null or public.is_valid_email(donor_email)),
  partnership_category_id  uuid references public.partnership_categories (id) on delete set null,
  project_id               uuid references public.projects (id) on delete set null,
  amount_cents             bigint not null check (amount_cents > 0),
  currency                 text not null default 'ZAR' check (currency ~ '^[A-Z]{3}$'),
  frequency                public.donation_frequency not null check (frequency in ('monthly', 'annual')),
  status                   public.subscription_status not null default 'pending',
  provider                 public.payment_provider not null,
  -- the gateway's public reference for the recurring agreement (NOT the billing token;
  -- tokens live in subscription_provider_tokens, service_role only)
  provider_subscription_id text,
  next_billing_date        date,
  started_at               timestamptz,
  last_payment_at          timestamptz,
  failure_count            integer not null default 0 check (failure_count >= 0),
  cancel_requested_at      timestamptz,
  cancelled_at             timestamptz,
  cancellation_reason      text check (char_length(cancellation_reason) <= 1000),
  metadata                 jsonb not null default '{}'::jsonb,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  constraint subscriptions_provider_ref_key unique (provider, provider_subscription_id)
);
create index subscriptions_user_idx on public.subscriptions (user_id);
create index subscriptions_status_idx on public.subscriptions (status, next_billing_date);
create index subscriptions_partner_idx on public.subscriptions (partner_id);

-- Gateway billing tokens (e.g. PayFast token). service_role only — never exposed to clients.
create table public.subscription_provider_tokens (
  subscription_id  uuid primary key references public.subscriptions (id) on delete cascade,
  provider         public.payment_provider not null,
  token            text not null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- ---------------------------------------------------------------- donations
create sequence public.donation_receipt_seq as bigint start 1;

create table public.donations (
  id                       uuid primary key default gen_random_uuid(),  -- also the merchant reference sent to the gateway
  receipt_number           text unique,  -- assigned server-side when status becomes 'paid'
  user_id                  uuid references auth.users (id) on delete set null,
  partner_id               uuid references public.partners (id) on delete set null,
  subscription_id          uuid references public.subscriptions (id) on delete set null,
  donor_name               text check (char_length(donor_name) <= 150),
  donor_email              text check (donor_email is null or public.is_valid_email(donor_email)),
  donor_phone              text check (donor_phone is null or public.is_valid_phone(donor_phone)),
  donor_country            text check (char_length(donor_country) <= 100),
  display_preference       public.donor_display_preference not null default 'anonymous',
  receive_updates          boolean not null default false,
  partnership_category_id  uuid references public.partnership_categories (id) on delete set null,
  project_id               uuid references public.projects (id) on delete set null,
  amount_cents             bigint not null check (amount_cents > 0 and amount_cents <= 100000000000),
  currency                 text not null default 'ZAR' check (currency ~ '^[A-Z]{3}$'),
  frequency                public.donation_frequency not null default 'once',
  status                   public.donation_status not null default 'pending',
  provider                 public.payment_provider not null,
  provider_payment_id      text,     -- gateway transaction id (pf_payment_id etc.)
  provider_status          text,     -- raw gateway status string, for reconciliation
  fee_cents                bigint check (fee_cents >= 0),
  net_cents                bigint,
  paid_at                  timestamptz,
  failed_at                timestamptz,
  failure_reason           text check (char_length(failure_reason) <= 1000),
  refunded_at              timestamptz,
  refunded_amount_cents    bigint not null default 0 check (refunded_amount_cents >= 0),
  metadata                 jsonb not null default '{}'::jsonb,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  constraint donations_provider_payment_key unique (provider, provider_payment_id),
  constraint donations_refund_not_more_than_amount check (refunded_amount_cents <= amount_cents),
  constraint donations_paid_has_receipt check (status not in ('paid', 'refunded') or receipt_number is not null)
);
create index donations_user_created_idx on public.donations (user_id, created_at desc);
create index donations_status_paid_idx on public.donations (status, paid_at desc);
create index donations_category_idx on public.donations (partnership_category_id) where status = 'paid';
create index donations_subscription_idx on public.donations (subscription_id);
create index donations_partner_idx on public.donations (partner_id);

-- ---------------------------------------------------------------- payment events (webhooks)
create table public.payment_events (
  id                  uuid primary key default gen_random_uuid(),
  provider            public.payment_provider not null,
  event_id            text not null check (char_length(event_id) between 1 and 255),
  event_type          text check (char_length(event_type) <= 100),
  donation_id         uuid references public.donations (id) on delete set null,
  subscription_id     uuid references public.subscriptions (id) on delete set null,
  payload             jsonb not null default '{}'::jsonb,
  signature_verified  boolean not null default false,
  received_at         timestamptz not null default now(),
  processed_at        timestamptz,
  processing_error    text,
  constraint payment_events_provider_event_key unique (provider, event_id)
);
create index payment_events_donation_idx on public.payment_events (donation_id);
create index payment_events_unprocessed_idx on public.payment_events (received_at) where processed_at is null;

-- ---------------------------------------------------------------- refunds
create table public.refund_requests (
  id                  uuid primary key default gen_random_uuid(),
  donation_id         uuid not null references public.donations (id) on delete cascade,
  requested_by        uuid default auth.uid() references auth.users (id) on delete set null,
  reason              text not null check (char_length(btrim(reason)) between 5 and 2000),
  amount_cents        bigint check (amount_cents > 0),  -- null = full refund
  status              public.refund_status not null default 'requested',
  reviewed_by         uuid references auth.users (id) on delete set null,
  reviewed_at         timestamptz,
  review_note         text check (char_length(review_note) <= 2000),  -- visible to the requester
  processed_at        timestamptz,
  provider_refund_id  text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index refund_requests_status_idx on public.refund_requests (status, created_at desc);
create unique index refund_requests_one_open_per_donation
  on public.refund_requests (donation_id) where status in ('requested', 'approved');

-- ---------------------------------------------------------------- non-financial offers
create table public.partnership_offers (
  id                       uuid primary key default gen_random_uuid(),
  user_id                  uuid default auth.uid() references auth.users (id) on delete set null,
  full_name                text not null check (char_length(btrim(full_name)) between 1 and 150),
  email                    text not null check (public.is_valid_email(email)),
  phone                    text check (phone is null or public.is_valid_phone(phone)),
  organisation             text check (char_length(organisation) <= 200),
  offer_type               public.partnership_offer_type not null,
  partnership_category_id  uuid references public.partnership_categories (id) on delete set null,
  message                  text not null check (char_length(btrim(message)) between 5 and 5000),
  receive_updates          boolean not null default false,
  status                   public.offer_status not null default 'new',
  handled_by               uuid references auth.users (id) on delete set null,
  handled_at               timestamptz,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);
create index partnership_offers_status_idx on public.partnership_offers (status, created_at desc);

alter table public.partnership_categories enable row level security;
alter table public.projects enable row level security;
alter table public.giving_options enable row level security;
alter table public.partners enable row level security;
alter table public.subscriptions enable row level security;
alter table public.subscription_provider_tokens enable row level security;
alter table public.donations enable row level security;
alter table public.payment_events enable row level security;
alter table public.refund_requests enable row level security;
alter table public.partnership_offers enable row level security;

-- ---------------------------------------------------------------- policies: reference data
create policy "partnership_categories: public read active"
  on public.partnership_categories for select to anon, authenticated
  using (is_active or (select public.can_manage_finance()) or (select public.can_manage_content()));
create policy "partnership_categories: finance or content managers write"
  on public.partnership_categories for all to authenticated
  using ((select public.can_manage_finance()) or (select public.can_manage_content()))
  with check ((select public.can_manage_finance()) or (select public.can_manage_content()));

create policy "projects: public read active"
  on public.projects for select to anon, authenticated
  using (is_active or (select public.can_manage_finance()));
create policy "projects: finance write"
  on public.projects for all to authenticated
  using ((select public.can_manage_finance()))
  with check ((select public.can_manage_finance()));

create policy "giving_options: public read active"
  on public.giving_options for select to anon, authenticated
  using (is_active or (select public.can_manage_finance()));
create policy "giving_options: finance write"
  on public.giving_options for all to authenticated
  using ((select public.can_manage_finance()))
  with check ((select public.can_manage_finance()));

-- ---------------------------------------------------------------- policies: partners
create policy "partners: read own or finance"
  on public.partners for select to authenticated
  using (user_id = (select auth.uid()) or (select public.can_manage_finance()));
create policy "partners: member creates own"
  on public.partners for insert to authenticated
  with check (user_id = (select auth.uid()) or (select public.can_manage_finance()));
create policy "partners: update own or finance"
  on public.partners for update to authenticated
  using (user_id = (select auth.uid()) or (select public.can_manage_finance()))
  with check (user_id = (select auth.uid()) or (select public.can_manage_finance()));
create policy "partners: finance delete"
  on public.partners for delete to authenticated
  using ((select public.can_manage_finance()));

-- ---------------------------------------------------------------- policies: payment records (READ ONLY for clients)
create policy "donations: read own or finance"
  on public.donations for select to authenticated
  using (user_id = (select auth.uid()) or (select public.can_manage_finance()));

create policy "subscriptions: read own or finance"
  on public.subscriptions for select to authenticated
  using (user_id = (select auth.uid()) or (select public.can_manage_finance()));

create policy "payment_events: finance read"
  on public.payment_events for select to authenticated
  using ((select public.can_manage_finance()));

-- subscription_provider_tokens: no policies at all (service_role only).

-- ---------------------------------------------------------------- policies: refunds
create policy "refund_requests: read own or finance"
  on public.refund_requests for select to authenticated
  using (requested_by = (select auth.uid()) or (select public.can_manage_finance()));
create policy "refund_requests: donor requests for own paid donation"
  on public.refund_requests for insert to authenticated
  with check (
    (requested_by = (select auth.uid())
     and status = 'requested'
     and exists (select 1 from public.donations d
                 where d.id = donation_id and d.user_id = (select auth.uid()) and d.status = 'paid'))
    or (select public.can_manage_finance())
  );
create policy "refund_requests: finance reviews"
  on public.refund_requests for update to authenticated
  using ((select public.can_manage_finance()))
  with check ((select public.can_manage_finance()));

-- ---------------------------------------------------------------- policies: partnership offers
create policy "partnership_offers: anyone submits"
  on public.partnership_offers for insert to anon, authenticated
  with check (status = 'new' and user_id is not distinct from (select auth.uid()) and handled_by is null);
create policy "partnership_offers: read own or offer managers"
  on public.partnership_offers for select to authenticated
  using (user_id = (select auth.uid()) or (select public.can_manage_partnership_offers()));
create policy "partnership_offers: offer managers update"
  on public.partnership_offers for update to authenticated
  using ((select public.can_manage_partnership_offers()))
  with check ((select public.can_manage_partnership_offers()));
create policy "partnership_offers: offer managers delete"
  on public.partnership_offers for delete to authenticated
  using ((select public.can_manage_partnership_offers()));

-- ---------------------------------------------------------------- triggers
create or replace function public.tg_partners_protect()
returns trigger
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
declare
  _finance boolean := (not public.is_client_role()) or public.can_manage_finance();
begin
  new.email := lower(btrim(new.email));
  if tg_op = 'INSERT' then
    if not _finance then
      new.user_id := auth.uid();
      new.status := 'active';
      new.started_at := now();
      new.created_at := now();
    end if;
    return new;
  end if;
  if not _finance then
    -- partners edit their own contact details / category / preferences only
    new.id := old.id;
    new.user_id := old.user_id;
    new.status := old.status;
    new.started_at := old.started_at;
    new.created_at := old.created_at;
  end if;
  return new;
end
$$;

create trigger partners_protect
  before insert or update on public.partners
  for each row execute function public.tg_partners_protect();

-- Receipt number: JRTV-<year>-<6-digit sequence>. Called server-side only.
create or replace function public.next_receipt_number()
returns text
language sql volatile security definer
set search_path = ''
as $$
  select 'JRTV-' || to_char(now() at time zone 'Africa/Johannesburg', 'YYYY') || '-'
         || lpad(nextval('public.donation_receipt_seq')::text, 6, '0')
$$;

-- Donation lifecycle guard (applies to service_role writes too, to catch webhook bugs).
--   pending  -> paid | failed | cancelled
--   failed   -> paid (late success) | cancelled
--   paid     -> refunded
--   refunded, cancelled: terminal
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
  elsif new.status is distinct from old.status then
    if not (
         (old.status = 'pending' and new.status in ('paid', 'failed', 'cancelled'))
      or (old.status = 'failed'  and new.status in ('paid', 'cancelled'))
      or (old.status = 'paid'    and new.status = 'refunded')
    ) then
      raise exception 'Invalid donation status transition % -> %', old.status, new.status using errcode = '23514';
    end if;
  end if;

  if tg_op = 'UPDATE' then
    new.receipt_number := coalesce(old.receipt_number, new.receipt_number);
    new.created_at := old.created_at;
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

create trigger donations_lifecycle
  before insert or update on public.donations
  for each row execute function public.tg_donations_lifecycle();

create or replace function public.tg_refund_requests_protect()
returns trigger
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
declare
  _finance boolean := (not public.is_client_role()) or public.can_manage_finance();
  _amount bigint;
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

create trigger refund_requests_protect
  before insert or update on public.refund_requests
  for each row execute function public.tg_refund_requests_protect();

create or replace function public.tg_partnership_offers_protect()
returns trigger
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
begin
  new.email := lower(btrim(new.email));
  if tg_op = 'INSERT' then
    if public.is_client_role() then
      new.user_id := auth.uid();
      new.status := 'new';
      new.handled_by := null;
      new.handled_at := null;
      new.created_at := now();
    end if;
    return new;
  end if;
  if public.is_client_role() then
    new.user_id := old.user_id;
    new.full_name := old.full_name;
    new.email := old.email;
    new.message := old.message;
    new.offer_type := old.offer_type;
    new.created_at := old.created_at;
  end if;
  if new.status is distinct from old.status then
    new.handled_by := coalesce(auth.uid(), new.handled_by);
    new.handled_at := now();
  end if;
  return new;
end
$$;

create trigger partnership_offers_protect
  before insert or update on public.partnership_offers
  for each row execute function public.tg_partnership_offers_protect();

-- updated_at
create trigger partnership_categories_updated_at before update on public.partnership_categories
  for each row execute function public.tg_set_updated_at();
create trigger projects_updated_at before update on public.projects
  for each row execute function public.tg_set_updated_at();
create trigger giving_options_updated_at before update on public.giving_options
  for each row execute function public.tg_set_updated_at();
create trigger partners_updated_at before update on public.partners
  for each row execute function public.tg_set_updated_at();
create trigger subscriptions_updated_at before update on public.subscriptions
  for each row execute function public.tg_set_updated_at();
create trigger subscription_provider_tokens_updated_at before update on public.subscription_provider_tokens
  for each row execute function public.tg_set_updated_at();
create trigger donations_updated_at before update on public.donations
  for each row execute function public.tg_set_updated_at();
create trigger refund_requests_updated_at before update on public.refund_requests
  for each row execute function public.tg_set_updated_at();
create trigger partnership_offers_updated_at before update on public.partnership_offers
  for each row execute function public.tg_set_updated_at();

-- audit (finance domain: only finance_manager / super_admin can read these rows)
create trigger partnership_categories_audit after insert or update or delete on public.partnership_categories
  for each row execute function public.tg_audit('finance', 'name');
create trigger projects_audit after insert or update or delete on public.projects
  for each row execute function public.tg_audit('finance', 'name');
create trigger giving_options_audit after insert or update or delete on public.giving_options
  for each row execute function public.tg_audit('finance', 'label');
create trigger partners_audit after insert or update or delete on public.partners
  for each row execute function public.tg_audit('finance');
create trigger subscriptions_audit after insert or update or delete on public.subscriptions
  for each row execute function public.tg_audit('finance');
create trigger donations_audit after insert or update or delete on public.donations
  for each row execute function public.tg_audit('finance', 'receipt_number');
create trigger refund_requests_audit after insert or update or delete on public.refund_requests
  for each row execute function public.tg_audit('finance');
create trigger partnership_offers_audit after insert or update or delete on public.partnership_offers
  for each row execute function public.tg_audit('finance');

-- ---------------------------------------------------------------- RPCs
-- Member asks to stop a recurring gift. Only flags the request; the
-- cancel-subscription edge function (service_role) cancels at the gateway and
-- sets status = 'cancelled'. Idempotent.
create or replace function public.request_subscription_cancellation(target_subscription_id uuid, reason text default null)
returns timestamptz
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  _s public.subscriptions;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  update public.subscriptions
     set cancel_requested_at = coalesce(cancel_requested_at, now()),
         cancellation_reason = coalesce(left(nullif(btrim(request_subscription_cancellation.reason), ''), 1000), cancellation_reason)
   where id = target_subscription_id
     and user_id = auth.uid()
     and status in ('pending', 'active', 'paused', 'past_due')
  returning * into _s;
  if not found then
    raise exception 'Subscription not found or not cancellable' using errcode = 'P0002';
  end if;
  return _s.cancel_requested_at;
end
$$;

-- ---------------------------------------------------------------- privileges
revoke all on public.partnership_categories, public.projects, public.giving_options, public.partners,
              public.subscriptions, public.subscription_provider_tokens, public.donations,
              public.payment_events, public.refund_requests, public.partnership_offers
  from anon, authenticated;
revoke all on sequence public.donation_receipt_seq from anon, authenticated;

grant select on public.partnership_categories, public.projects, public.giving_options to anon;
grant insert on public.partnership_offers to anon;

grant select, insert, update, delete on public.partnership_categories, public.projects, public.giving_options,
      public.partners, public.partnership_offers to authenticated;
-- payment records: SELECT only for clients
grant select on public.donations, public.subscriptions, public.payment_events to authenticated;
grant select, insert, update on public.refund_requests to authenticated;

grant all on public.partnership_categories, public.projects, public.giving_options, public.partners,
      public.subscriptions, public.subscription_provider_tokens, public.donations,
      public.payment_events, public.refund_requests, public.partnership_offers to service_role;
grant usage, select on sequence public.donation_receipt_seq to service_role;

revoke execute on function public.next_receipt_number() from public, anon, authenticated;
grant execute on function public.next_receipt_number() to service_role;
revoke execute on function public.tg_partners_protect() from public, anon, authenticated;
revoke execute on function public.tg_donations_lifecycle() from public, anon, authenticated;
revoke execute on function public.tg_refund_requests_protect() from public, anon, authenticated;
revoke execute on function public.tg_partnership_offers_protect() from public, anon, authenticated;
revoke execute on function public.request_subscription_cancellation(uuid, text) from public, anon;
grant execute on function public.request_subscription_cancellation(uuid, text) to authenticated, service_role;
