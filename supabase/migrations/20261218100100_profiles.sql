-- =============================================================================
-- 20261218100100_profiles.sql
-- Member profiles (1:1 with auth.users), created by a trigger on auth.users from
-- raw_user_meta_data. Communication preferences, privacy consent, account
-- deletion request.
-- =============================================================================

create table public.profiles (
  id                      uuid primary key references auth.users (id) on delete cascade,
  email                   text,  -- copied from auth.users (kept in sync); not editable by the member here
  first_name              text check (char_length(first_name) <= 100),
  last_name               text check (char_length(last_name) <= 100),
  country                 text check (char_length(country) <= 100),
  phone                   text check (phone is null or public.is_valid_phone(phone)),
  avatar_url              text check (char_length(avatar_url) <= 2048),
  -- communication preferences (non-essential email; essential/account email is always sent)
  pref_ministry_updates   boolean not null default false,
  pref_event_updates      boolean not null default false,
  pref_partner_updates    boolean not null default false,
  -- privacy consent (set server-side; cannot be back-dated by the client)
  privacy_consent_at      timestamptz,
  privacy_policy_version  text check (char_length(privacy_policy_version) <= 50),
  -- account deletion request (set only via request_account_deletion / cancel_account_deletion)
  deletion_requested_at   timestamptz,
  deletion_reason         text check (char_length(deletion_reason) <= 1000),
  welcomed_at             timestamptz,  -- welcome email enqueued (after email confirmation)
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);
create index profiles_created_at_idx on public.profiles (created_at desc);
create index profiles_email_idx on public.profiles (lower(email));
create index profiles_deletion_requested_idx on public.profiles (deletion_requested_at)
  where deletion_requested_at is not null;

alter table public.profiles enable row level security;

create policy "profiles: read own or member managers"
  on public.profiles for select
  to authenticated
  using (id = (select auth.uid()) or (select public.can_manage_members()));

-- Normally the auth trigger creates the row; this lets a client self-heal a missing row.
create policy "profiles: insert own"
  on public.profiles for insert
  to authenticated
  with check (id = (select auth.uid()));

create policy "profiles: update own or member managers"
  on public.profiles for update
  to authenticated
  using (id = (select auth.uid()) or (select public.can_manage_members()))
  with check (id = (select auth.uid()) or (select public.can_manage_members()));

-- No DELETE policy: accounts are deleted by an admin edge function via the
-- Auth admin API (auth.users delete cascades to profiles).

-- Email of the calling user (used when a client self-heals its profile row).
create or replace function public.current_user_email()
returns text
language sql stable security definer
set search_path = ''
as $$ select u.email::text from auth.users u where u.id = auth.uid() $$;

-- Protect server-managed columns from direct client writes.
create or replace function public.tg_profiles_protect()
returns trigger
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_client_role() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.email := public.current_user_email();
    new.privacy_consent_at := case when new.privacy_consent_at is not null then now() end;
    new.deletion_requested_at := null;
    new.deletion_reason := null;
    new.welcomed_at := null;
    new.created_at := now();
    return new;
  end if;

  new.id := old.id;
  new.email := old.email;
  new.created_at := old.created_at;
  new.deletion_requested_at := old.deletion_requested_at;
  new.deletion_reason := old.deletion_reason;
  new.welcomed_at := old.welcomed_at;
  -- consent may be given (stamped now()) but not back-dated or silently altered
  if new.privacy_consent_at is distinct from old.privacy_consent_at then
    new.privacy_consent_at := case when new.privacy_consent_at is null then old.privacy_consent_at else now() end;
  end if;
  return new;
end
$$;

create trigger profiles_protect
  before insert or update on public.profiles
  for each row execute function public.tg_profiles_protect();

create trigger profiles_updated_at
  before update on public.profiles
  for each row execute function public.tg_set_updated_at();

create trigger profiles_audit
  after insert or update or delete on public.profiles
  for each row execute function public.tg_audit('members');

-- ---------------------------------------------------------------------------
-- auth.users -> profiles
-- raw_user_meta_data keys (all optional, sent by the frontend in signUp options.data):
--   first_name, last_name, country, phone,
--   pref_ministry_updates, pref_event_updates, pref_partner_updates (booleans),
--   privacy_consent (boolean; when true privacy_consent_at = now()),
--   privacy_policy_version (text)
-- Values are sanitised so bad metadata can never block a sign-up.
-- ---------------------------------------------------------------------------
create or replace function public.meta_bool(meta jsonb, key text)
returns boolean
language sql immutable
set search_path = ''
as $$
  select coalesce(lower(meta ->> key) in ('true', 't', '1', 'yes', 'on'), false)
$$;

