-- =============================================================================
-- 20261218100000_foundation.sql
-- Enums, role model (user_roles + SECURITY DEFINER helpers), capability helpers,
-- shared trigger functions, audit log (admin "recent activity") and email outbox.
--
-- Runs unchanged on hosted Supabase. Relies on what Supabase provides:
--   roles anon / authenticated / service_role, auth.users, auth.uid().
-- See docs/SCHEMA.md for the full contract.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.app_role as enum (
  'super_admin', 'ministry_admin', 'media_manager', 'events_manager', 'prayer_team', 'finance_manager'
);

-- Who may see an announcement / member resource.
create type public.content_audience as enum ('public', 'members', 'partners');

create type public.event_type as enum (
  'conference', 'revival', 'service', 'outreach', 'prayer_meeting', 'special_event'
);
create type public.event_status as enum ('draft', 'published', 'postponed', 'cancelled', 'completed');
create type public.registration_status as enum ('registered', 'waitlisted', 'cancelled', 'attended');

create type public.prayer_category as enum (
  'salvation', 'healing', 'family', 'finances', 'employment', 'guidance', 'deliverance', 'thanksgiving', 'other'
);
create type public.prayer_status as enum ('pending', 'praying', 'followed_up', 'closed');

create type public.testimony_status as enum ('pending', 'approved', 'rejected', 'archived');
-- How a testimony author's name is shown publicly.
create type public.name_display_preference as enum ('full_name', 'first_name_only', 'anonymous');

create type public.newsletter_status as enum ('subscribed', 'unsubscribed');
create type public.contact_status as enum ('new', 'in_progress', 'resolved', 'spam');

create type public.partner_status as enum ('active', 'paused', 'inactive');
create type public.donor_display_preference as enum ('public_name', 'anonymous');
create type public.donation_frequency as enum ('once', 'monthly', 'annual');
create type public.donation_status as enum ('pending', 'paid', 'failed', 'cancelled', 'refunded');
create type public.subscription_status as enum ('pending', 'active', 'paused', 'past_due', 'cancelled');
create type public.payment_provider as enum ('payfast', 'yoco', 'peach_payments', 'paypal', 'eft', 'manual');
create type public.refund_status as enum ('requested', 'approved', 'rejected', 'processed');
create type public.partnership_offer_type as enum (
  'volunteering', 'professional_services', 'equipment', 'sponsorship', 'other'
);
create type public.offer_status as enum ('new', 'contacted', 'accepted', 'declined', 'closed');

create type public.resource_type as enum ('document', 'video', 'audio', 'link');
create type public.email_status as enum ('pending', 'sending', 'sent', 'failed', 'cancelled');

-- Domain of an audit_log row; decides which staff roles may read it.
create type public.activity_domain as enum (
  'content', 'members', 'media', 'events', 'prayer', 'testimonies', 'newsletter', 'contact', 'finance', 'roles'
);

-- ---------------------------------------------------------------------------
-- Small validation helpers (IMMUTABLE, usable in CHECK constraints)
-- ---------------------------------------------------------------------------
create or replace function public.is_valid_email(value text)
returns boolean
language sql immutable parallel safe
set search_path = ''
as $$
  select value is not null
     and char_length(value) between 3 and 254
     and value ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
$$;

create or replace function public.is_valid_slug(value text)
returns boolean
language sql immutable parallel safe
set search_path = ''
as $$
  select value is not null
     and char_length(value) between 1 and 120
     and value ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
$$;

create or replace function public.is_valid_https_url(value text)
returns boolean
language sql immutable parallel safe
set search_path = ''
as $$
  select value is not null
     and char_length(value) <= 2048
     and value ~* '^https://[^[:space:]]+$'
$$;

create or replace function public.is_valid_phone(value text)
returns boolean
language sql immutable parallel safe
set search_path = ''
as $$
  select value is not null and value ~ '^\+?[0-9][0-9 ().-]{4,30}$'
