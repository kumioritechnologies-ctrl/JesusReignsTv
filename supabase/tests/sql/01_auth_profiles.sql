-- Auth triggers + profiles: sign-up creates a profile from metadata, email
-- confirmation enqueues the welcome email (regression: GoTrue /verify 500 from an
-- ambiguous column in enqueue_email), side effects never block auth, members
-- only see/edit their own profile.
begin;

-- ---------------------------------------------------------------- sign-up (as GoTrue would: unconfirmed)
insert into auth.users (id, email, raw_user_meta_data) values
  ('33333333-3333-4333-8333-333333333333', 'New.Member@Example.test',
   '{"first_name":" Thandi ","last_name":"Nkosi","country":"South Africa","phone":"+27 82 123 4567",
     "pref_ministry_updates":true,"pref_event_updates":"true","pref_partner_updates":false,
     "privacy_consent":true,"privacy_policy_version":"2026-12"}');

select tests.eq((select first_name from public.profiles where id = '33333333-3333-4333-8333-333333333333'), 'Thandi', 'profile trigger: first_name from metadata (trimmed)');
select tests.eq((select last_name from public.profiles where id = '33333333-3333-4333-8333-333333333333'), 'Nkosi', 'profile trigger: last_name');
select tests.eq((select country from public.profiles where id = '33333333-3333-4333-8333-333333333333'), 'South Africa', 'profile trigger: country');
select tests.eq((select phone from public.profiles where id = '33333333-3333-4333-8333-333333333333'), '+27 82 123 4567', 'profile trigger: phone');
select tests.ok((select pref_ministry_updates and pref_event_updates and not pref_partner_updates
                 from public.profiles where id = '33333333-3333-4333-8333-333333333333'), 'profile trigger: communication prefs (bool + "true" string)');
select tests.ok((select privacy_consent_at is not null and privacy_policy_version = '2026-12'
                 from public.profiles where id = '33333333-3333-4333-8333-333333333333'), 'profile trigger: privacy consent stamped server-side');
select tests.eq((select email from public.profiles where id = '33333333-3333-4333-8333-333333333333'), 'New.Member@Example.test', 'profile trigger: email copied');
select tests.eq((select count(*) from public.email_outbox where template_key = 'member_welcome'
                 and related_id = '33333333-3333-4333-8333-333333333333'), 0::bigint, 'no welcome email before confirmation');

-- ---------------------------------------------------------------- email confirmation (GoTrue /verify path)
select tests.lives($$update auth.users set email_confirmed_at = now() where id = '33333333-3333-4333-8333-333333333333'$$,
                   'confirming email (update auth.users.email_confirmed_at) succeeds');
select tests.eq((select count(*) from public.email_outbox where template_key = 'member_welcome'
                 and related_id = '33333333-3333-4333-8333-333333333333'), 1::bigint, 'confirmation enqueues exactly one member_welcome email');
select tests.eq((select recipient_email from public.email_outbox where template_key = 'member_welcome'
                 and related_id = '33333333-3333-4333-8333-333333333333'), 'new.member@example.test', 'welcome email recipient lower-cased');
select tests.ok((select welcomed_at is not null from public.profiles where id = '33333333-3333-4333-8333-333333333333'), 'profile.welcomed_at set');

-- re-confirm / unrelated update must not duplicate
update auth.users set email_confirmed_at = null where id = '33333333-3333-4333-8333-333333333333';
update auth.users set email_confirmed_at = now() where id = '33333333-3333-4333-8333-333333333333';
select tests.eq((select count(*) from public.email_outbox where template_key = 'member_welcome'
                 and related_id = '33333333-3333-4333-8333-333333333333'), 1::bigint, 'welcome email is idempotent (dedupe_key)');

-- direct call of enqueue_email with a dedupe_key (the exact statement that used to be ambiguous)
select tests.ok(public.enqueue_email('test_template', 'x@example.test', null, '{}'::jsonb, null, null, 'dedupe:test') is not null,
                'enqueue_email with dedupe_key inserts');
select tests.ok(public.enqueue_email('test_template', 'x@example.test', null, '{}'::jsonb, null, null, 'dedupe:test') is null,
                'enqueue_email with same dedupe_key is a no-op');
select tests.ok(public.enqueue_email('test_template', 'not-an-email') is null, 'enqueue_email skips invalid addresses');

-- email change syncs to profile
update auth.users set email = 'changed@example.test' where id = '33333333-3333-4333-8333-333333333333';
select tests.eq((select email from public.profiles where id = '33333333-3333-4333-8333-333333333333'), 'changed@example.test', 'auth email change syncs to profile');

-- already-confirmed sign-up (admin invite / autoconfirm) gets welcome on insert
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
values ('44444444-4444-4444-8444-444444444444', 'autoconfirm@example.test', now(), '{}');
select tests.eq((select count(*) from public.email_outbox where template_key = 'member_welcome'
                 and related_id = '44444444-4444-4444-8444-444444444444'), 1::bigint, 'autoconfirmed sign-up enqueues welcome');
