-- Cluster-level roles, mirroring a Supabase project.
-- Idempotent: safe to run on every start. Run as the `postgres` superuser.
-- All local passwords are the dev password 'postgres' (same as `supabase start`).

do $$
declare
  r record;
begin
  -- API roles used by PostgREST / Storage via SET ROLE (never log in directly)
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin noinherit bypassrls;
  end if;

  -- The role PostgREST connects as; it switches to anon/authenticated/service_role per request.
  if not exists (select 1 from pg_roles where rolname = 'authenticator') then
    create role authenticator login noinherit password 'postgres';
  end if;

  -- GoTrue connects as this role and owns the auth schema.
  if not exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    create role supabase_auth_admin login noinherit createrole password 'postgres';
  end if;

  -- Owner of the storage schema (the local storage shim connects as postgres).
  if not exists (select 1 from pg_roles where rolname = 'supabase_storage_admin') then
    create role supabase_storage_admin login noinherit createrole password 'postgres';
  end if;

  -- Supabase's internal superuser.
  if not exists (select 1 from pg_roles where rolname = 'supabase_admin') then
    create role supabase_admin login superuser createdb createrole replication bypassrls password 'postgres';
  end if;

  -- Dashboard role referenced by some Supabase SQL snippets.
  if not exists (select 1 from pg_roles where rolname = 'dashboard_user') then
    create role dashboard_user nologin noinherit createdb createrole replication;
  end if;
end
$$;

alter role service_role bypassrls;
alter role authenticator noinherit;
grant anon, authenticated, service_role to authenticator;
grant anon, authenticated, service_role to postgres;
grant supabase_auth_admin, supabase_storage_admin to postgres;

-- Same statement timeouts Supabase configures
alter role anon set statement_timeout = '3s';
alter role authenticated set statement_timeout = '8s';
alter role authenticator set statement_timeout = '8s';

-- GoTrue finds its tables via search_path
alter role supabase_auth_admin set search_path = auth;
alter role supabase_storage_admin set search_path = storage;