$$;

-- ---------------------------------------------------------------------------
-- user_roles: the ONLY place roles live. Never on profiles.
-- ---------------------------------------------------------------------------
create table public.user_roles (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  role        public.app_role not null,
  granted_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  constraint user_roles_user_role_key unique (user_id, role)
);
create index user_roles_role_idx on public.user_roles (role);

alter table public.user_roles enable row level security;

-- ---------------------------------------------------------------------------
-- Role helper functions. SECURITY DEFINER + pinned empty search_path: they read
-- user_roles as the table owner (bypassing RLS) so policies that call them can
-- never recurse.
-- ---------------------------------------------------------------------------
create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_roles ur
    where ur.user_id = _user_id and ur.role = _role
  )
$$;

create or replace function public.has_any_role(_user_id uuid, _roles public.app_role[])
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_roles ur
    where ur.user_id = _user_id and ur.role = any (_roles)
  )
$$;

-- Current user holds at least one staff role.
create or replace function public.is_staff()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.user_roles ur where ur.user_id = auth.uid())
$$;

-- Roles of the current user (empty array for anon / plain members).
create or replace function public.get_my_roles()
returns public.app_role[]
language sql stable security definer
set search_path = ''
as $$
  select coalesce(array_agg(ur.role order by ur.role), '{}'::public.app_role[])
  from public.user_roles ur
  where ur.user_id = auth.uid()
$$;

-- Capability helpers: the role-to-capability matrix lives HERE and only here.
-- (docs/SCHEMA.md §2 documents the same matrix.)
create or replace function public.is_super_admin()
returns boolean language sql stable security definer set search_path = ''
as $$ select public.has_role(auth.uid(), 'super_admin') $$;

-- Website content, homepage, founder bio, announcements, member resources.
create or replace function public.can_manage_content()
returns boolean language sql stable security definer set search_path = ''
as $$ select public.has_any_role(auth.uid(), array['super_admin', 'ministry_admin']::public.app_role[]) $$;

-- Member profiles, newsletter subscribers, contact submissions.
create or replace function public.can_manage_members()
returns boolean language sql stable security definer set search_path = ''
as $$ select public.has_any_role(auth.uid(), array['super_admin', 'ministry_admin']::public.app_role[]) $$;

-- Videos + video categories.
create or replace function public.can_manage_media()
returns boolean language sql stable security definer set search_path = ''
as $$ select public.has_any_role(auth.uid(), array['super_admin', 'ministry_admin', 'media_manager']::public.app_role[]) $$;

-- Events + event registrations.
create or replace function public.can_manage_events()
returns boolean language sql stable security definer set search_path = ''
as $$ select public.has_any_role(auth.uid(), array['super_admin', 'ministry_admin', 'events_manager']::public.app_role[]) $$;

-- Prayer requests + testimony moderation.
create or replace function public.can_manage_prayer()
returns boolean language sql stable security definer set search_path = ''
as $$ select public.has_any_role(auth.uid(), array['super_admin', 'ministry_admin', 'prayer_team']::public.app_role[]) $$;

-- Confidential prayer requests: pastoral leadership only (not the wider prayer team).
create or replace function public.can_view_confidential_prayer()
returns boolean language sql stable security definer set search_path = ''
as $$ select public.has_any_role(auth.uid(), array['super_admin', 'ministry_admin']::public.app_role[]) $$;

-- Partners, donations, subscriptions, refunds, giving options, projects, payment events.
create or replace function public.can_manage_finance()
returns boolean language sql stable security definer set search_path = ''
as $$ select public.has_any_role(auth.uid(), array['super_admin', 'finance_manager']::public.app_role[]) $$;

-- Non-financial partnership offers (volunteering etc.): finance + ministry admin.
create or replace function public.can_manage_partnership_offers()
returns boolean language sql stable security definer set search_path = ''
as $$ select public.has_any_role(auth.uid(), array['super_admin', 'ministry_admin', 'finance_manager']::public.app_role[]) $$;