select tests.ok((select first_name is null and privacy_consent_at is null from public.profiles
                 where id = '44444444-4444-4444-8444-444444444444'), 'empty metadata gives empty profile, no consent');

-- garbage metadata never blocks sign-up
select tests.lives($$insert into auth.users (id, email, raw_user_meta_data) values
  ('55555555-5555-4555-8555-555555555555', 'junk@example.test',
   jsonb_build_object('first_name', repeat('x', 500), 'phone', 'call me maybe', 'privacy_consent', 'banana',
                      'pref_ministry_updates', 42, 'country', ''))$$,
  'sign-up with junk metadata succeeds');
select tests.ok((select char_length(first_name) = 100 and phone is null and privacy_consent_at is null
                        and not pref_ministry_updates and country is null
                 from public.profiles where id = '55555555-5555-4555-8555-555555555555'), 'junk metadata sanitised');

-- side-effect failure must NOT block confirmation: break the outbox temporarily
alter table public.email_outbox add constraint tmp_block_all check (false) not valid;
select tests.lives($$update auth.users set email_confirmed_at = now() where id = '55555555-5555-4555-8555-555555555555'$$,
                   'confirmation still succeeds when enqueueing the welcome email fails');
select tests.ok((select email_confirmed_at is not null from auth.users where id = '55555555-5555-4555-8555-555555555555'),
                'user is confirmed despite the email failure');
select tests.lives($$insert into auth.users (id, email, email_confirmed_at) values
                   ('66666666-6666-4666-8666-666666666666', 'blocked-outbox@example.test', now())$$,
                   'autoconfirmed sign-up succeeds when the welcome email fails');
select tests.ok(exists (select 1 from public.profiles where id = '66666666-6666-4666-8666-666666666666'),
                'profile still created when the welcome email fails');
alter table public.email_outbox drop constraint tmp_block_all;

-- deleting the auth user cascades
delete from auth.users where id = '44444444-4444-4444-8444-444444444444';
select tests.ok(not exists (select 1 from public.profiles where id = '44444444-4444-4444-8444-444444444444'), 'auth user delete cascades to profile');

-- ---------------------------------------------------------------- RLS on profiles
select tests.logout();
set local role anon;
select tests.throws('select * from public.profiles', 'anon cannot read profiles', '42501');
reset role;

select tests.login('member_a');
set local role authenticated;
select tests.eq(tests.rows('select * from public.profiles'), 1::bigint, 'member A sees only own profile');
select tests.eq(tests.rows($$select * from public.profiles where id = tests.uid('member_b')$$), 0::bigint, 'member A cannot see member B profile');
select tests.eq(tests.affected($$update public.profiles set first_name = 'Hacked' where id = tests.uid('member_b')$$), 0::bigint, 'member A cannot update member B profile');
select tests.eq(tests.affected($$update public.profiles set first_name = 'Alice', pref_event_updates = true where id = tests.uid('member_a')$$), 1::bigint, 'member A updates own profile');
update public.profiles set email = 'evil@example.test', deletion_requested_at = now() - interval '1 year',
       created_at = now() - interval '10 years', welcomed_at = null
 where id = tests.uid('member_a');
select tests.ok((select email = 'member_a@example.test' and deletion_requested_at is null
                        and created_at > now() - interval '1 day' and welcomed_at is not null
                 from public.profiles where id = tests.uid('member_a')), 'member cannot change email / deletion / created_at / welcomed_at directly');
select tests.throws($$delete from public.profiles where id = tests.uid('member_a')$$, 'member cannot delete profile row', '42501');

-- account deletion request
select tests.ok(public.request_account_deletion('moving on') is not null, 'request_account_deletion returns timestamp');
select tests.ok((select deletion_requested_at is not null and deletion_reason = 'moving on'
                 from public.profiles where id = tests.uid('member_a')), 'deletion request recorded');
select public.cancel_account_deletion();
select tests.ok((select deletion_requested_at is null from public.profiles where id = tests.uid('member_a')), 'deletion request cancelled');
reset role;

select tests.logout();
set local role anon;
select tests.throws($$select public.request_account_deletion(null)$$, 'anon cannot call request_account_deletion', '42501');
reset role;

-- staff visibility of members
select tests.login('ministry_admin');
set local role authenticated;
select tests.ok(tests.rows('select * from public.profiles') >= 8, 'ministry_admin sees all member profiles');
reset role;
select tests.login('super_admin');
set local role authenticated;
select tests.ok(tests.rows('select * from public.profiles') >= 8, 'super_admin sees all member profiles');
reset role;
do $$
declare r text;
begin
  foreach r in array array['media_manager', 'events_manager', 'prayer_team', 'finance_manager'] loop
    perform tests.login(r);
    execute 'set local role authenticated';
    perform tests.eq(tests.rows('select * from public.profiles'), 1::bigint, r || ' sees only own profile');
    execute 'reset role';
  end loop;
end $$;

rollback;
