-- Staff (member managers) may update other members' profiles, but consent and
-- marketing opt-ins belong to the member alone (spec §12, POPIA).
--
-- Before this migration the protect trigger froze email/deletion_* for every
-- client, but let anyone allowed by the UPDATE policy (the member, or a
-- can_manage_members() staff user) stamp privacy_consent_at and switch the
-- pref_* opt-ins on. A ministry_admin could therefore create a consent record
-- and a marketing opt-in the member never gave.
--
-- Now, when the caller is not the row's owner:
--   * privacy_consent_at and privacy_policy_version are frozen;
--   * pref_ministry_updates / pref_event_updates / pref_partner_updates can be
--     switched OFF (honouring an opt-out the member asked staff to record) but
--     never switched ON.
-- The member's own updates behave exactly as before.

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

  if auth.uid() is distinct from old.id then
    -- someone other than the member: no consent or opt-in on their behalf
    new.privacy_consent_at := old.privacy_consent_at;
    new.privacy_policy_version := old.privacy_policy_version;
    new.pref_ministry_updates := old.pref_ministry_updates and new.pref_ministry_updates;
    new.pref_event_updates := old.pref_event_updates and new.pref_event_updates;
    new.pref_partner_updates := old.pref_partner_updates and new.pref_partner_updates;
    return new;
  end if;

  -- consent may be given (stamped now()) but not back-dated or silently altered
  if new.privacy_consent_at is distinct from old.privacy_consent_at then
    new.privacy_consent_at := case when new.privacy_consent_at is null then old.privacy_consent_at else now() end;
  end if;
  return new;
end
$$;

revoke execute on function public.tg_profiles_protect() from public, anon, authenticated;