create or replace function public.can_access_domain(_domain public.activity_domain)
returns boolean language sql stable security definer set search_path = ''
as $$
  select case _domain
    when 'content'     then public.can_manage_content()
    when 'members'     then public.can_manage_members()
    when 'newsletter'  then public.can_manage_members()
    when 'contact'     then public.can_manage_members()
    when 'media'       then public.can_manage_media()
    when 'events'      then public.can_manage_events()
    when 'prayer'      then public.can_manage_prayer()
    when 'testimonies' then public.can_manage_prayer()
    when 'finance'     then public.can_manage_finance()
    when 'roles'       then public.is_super_admin()
    else false
  end
$$;

-- True when the statement is being executed directly by an API client
-- (PostgREST switched to anon/authenticated). False for service_role, for the
-- migration owner, and inside SECURITY DEFINER functions (current_user is then
-- the function owner). MUST stay SECURITY INVOKER.
create or replace function public.is_client_role()
returns boolean
language sql stable
set search_path = ''
as $$ select current_user in ('anon', 'authenticated') $$;

-- ---------------------------------------------------------------------------
-- user_roles policies & guards
-- ---------------------------------------------------------------------------
create policy "user_roles: read own or super_admin"
  on public.user_roles for select
  to authenticated
  using (user_id = (select auth.uid()) or (select public.is_super_admin()));

create policy "user_roles: super_admin inserts"
  on public.user_roles for insert
  to authenticated
  with check ((select public.is_super_admin()));

create policy "user_roles: super_admin updates"
  on public.user_roles for update
  to authenticated
  using ((select public.is_super_admin()))
  with check ((select public.is_super_admin()));

create policy "user_roles: super_admin deletes"
  on public.user_roles for delete
  to authenticated
  using ((select public.is_super_admin()));

create or replace function public.tg_user_roles_guard()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if tg_op = 'INSERT' then
    if new.granted_by is null then
      new.granted_by := auth.uid();
    end if;
    return new;
  end if;

  -- UPDATE / DELETE: never remove the last super_admin (lock-out protection).
  if old.role = 'super_admin'
     and (tg_op = 'DELETE' or new.role <> 'super_admin' or new.user_id <> old.user_id)
     and not exists (
       select 1 from public.user_roles ur
       where ur.role = 'super_admin' and ur.id <> old.id
     )
     -- allow the cascade when the auth user itself is being deleted by the platform
     and exists (select 1 from auth.users u where u.id = old.user_id)
  then
    raise exception 'Cannot remove the last super_admin' using errcode = 'P0001';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end
$$;

create trigger user_roles_guard
  before insert or update or delete on public.user_roles
  for each row execute function public.tg_user_roles_guard();

-- ---------------------------------------------------------------------------
-- Shared trigger: updated_at
-- ---------------------------------------------------------------------------
create or replace function public.tg_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
begin
  new.updated_at := now();
  return new;
end
$$;

-- ---------------------------------------------------------------------------
-- audit_log: admin "recent activity" feed. Written ONLY by the trigger below.
-- Stores which columns changed, never the values (no PII / prayer text / money).
-- ---------------------------------------------------------------------------
create table public.audit_log (
  id               bigint generated always as identity primary key,
  occurred_at      timestamptz not null default now(),
  actor_id         uuid,           -- auth.uid() of the actor; null = anonymous visitor or server
  actor_role       text,           -- API role: anon / authenticated / service_role / postgres
  domain           public.activity_domain not null,
  table_name       text not null,
  record_id        text,
  action           text not null check (action in ('insert', 'update', 'delete')),
  changed_columns  text[],
  summary          text            -- short, display-safe label (e.g. a video title); null for sensitive tables
);
create index audit_log_occurred_at_idx on public.audit_log (occurred_at desc);
create index audit_log_domain_occurred_at_idx on public.audit_log (domain, occurred_at desc);
create index audit_log_actor_idx on public.audit_log (actor_id);

