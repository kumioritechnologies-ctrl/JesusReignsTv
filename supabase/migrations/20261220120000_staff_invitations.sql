-- =============================================================================
-- Staff invitations (admin and platform).
--
-- A super administrator can invite a person by email and, optionally, grant one staff role at the
-- same time. The invitation itself is sent by the `admin-invite-staff` edge function through the
-- Auth admin API (service role); this migration holds the record of it.
--
--   * staff_invitations        one row per invited address: who invited them, for which role, when
--                              the email was last sent and when the person accepted.
--   * record_staff_invitation  the ONLY writer. service_role only. It re-checks that the acting
--                              user is a super_admin, stores the invitation, grants the role and
--                              writes the audit_log row with the real actor (a service-role write
--                              has no auth.uid(), so the generic audit trigger could not name them).
--   * on_auth_user_invitation_accepted  stamps accepted_at when the invited address is confirmed.
--
-- Nothing here needs a superuser: the trigger on auth.users is created the same way as the
-- existing on_auth_user_created / on_auth_user_updated triggers.
-- =============================================================================

create table public.staff_invitations (
  id            uuid primary key default gen_random_uuid(),
  email         text not null check (public.is_valid_email(email) and email = lower(email)),
  role          public.app_role,              -- null = invited without a staff role
  user_id       uuid references auth.users (id) on delete set null,
  invited_by    uuid references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  last_sent_at  timestamptz not null default now(),
  send_count    integer not null default 1 check (send_count >= 1),
  accepted_at   timestamptz,
  constraint staff_invitations_email_key unique (email)
);
create index staff_invitations_user_idx on public.staff_invitations (user_id);
create index staff_invitations_last_sent_idx on public.staff_invitations (last_sent_at desc);

comment on table public.staff_invitations is
  'Invitations sent by super administrators. Written only by record_staff_invitation (service role).';

alter table public.staff_invitations enable row level security;

-- Read: super administrators only. There are no client write policies: every write goes through
-- record_staff_invitation, called by the edge function after it has verified the caller.
create policy "staff_invitations: super_admin reads"
  on public.staff_invitations for select
  to authenticated
  using ((select public.is_super_admin()));

revoke all on public.staff_invitations from anon, authenticated;
grant select on public.staff_invitations to authenticated;
grant all on public.staff_invitations to service_role;

-- ---------------------------------------------------------------------------
-- record_staff_invitation(actor, email, user id, role)
-- ---------------------------------------------------------------------------
create or replace function public.record_staff_invitation(
  p_actor uuid,
  p_email text,
  p_user_id uuid,
  p_role public.app_role default null
)
returns public.staff_invitations
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  _email text := lower(btrim(coalesce(p_email, '')));
  _inv public.staff_invitations;
  _existed boolean;
  _role_added boolean := false;
begin
  -- Defence in depth: the edge function has already checked this with the caller's token.
  if p_actor is null or not public.has_role(p_actor, 'super_admin') then
    raise exception 'Only a super administrator can invite staff' using errcode = '42501';
  end if;
  if not public.is_valid_email(_email) then
    raise exception 'A valid email address is required' using errcode = '22023';
  end if;
  -- The invitation must point at the account the Auth service created for this very address.
  if p_user_id is null or not exists (
    select 1 from auth.users u where u.id = p_user_id and lower(u.email) = _email
  ) then
    raise exception 'The invited account does not match this email address' using errcode = '22023';
  end if;

  select exists (select 1 from public.staff_invitations i where i.email = _email) into _existed;

  insert into public.staff_invitations as i (email, role, user_id, invited_by)
  values (_email, p_role, p_user_id, p_actor)
  on conflict (email) do update
    set role = coalesce(excluded.role, i.role),
        user_id = excluded.user_id,
        invited_by = excluded.invited_by,
        last_sent_at = now(),
        send_count = i.send_count + 1,
        -- a fresh invitation to an account that was deleted and invited again starts over
        accepted_at = case when i.user_id is distinct from excluded.user_id then null else i.accepted_at end
  returning * into _inv;

  if p_role is not null then
    insert into public.user_roles (user_id, role, granted_by)
    values (p_user_id, p_role, p_actor)
    on conflict (user_id, role) do nothing;
    _role_added := found;
  end if;

  -- The summary is a display-safe label for the super-admin-only "roles" activity feed.
  insert into public.audit_log (actor_id, actor_role, domain, table_name, record_id, action, changed_columns, summary)
  values (
    p_actor,
    'service_role',
    'roles',
    'staff_invitations',
    _inv.id::text,
    case when _existed then 'update' else 'insert' end,
    case when _existed then array['last_sent_at', 'send_count'] end,
    left(_email || case when p_role is not null
                        then ' (' || p_role::text || case when _role_added then ', role granted' else '' end || ')'
                        else '' end, 200)
  );

  return _inv;
end
$$;

revoke execute on function public.record_staff_invitation(uuid, text, uuid, public.app_role) from public, anon, authenticated;
grant execute on function public.record_staff_invitation(uuid, text, uuid, public.app_role) to service_role;

-- ---------------------------------------------------------------------------
-- accepted_at: set when the invited person confirms the address (opens the link).
-- A side effect of an auth operation: it must never abort that operation.
-- ---------------------------------------------------------------------------
create or replace function public.tg_staff_invitation_accepted()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if new.email_confirmed_at is not null and old.email_confirmed_at is null then
    begin
      update public.staff_invitations
         set accepted_at = now()
       where user_id = new.id and accepted_at is null;
    exception when others then
      raise warning 'tg_staff_invitation_accepted: not recorded for %: % (%)', new.id, sqlerrm, sqlstate;
    end;
  end if;
  return new;
end
$$;

create trigger on_auth_user_invitation_accepted
  after update of email_confirmed_at on auth.users
  for each row execute function public.tg_staff_invitation_accepted();

revoke execute on function public.tg_staff_invitation_accepted() from public, anon, authenticated;