create or replace function public.meta_text(meta jsonb, key text, max_len integer)
returns text
language sql immutable
set search_path = ''
as $$
  select nullif(left(btrim(meta ->> key), max_len), '')
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  _meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  _phone text := public.meta_text(_meta, 'phone', 40);
begin
  insert into public.profiles (
    id, email, first_name, last_name, country, phone,
    pref_ministry_updates, pref_event_updates, pref_partner_updates,
    privacy_consent_at, privacy_policy_version
  ) values (
    new.id,
    new.email,
    public.meta_text(_meta, 'first_name', 100),
    public.meta_text(_meta, 'last_name', 100),
    public.meta_text(_meta, 'country', 100),
    case when public.is_valid_phone(_phone) then _phone end,
    public.meta_bool(_meta, 'pref_ministry_updates'),
    public.meta_bool(_meta, 'pref_event_updates'),
    public.meta_bool(_meta, 'pref_partner_updates'),
    case when public.meta_bool(_meta, 'privacy_consent') then now() end,
    public.meta_text(_meta, 'privacy_policy_version', 50)
  )
  on conflict (id) do nothing;

  -- Users created already-confirmed (admin invite / autoconfirm) get the welcome email now.
  -- Non-essential side effect: must never abort sign-up.
  if new.email_confirmed_at is not null then
    begin
      perform public.welcome_member(new.id);
    exception when others then
      raise warning 'handle_new_user: welcome email not enqueued for %: % (%)', new.id, sqlerrm, sqlstate;
    end;
  end if;
  return new;
end
$$;

-- Enqueue the "membership registration" welcome email once per member.
create or replace function public.welcome_member(member_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  _p public.profiles;
begin
  update public.profiles set welcomed_at = now()
   where id = member_id and welcomed_at is null
  returning * into _p;
  if found and _p.email is not null then
    perform public.enqueue_email(
      'member_welcome', _p.email, nullif(btrim(concat_ws(' ', _p.first_name, _p.last_name)), ''),
      jsonb_build_object('first_name', _p.first_name),
      'profiles', _p.id, 'member_welcome:' || _p.id::text
    );
  end if;
end
$$;

create or replace function public.handle_user_updated()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  -- Everything here is a side effect of an auth operation (email change /
  -- confirmation). None of it may abort the auth transaction: failures are logged.
  if new.email is distinct from old.email then
    begin
      update public.profiles set email = new.email where id = new.id;
    exception when others then
      raise warning 'handle_user_updated: profile email sync failed for %: % (%)', new.id, sqlerrm, sqlstate;
    end;
  end if;
  if old.email_confirmed_at is null and new.email_confirmed_at is not null then
    begin
      perform public.welcome_member(new.id);
    exception when others then
      raise warning 'handle_user_updated: welcome email not enqueued for %: % (%)', new.id, sqlerrm, sqlstate;
    end;
  end if;
  return new;
end
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create trigger on_auth_user_updated
  after update of email, email_confirmed_at on auth.users
  for each row execute function public.handle_user_updated();

-- ---------------------------------------------------------------------------
-- Account deletion request (member self-service). Staff/edge function performs
-- the actual deletion with the Auth admin API.
-- ---------------------------------------------------------------------------
create or replace function public.request_account_deletion(reason text default null)
returns timestamptz
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  _uid uuid := auth.uid();
  _p public.profiles;
begin
  if _uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  update public.profiles
     set deletion_requested_at = coalesce(deletion_requested_at, now()),
         deletion_reason = left(nullif(btrim(request_account_deletion.reason), ''), 1000)
   where id = _uid
  returning * into _p;
  if not found then
    raise exception 'Profile not found' using errcode = 'P0002';
  end if;
  if _p.email is not null then
    perform public.enqueue_email('account_deletion_requested', _p.email, _p.first_name,
      jsonb_build_object('requested_at', _p.deletion_requested_at), 'profiles', _p.id);
  end if;
  return _p.deletion_requested_at;
end
$$;

create or replace function public.cancel_account_deletion()
returns void
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  update public.profiles set deletion_requested_at = null, deletion_reason = null
   where id = auth.uid();
end
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
revoke all on public.profiles from anon, authenticated;
grant select, insert, update on public.profiles to authenticated;
grant all on public.profiles to service_role;

revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.handle_user_updated() from public, anon, authenticated;
revoke execute on function public.welcome_member(uuid) from public, anon, authenticated;
revoke execute on function public.tg_profiles_protect() from public, anon, authenticated;
revoke execute on function public.request_account_deletion(text) from public, anon;
revoke execute on function public.cancel_account_deletion() from public, anon;
grant execute on function public.request_account_deletion(text) to authenticated;
grant execute on function public.cancel_account_deletion() to authenticated;
grant execute on function public.welcome_member(uuid) to service_role;
revoke execute on function public.current_user_email() from public, anon;
grant execute on function public.current_user_email() to authenticated;