alter table public.audit_log enable row level security;

create policy "audit_log: staff read entitled domains"
  on public.audit_log for select
  to authenticated
  using (public.can_access_domain(domain));

-- Trigger args: TG_ARGV[0] = activity_domain, TG_ARGV[1] (optional) = column used as summary.
create or replace function public.tg_audit()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  _new jsonb;
  _old jsonb;
  _row jsonb;
  _changed text[];
  _summary text;
  _role text;
begin
  if tg_op in ('INSERT', 'UPDATE') then _new := to_jsonb(new); end if;
  if tg_op in ('UPDATE', 'DELETE') then _old := to_jsonb(old); end if;
  _row := coalesce(_new, _old);

  if tg_op = 'UPDATE' then
    select array_agg(k order by k) into _changed
    from jsonb_object_keys(_new) as k
    where k not in ('updated_at', 'search')
      and (_new -> k) is distinct from (_old -> k);
    if _changed is null then
      return null; -- nothing meaningful changed
    end if;
  end if;

  if tg_nargs > 1 then
    _summary := left(_row ->> tg_argv[1], 200);
  end if;

  -- 'role' GUC is what PostgREST sets (anon/authenticated/service_role); it is not
  -- changed by SECURITY DEFINER, unlike current_user.
  _role := coalesce(nullif(current_setting('role', true), 'none'), session_user::text);

  insert into public.audit_log (actor_id, actor_role, domain, table_name, record_id, action, changed_columns, summary)
  values (
    auth.uid(),
    _role,
    tg_argv[0]::public.activity_domain,
    tg_table_name,
    coalesce(_row ->> 'id', _row ->> 'key'),
    lower(tg_op),
    _changed,
    _summary
  );
  return null;
end
$$;

create trigger user_roles_audit
  after insert or update or delete on public.user_roles
  for each row execute function public.tg_audit('roles', 'role');

