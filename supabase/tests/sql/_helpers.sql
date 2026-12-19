-- Test harness helpers + fixture users. Loaded once by run.sh (committed).
-- Assertion helpers run as the CURRENT role (SECURITY INVOKER), so dynamic SQL
-- inside them is subject to the impersonated role's privileges and RLS.

create schema if not exists tests;
grant usage on schema tests to public;

-- ok(cond, label): raise on failure, NOTICE 'ok - label' on success.
create or replace function tests.ok(cond boolean, label text) returns void
language plpgsql as $$
begin
  if cond is distinct from true then
    raise exception 'not ok - %', label;
  end if;
  raise notice 'ok - %', label;
end $$;

-- eq(actual, expected, label)
create or replace function tests.eq(actual anyelement, expected anyelement, label text) returns void
language plpgsql as $$
begin
  if actual is distinct from expected then
    raise exception 'not ok - % (expected %, got %)', label, expected, actual;
  end if;
  raise notice 'ok - %', label;
end $$;

-- rows(query): number of rows the query returns for the current role
create or replace function tests.rows(q text) returns bigint
language plpgsql as $$
declare n bigint;
begin
  execute 'select count(*) from (' || q || ') _t' into n;
  return n;
end $$;

-- throws(sql, label [, sqlstate]): the statement must fail (optionally with that SQLSTATE).
-- Runs in a subtransaction so the surrounding test transaction continues.
create or replace function tests.throws(q text, label text, expected_state text default null) returns void
language plpgsql as $$
begin
  begin
    execute q;
  exception when others then
    if expected_state is not null and sqlstate <> expected_state then
      raise exception 'not ok - % (expected SQLSTATE %, got %: %)', label, expected_state, sqlstate, sqlerrm;
    end if;
    raise notice 'ok - % [%]', label, sqlstate;
    return;
  end;
  raise exception 'not ok - % (statement succeeded but should have failed)', label;
end $$;

-- lives(sql, label): the statement must succeed.
create or replace function tests.lives(q text, label text) returns void
language plpgsql as $$
begin
  begin
    execute q;
  exception when others then
    raise exception 'not ok - % (failed: % %)', label, sqlstate, sqlerrm;
  end;
  raise notice 'ok - %', label;
end $$;

-- affected(sql): rows affected by an UPDATE/DELETE (0 when RLS hides the rows)
create or replace function tests.affected(q text) returns bigint
language plpgsql as $$
declare n bigint;
begin
  execute q;
  get diagnostics n = row_count;
  return n;
end $$;

grant execute on all functions in schema tests to public;

-- Impersonation (call, then SET LOCAL ROLE in the same transaction):
--   select tests.login('member_a'); set local role authenticated;
--   select tests.logout();          set local role anon;
create table if not exists tests.users (alias text primary key, id uuid not null);
grant select on tests.users to public;

create or replace function tests.uid(alias text) returns uuid
language sql stable as $$ select id from tests.users where tests.users.alias = uid.alias $$;

create or replace function tests.login(alias text) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', tests.uid(alias), 'role', 'authenticated')::text, true);
end $$;

create or replace function tests.logout() returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
end $$;

create or replace function tests.as_service() returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
end $$;

-- ------------------------------------------------------------- fixture users
-- Created through auth.users so the profile trigger runs, like a real sign-up.
insert into tests.users (alias, id) values
  ('member_a',        '11111111-1111-4111-8111-111111111111'),
  ('member_b',        '22222222-2222-4222-8222-222222222222'),
  ('super_admin',     'aaaaaaaa-0000-4000-8000-000000000001'),
  ('ministry_admin',  'aaaaaaaa-0000-4000-8000-000000000002'),
  ('media_manager',   'aaaaaaaa-0000-4000-8000-000000000003'),
  ('events_manager',  'aaaaaaaa-0000-4000-8000-000000000004'),
  ('prayer_team',     'aaaaaaaa-0000-4000-8000-000000000005'),
  ('finance_manager', 'aaaaaaaa-0000-4000-8000-000000000006')
on conflict do nothing;

insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select u.id, u.alias || '@example.test', now(),
       jsonb_build_object('first_name', initcap(replace(u.alias, '_', ' ')), 'last_name', 'Tester',
                          'country', 'South Africa', 'privacy_consent', true)
from tests.users u
on conflict (id) do nothing;

insert into public.user_roles (user_id, role)
select u.id, u.alias::public.app_role
from tests.users u
where u.alias not like 'member_%'
on conflict do nothing;
