-- Security check finding (20 December 2026): has_role() and has_any_role() answered for ANY account id, so a visitor
-- who knew an account's id could ask through the API whether that account is an administrator.
-- They now answer about another account only for server-side callers (service role, database jobs, migrations).
-- Browser callers (anon, authenticated) only ever get an answer about themselves, which is all the security rules
-- use: every policy calls these with auth.uid().

create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select
    (coalesce(_user_id = (select auth.uid()), false) or coalesce((select auth.role()), '') not in ('anon', 'authenticated'))
    and exists (
      select 1 from public.user_roles ur
      where ur.user_id = _user_id and ur.role = _role
    )
$$;

create or replace function public.has_any_role(_user_id uuid, _roles public.app_role[])
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select
    (coalesce(_user_id = (select auth.uid()), false) or coalesce((select auth.role()), '') not in ('anon', 'authenticated'))
    and exists (
      select 1 from public.user_roles ur
      where ur.user_id = _user_id and ur.role = any (_roles)
    )
$$;
