-- =============================================================================
-- Staff invitations: a role given with an invitation lapses if the invitation is not accepted in time
-- (review fix, admin and platform).
--
-- record_staff_invitation grants the chosen role when the invitation is sent, on an account that
-- cannot sign in yet. The emailed link expires after a short time, but the role did not: the
-- unaccepted account kept it for good, and any later confirmation of that address (a password-reset
-- email requested months afterwards, for example) switched the role on. Staff access offered once
-- must not stay on offer for ever.
--
-- Now, when an invited address is confirmed:
--   * within 7 days of the last time the invitation was sent: as before, the invitation is marked
--     accepted and the role granted with it stays;
--   * later than that: every role on the account is removed BEFORE the confirmation completes, the
--     invitation is marked accepted without a role, and the audit log says so. The person becomes
--     an ordinary member; a super administrator can grant the role again on the Staff roles screen.
-- "Send again" renews the 7 days (it updates last_sent_at).
--
-- The account had never been confirmed, so no role on it could have been used before this point:
-- removing them all takes nothing away from anyone.
--
-- Nothing here needs a superuser: the function is replaced in place and the existing trigger
-- (on_auth_user_invitation_accepted) keeps pointing at it.
-- =============================================================================

create or replace function public.tg_staff_invitation_accepted()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  _inv public.staff_invitations;
  -- Keep in step with INVITATION_VALID_DAYS in src/features/admin/core/invitations.ts.
  _valid_for constant interval := interval '7 days';
  _removed integer := 0;
begin
  if new.email_confirmed_at is null or old.email_confirmed_at is not null then
    return new;
  end if;

  select i.* into _inv
    from public.staff_invitations i
   where i.user_id = new.id and i.accepted_at is null
   for update;
  if not found then
    return new;
  end if;

  if _inv.last_sent_at < now() - _valid_for then
    -- Lapsed. Deliberately NOT inside an exception handler: if the role cannot be removed, the
    -- confirmation fails rather than switching on access that was offered too long ago.
    delete from public.user_roles ur where ur.user_id = new.id;
    get diagnostics _removed = row_count;

    update public.staff_invitations i
       set accepted_at = now(), role = null
     where i.id = _inv.id;

    insert into public.audit_log (actor_id, actor_role, domain, table_name, record_id, action, changed_columns, summary)
    values (
      null,
      session_user::text,
      'roles',
      'staff_invitations',
      _inv.id::text,
      'update',
      array['accepted_at', 'role'],
      left(_inv.email || ' (accepted after the invitation lapsed'
           || case when _removed > 0 then ', role not given' else '' end || ')', 200)
    );
    return new;
  end if;

  -- In time: only a record of the fact, which must never abort the auth operation.
  begin
    update public.staff_invitations i
       set accepted_at = now()
     where i.id = _inv.id;
  exception when others then
    raise warning 'tg_staff_invitation_accepted: not recorded for %: % (%)', new.id, sqlerrm, sqlstate;
  end;
  return new;
end
$$;

revoke execute on function public.tg_staff_invitation_accepted() from public, anon, authenticated;
