-- has_role / has_any_role must not tell browser callers about other accounts (migration 20261220140000).
begin;

select tests.logout();
set local role anon;
select tests.eq(public.has_role(tests.uid('super_admin'), 'super_admin'), false, 'a visitor cannot ask whether an account is a super admin');
select tests.eq(public.has_any_role(tests.uid('super_admin'), array['super_admin']::public.app_role[]), false, 'a visitor cannot ask with has_any_role either');
reset role;

select tests.login('member_a');
set local role authenticated;
select tests.eq(public.has_role(tests.uid('super_admin'), 'super_admin'), false, 'a member cannot ask about another account');
select tests.eq(public.has_role(tests.uid('member_a'), 'super_admin'), false, 'a member asking about themselves gets the true answer (no role)');
reset role;

select tests.login('super_admin');
set local role authenticated;
select tests.eq(public.has_role(tests.uid('super_admin'), 'super_admin'), true, 'a super admin asking about themselves gets true');
select tests.eq(public.is_super_admin(), true, 'is_super_admin still works for a super admin');
select tests.eq(public.is_staff(), true, 'is_staff still works for a super admin');
reset role;

select tests.as_service();
select tests.eq(public.has_role(tests.uid('super_admin'), 'super_admin'), true, 'the service role can still check any account');

rollback;