-- ---------------------------------------------------------------------------
-- email_outbox: transactional email queue. service_role only.
-- Enqueued by DB triggers (via enqueue_email) and by edge functions; drained by
-- an edge function worker via claim_email_batch / mark_email_sent / mark_email_failed.
-- ---------------------------------------------------------------------------
create table public.email_outbox (
  id                   uuid primary key default gen_random_uuid(),
  template_key         text not null check (template_key ~ '^[a-z0-9_]{3,64}$'),
  recipient_email      text not null check (public.is_valid_email(recipient_email)),
  recipient_name       text check (char_length(recipient_name) <= 200),
  payload              jsonb not null default '{}'::jsonb,
  status               public.email_status not null default 'pending',
  attempts             integer not null default 0 check (attempts >= 0),
  max_attempts         integer not null default 5 check (max_attempts between 1 and 50),
  last_error           text,
  scheduled_at         timestamptz not null default now(),
  locked_at            timestamptz,
  sent_at              timestamptz,
  provider_message_id  text,
  related_table        text,
  related_id           uuid,
  dedupe_key           text unique,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index email_outbox_dispatch_idx on public.email_outbox (status, scheduled_at)
  where status in ('pending', 'sending');
create index email_outbox_related_idx on public.email_outbox (related_table, related_id);

alter table public.email_outbox enable row level security;
-- No policies: only service_role (BYPASSRLS) and SECURITY DEFINER functions touch it.

create trigger email_outbox_updated_at
  before update on public.email_outbox
  for each row execute function public.tg_set_updated_at();

create or replace function public.enqueue_email(
  template_key     text,
  recipient_email  text,
  recipient_name   text default null,
  payload          jsonb default '{}'::jsonb,
  related_table    text default null,
  related_id       uuid default null,
  dedupe_key       text default null,
  scheduled_at     timestamptz default now()
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  _id uuid;
begin
  if not public.is_valid_email(enqueue_email.recipient_email) then
    return null; -- silently skip unusable addresses; never break the caller's insert
  end if;

  insert into public.email_outbox (template_key, recipient_email, recipient_name, payload,
                                   related_table, related_id, dedupe_key, scheduled_at)
  values (enqueue_email.template_key, lower(btrim(enqueue_email.recipient_email)),
          left(enqueue_email.recipient_name, 200), coalesce(enqueue_email.payload, '{}'::jsonb),
          enqueue_email.related_table, enqueue_email.related_id, enqueue_email.dedupe_key,
          coalesce(enqueue_email.scheduled_at, now()))
  on conflict (dedupe_key) do nothing
  returning id into _id;
  return _id;
end
$$;

-- Worker: atomically claim up to batch_size due emails (and reclaim ones stuck in
-- 'sending' for > 15 minutes). Each claim increments attempts.
create or replace function public.claim_email_batch(batch_size integer default 20)
returns setof public.email_outbox
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  return query
  update public.email_outbox o
     set status = 'sending', locked_at = now(), attempts = o.attempts + 1
   where o.id in (
     select e.id from public.email_outbox e
      where (e.status = 'pending' and e.scheduled_at <= now())
         or (e.status = 'sending' and e.locked_at < now() - interval '15 minutes')
      order by e.scheduled_at
      limit least(greatest(coalesce(batch_size, 20), 1), 200)
      for update skip locked
   )
  returning o.*;
end
$$;

create or replace function public.mark_email_sent(email_id uuid, provider_message_id text default null)
returns void
language sql security definer
set search_path = ''
as $$
  update public.email_outbox
     set status = 'sent', sent_at = now(), locked_at = null, last_error = null,
         provider_message_id = mark_email_sent.provider_message_id
   where id = mark_email_sent.email_id;
$$;

-- Retries with exponential backoff (2^attempts minutes) until max_attempts, then 'failed'.
create or replace function public.mark_email_failed(email_id uuid, error_message text)
returns void
language sql security definer
set search_path = ''
as $$
  update public.email_outbox
     set status = case when attempts >= max_attempts then 'failed'::public.email_status
                       else 'pending'::public.email_status end,
         last_error = left(mark_email_failed.error_message, 2000),
         locked_at = null,
         scheduled_at = now() + make_interval(mins => power(2, least(attempts, 10))::int)
   where id = mark_email_failed.email_id;
$$;

-- ---------------------------------------------------------------------------
-- Privileges. Supabase grants ALL on new public objects to anon/authenticated;
-- we narrow that explicitly (defence in depth on top of RLS).
-- ---------------------------------------------------------------------------
revoke all on public.user_roles, public.audit_log, public.email_outbox from anon, authenticated;
grant select, insert, update, delete on public.user_roles to authenticated;
grant select on public.audit_log to authenticated;
grant all on public.user_roles, public.audit_log, public.email_outbox to service_role;

-- Internal / worker functions: not callable by API clients.
revoke execute on function public.enqueue_email(text, text, text, jsonb, text, uuid, text, timestamptz) from public, anon, authenticated;
revoke execute on function public.claim_email_batch(integer) from public, anon, authenticated;
revoke execute on function public.mark_email_sent(uuid, text) from public, anon, authenticated;
revoke execute on function public.mark_email_failed(uuid, text) from public, anon, authenticated;
grant execute on function public.enqueue_email(text, text, text, jsonb, text, uuid, text, timestamptz) to service_role;
grant execute on function public.claim_email_batch(integer) to service_role;
grant execute on function public.mark_email_sent(uuid, text) to service_role;
grant execute on function public.mark_email_failed(uuid, text) to service_role;

revoke execute on function public.tg_user_roles_guard() from public, anon, authenticated;
revoke execute on function public.tg_audit() from public, anon, authenticated;
revoke execute on function public.tg_set_updated_at() from public, anon, authenticated;
