-- Admin and platform, review fixes (migration 20261220120002): a role given with an invitation
-- lapses when the invitation is not accepted within 7 days of the last time it was sent.
begin;

insert into auth.users (id, email) values
  ('bbbbbbbb-0000-4000-8000-000000000011', 'rv-intime@example.test'),
  ('bbbbbbbb-0000-4000-8000-000000000012', 'rv-lapsed@example.test'),
  ('bbbbbbbb-0000-4000-8000-000000000013', 'rv-renewed@example.test'),
  ('bbbbbbbb-0000-4000-8000-000000000014', 'rv-norole@example.test'),
  ('bbbbbbbb-0000-4000-8000-000000000015', 'rv-never-invited@example.test');

select tests.as_service();
set local role service_role;
select public.record_staff_invitation(tests.uid('super_admin'), 'rv-intime@example.test',  'bbbbbbbb-0000-4000-8000-000000000011', 'prayer_team');
select public.record_staff_invitation(tests.uid('super_admin'), 'rv-lapsed@example.test',  'bbbbbbbb-0000-4000-8000-000000000012', 'super_admin');
select public.record_staff_invitation(tests.uid('super_admin'), 'rv-renewed@example.test', 'bbbbbbbb-0000-4000-8000-000000000013', 'finance_manager');
select public.record_staff_invitation(tests.uid('super_admin'), 'rv-norole@example.test',  'bbbbbbbb-0000-4000-8000-000000000014', null);
reset role;

-- three of them were sent eight days ago; one of those was sent again today
update public.staff_invitations set last_sent_at = now() - interval '8 days', created_at = now() - interval '8 days'
 where email in ('rv-lapsed@example.test', 'rv-renewed@example.test', 'rv-norole@example.test');
-- a second role granted by hand to the unaccepted account must lapse with the invitation too
insert into public.user_roles (user_id, role, granted_by)
values ('bbbbbbbb-0000-4000-8000-000000000012', 'ministry_admin', tests.uid('super_admin'));
select tests.as_service();
set local role service_role;
select public.record_staff_invitation(tests.uid('super_admin'), 'rv-renewed@example.test', 'bbbbbbbb-0000-4000-8000-000000000013', null);
reset role;

select tests.eq((select count(*) from public.user_roles where user_id = 'bbbbbbbb-0000-4000-8000-000000000012'), 2::bigint,
                'before acceptance the lapsed invitation still holds its roles');

-- ---- accepted in time: the role stays
update auth.users set email_confirmed_at = now() where id = 'bbbbbbbb-0000-4000-8000-000000000011';
select tests.ok((select accepted_at is not null and role = 'prayer_team' from public.staff_invitations where email = 'rv-intime@example.test'),
                'an invitation accepted in time is marked accepted and keeps its role');
select tests.ok(public.has_role('bbbbbbbb-0000-4000-8000-000000000011', 'prayer_team'), 'accepted in time: the person has the role');

-- ---- accepted after it lapsed: confirmed as an ordinary member, no role
update auth.users set email_confirmed_at = now() where id = 'bbbbbbbb-0000-4000-8000-000000000012';
select tests.eq((select count(*) from public.user_roles where user_id = 'bbbbbbbb-0000-4000-8000-000000000012'), 0::bigint,
                'a lapsed invitation gives no role when the address is confirmed later');
select tests.ok(not public.has_role('bbbbbbbb-0000-4000-8000-000000000012', 'super_admin'), 'lapsed: not a super_admin');
select tests.ok((select accepted_at is not null and role is null from public.staff_invitations where email = 'rv-lapsed@example.test'),
                'the lapsed invitation is closed and no longer names a role');
select tests.ok(exists (select 1 from public.audit_log a
                        where a.domain = 'roles' and a.table_name = 'staff_invitations' and a.action = 'update'
                          and a.summary = 'rv-lapsed@example.test (accepted after the invitation lapsed, role not given)'),
                'the audit log records that the role was not given');
select tests.ok((select email_confirmed_at is not null from auth.users where id = 'bbbbbbbb-0000-4000-8000-000000000012'),
                'the confirmation itself still succeeds');

-- ---- sent again: the seven days start over
update auth.users set email_confirmed_at = now() where id = 'bbbbbbbb-0000-4000-8000-000000000013';
select tests.ok(public.has_role('bbbbbbbb-0000-4000-8000-000000000013', 'finance_manager'),
                'sending the invitation again renews it: the role stays on acceptance');

-- ---- lapsed without a role: nothing to remove, still closed
update auth.users set email_confirmed_at = now() where id = 'bbbbbbbb-0000-4000-8000-000000000014';
select tests.ok((select accepted_at is not null from public.staff_invitations where email = 'rv-norole@example.test'),
                'a lapsed invitation without a role is simply closed');
select tests.ok(exists (select 1 from public.audit_log a where a.summary = 'rv-norole@example.test (accepted after the invitation lapsed)'),
                'and audited without claiming a role was withheld');

-- ---- accounts that were never invited are untouched
insert into public.user_roles (user_id, role, granted_by)
values ('bbbbbbbb-0000-4000-8000-000000000015', 'media_manager', tests.uid('super_admin'));
update auth.users set email_confirmed_at = now() where id = 'bbbbbbbb-0000-4000-8000-000000000015';
select tests.ok(public.has_role('bbbbbbbb-0000-4000-8000-000000000015', 'media_manager'),
                'confirming an account that was never invited leaves its roles alone');

-- ---- an accepted invitation is not reopened by later changes to the account
update public.staff_invitations set last_sent_at = now() - interval '30 days' where email = 'rv-intime@example.test';
update auth.users set email_confirmed_at = now() + interval '1 second' where id = 'bbbbbbbb-0000-4000-8000-000000000011';
select tests.ok(public.has_role('bbbbbbbb-0000-4000-8000-000000000011', 'prayer_team'),
                'a role accepted in time is never removed afterwards');

select tests.ok(not has_function_privilege('authenticated', 'public.tg_staff_invitation_accepted()', 'execute')
                and not has_function_privilege('anon', 'public.tg_staff_invitation_accepted()', 'execute'),
                'the trigger function is still not callable by clients');

rollback;
