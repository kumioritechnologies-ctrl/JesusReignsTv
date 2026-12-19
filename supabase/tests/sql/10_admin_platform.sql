-- Admin and platform (migrations 2026122012000x): staff invitations, which announcements the public
-- website can read, and the site_content key clean-up.
begin;

-- =============================================================== 1. staff invitations
-- ---- nobody but the service role can write or record an invitation
select tests.logout();
set local role anon;
select tests.throws('select * from public.staff_invitations', 'anon cannot read staff invitations', '42501');
select tests.throws($$select public.record_staff_invitation(gen_random_uuid(), 'a@example.test', gen_random_uuid(), null)$$,
                    'anon cannot record an invitation', '42501');
reset role;
select tests.login('super_admin');
set local role authenticated;
select tests.throws($$insert into public.staff_invitations (email) values ('direct@example.test')$$,
                    'even a super_admin cannot insert an invitation directly', '42501');
select tests.throws($$select public.record_staff_invitation(tests.uid('super_admin'), 'a@example.test', gen_random_uuid(), null)$$,
                    'even a super_admin cannot call record_staff_invitation from the browser', '42501');
reset role;
select tests.ok(not has_function_privilege('authenticated', 'public.record_staff_invitation(uuid, text, uuid, public.app_role)', 'execute')
                and not has_function_privilege('anon', 'public.record_staff_invitation(uuid, text, uuid, public.app_role)', 'execute')
                and has_function_privilege('service_role', 'public.record_staff_invitation(uuid, text, uuid, public.app_role)', 'execute'),
                'only service_role may execute record_staff_invitation');
select tests.ok(not has_function_privilege('authenticated', 'public.tg_staff_invitation_accepted()', 'execute'),
                'the accepted trigger function is not callable by clients');
select tests.ok((select relrowsecurity from pg_class where oid = 'public.staff_invitations'::regclass), 'staff_invitations has RLS enabled');

-- ---- the Auth service creates the invited (unconfirmed) account; the function records it
insert into auth.users (id, email) values
  ('bbbbbbbb-0000-4000-8000-000000000001', 'invited-one@example.test'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'invited-two@example.test');

select tests.as_service();
set local role service_role;
select tests.throws($$select public.record_staff_invitation(tests.uid('ministry_admin'), 'invited-one@example.test', 'bbbbbbbb-0000-4000-8000-000000000001', 'prayer_team')$$,
                    'an actor who is not a super_admin is refused, even through the service role', '42501');
select tests.throws($$select public.record_staff_invitation(null, 'invited-one@example.test', 'bbbbbbbb-0000-4000-8000-000000000001', null)$$,
                    'a missing actor is refused', '42501');
select tests.throws($$select public.record_staff_invitation(tests.uid('super_admin'), 'not-an-email', 'bbbbbbbb-0000-4000-8000-000000000001', null)$$,
                    'an invalid address is refused', '22023');
select tests.throws($$select public.record_staff_invitation(tests.uid('super_admin'), 'someone-else@example.test', 'bbbbbbbb-0000-4000-8000-000000000001', 'super_admin')$$,
                    'the account must belong to the invited address', '22023');
select tests.throws($$select public.record_staff_invitation(tests.uid('super_admin'), 'member_a@example.test', 'bbbbbbbb-0000-4000-8000-000000000001', 'super_admin')$$,
                    'a role cannot be steered onto a different account than the invited address', '22023');
reset role;
select tests.eq((select count(*) from public.staff_invitations), 0::bigint, 'refused calls record nothing');
select tests.eq((select count(*) from public.user_roles where user_id::text like 'bbbbbbbb-%'), 0::bigint, 'refused calls grant nothing');

select tests.as_service();
set local role service_role;
select tests.lives($$select public.record_staff_invitation(tests.uid('super_admin'), '  Invited-One@Example.test ', 'bbbbbbbb-0000-4000-8000-000000000001', 'prayer_team')$$,
                   'the service role records an invitation with a role');
reset role;
select tests.ok((select i.email = 'invited-one@example.test' and i.role = 'prayer_team' and i.send_count = 1 and i.accepted_at is null
                        and i.invited_by = tests.uid('super_admin') and i.user_id = 'bbbbbbbb-0000-4000-8000-000000000001'
                 from public.staff_invitations i where i.email = 'invited-one@example.test'),
                'the invitation is stored against the lower-cased address, the inviter and the account');
select tests.ok((select ur.granted_by = tests.uid('super_admin') from public.user_roles ur
                 where ur.user_id = 'bbbbbbbb-0000-4000-8000-000000000001' and ur.role = 'prayer_team'),
                'the chosen role is granted and names the super administrator who granted it');
select tests.ok(exists (select 1 from public.audit_log a
                        where a.domain = 'roles' and a.table_name = 'staff_invitations' and a.action = 'insert'
                          and a.actor_id = tests.uid('super_admin')
                          and a.summary = 'invited-one@example.test (prayer_team, role granted)'),
                'the audit log names the acting super administrator and what was done');

-- ---- sending again: one row, the role is not duplicated, the audit trail grows
select tests.as_service();
set local role service_role;
select public.record_staff_invitation(tests.uid('super_admin'), 'invited-one@example.test', 'bbbbbbbb-0000-4000-8000-000000000001', 'prayer_team');
select public.record_staff_invitation(tests.uid('super_admin'), 'invited-one@example.test', 'bbbbbbbb-0000-4000-8000-000000000001', null);
reset role;
select tests.ok((select count(*) = 1 and max(send_count) = 3 and max(role::text) = 'prayer_team'
                 from public.staff_invitations where email = 'invited-one@example.test'),
                'a repeat invitation updates the same row and keeps the role');
select tests.eq((select count(*) from public.user_roles where user_id = 'bbbbbbbb-0000-4000-8000-000000000001'), 1::bigint,
                'a repeat invitation does not duplicate the role');
select tests.eq((select count(*) from public.audit_log a where a.table_name = 'staff_invitations' and a.action = 'update'
                   and a.actor_id = tests.uid('super_admin') and a.summary like 'invited-one@example.test%'), 2::bigint,
                'each repeat is audited');

-- ---- an invitation without a role grants nothing
select tests.as_service();
set local role service_role;
select public.record_staff_invitation(tests.uid('super_admin'), 'invited-two@example.test', 'bbbbbbbb-0000-4000-8000-000000000002', null);
reset role;
select tests.ok((select role is null from public.staff_invitations where email = 'invited-two@example.test'), 'an invitation can carry no role');
select tests.eq((select count(*) from public.user_roles where user_id = 'bbbbbbbb-0000-4000-8000-000000000002'), 0::bigint,
                'an invitation without a role grants no role');

-- ---- who can read the list
select tests.login('super_admin');
set local role authenticated;
select tests.eq(tests.rows('select * from public.staff_invitations'), 2::bigint, 'a super_admin sees the invitations');
select tests.throws($$update public.staff_invitations set role = 'super_admin'$$, 'a super_admin cannot edit an invitation', '42501');
select tests.throws($$delete from public.staff_invitations$$, 'a super_admin cannot delete an invitation', '42501');
reset role;
select tests.login('ministry_admin');
set local role authenticated;
select tests.eq(tests.rows('select * from public.staff_invitations'), 0::bigint, 'a ministry_admin sees no invitations');
select tests.eq(tests.rows($$select * from public.audit_log where table_name = 'staff_invitations'$$), 0::bigint,
                'a ministry_admin does not see invitation activity');
reset role;
select tests.login('member_a');
set local role authenticated;
select tests.eq(tests.rows('select * from public.staff_invitations'), 0::bigint, 'a member sees no invitations');
reset role;
select set_config('request.jwt.claims', json_build_object('sub', 'bbbbbbbb-0000-4000-8000-000000000001', 'role', 'authenticated')::text, true);
set local role authenticated;
select tests.eq(tests.rows('select * from public.staff_invitations'), 0::bigint, 'the invited person cannot read invitations, their own included');
reset role;

-- ---- accepting: confirming the address stamps accepted_at, once
update auth.users set email_confirmed_at = now() where id = 'bbbbbbbb-0000-4000-8000-000000000001';
select tests.ok((select accepted_at is not null from public.staff_invitations where email = 'invited-one@example.test'),
                'confirming the invited address marks the invitation accepted');
select tests.ok((select accepted_at is null from public.staff_invitations where email = 'invited-two@example.test'),
                'other invitations stay pending');
-- deleting the invited account keeps the record, without the account link
delete from auth.users where id = 'bbbbbbbb-0000-4000-8000-000000000002';
select tests.ok((select user_id is null from public.staff_invitations where email = 'invited-two@example.test'),
                'deleting the invited account keeps the invitation record');

-- =============================================================== 2. announcements on the public website
-- The public banner reads announcements with the anon key. RLS, not the website, decides what it gets.
delete from public.announcements;
insert into public.announcements (title, audience, is_published, published_at, expires_at) values
  ('Public live',        'public',   true,  now() - interval '1 hour', null),
  ('Public live, ends',  'public',   true,  now() - interval '1 hour', now() + interval '1 day'),
  ('Public scheduled',   'public',   true,  now() + interval '1 day',  null),
  ('Public expired',     'public',   true,  now() - interval '2 days', now() - interval '1 hour'),
  ('Public draft',       'public',   false, null,                      null),
  ('Members live',       'members',  true,  now() - interval '1 hour', null),
  ('Partners live',      'partners', true,  now() - interval '1 hour', null);

select tests.logout();
set local role anon;
select tests.eq((select array_agg(title order by title) from public.announcements),
                array['Public live', 'Public live, ends'],
                'anon reads only published public announcements inside their publish window');
select tests.eq(tests.rows($$select * from public.announcements where audience <> 'public'$$), 0::bigint,
                'anon cannot read member or partner announcements, even when asking for them');
select tests.eq(tests.rows($$select * from public.announcements where title in ('Public scheduled', 'Public expired', 'Public draft')$$), 0::bigint,
                'anon cannot read scheduled, expired or draft public announcements');
select tests.throws($$insert into public.announcements (title, audience, is_published, published_at) values ('x', 'public', true, now())$$,
                    'anon cannot create an announcement', '42501');
reset role;
select tests.login('member_a');
set local role authenticated;
select tests.eq((select array_agg(title order by title) from public.announcements),
                array['Members live', 'Public live', 'Public live, ends'],
                'a member reads public and member announcements, not partner ones');
reset role;

-- =============================================================== 3. site_content key clean-up
-- The seed now writes the keys the website reads; none of the ignored ones remain.
select tests.eq(tests.rows($$select * from public.site_content where key in ('contact.details', 'social.links', 'seo.defaults')$$), 0::bigint,
                'the seed no longer creates keys the website ignores');
select tests.eq(tests.rows($$select * from public.site_content where key in ('site.contact', 'site.social', 'site.seo')$$), 3::bigint,
                'the seed creates site.contact, site.social and site.seo');
select tests.eq((select count(*) from public.site_content c, jsonb_each(c.value) f
                 where c.key not in ('giving.eft_details') and jsonb_typeof(f.value) <> 'string'), 0::bigint,
                'every seeded content field is a plain string (what the website reads)');
select tests.eq((select count(*) from public.site_content c
                 where c.key like 'policies.%' and (c.value ? 'body' or not c.value ? 'text')), 0::bigint,
                'seeded policy rows use the field "text", not "body"');
select tests.ok((select c.value ? 'supporting' and not c.value ? 'supporting_text' from public.site_content c where c.key = 'home.hero'),
                'the seeded hero uses the field "supporting"');
select tests.eq((select array_agg(key order by key) from public.site_content where not is_placeholder),
                array['about.ministry', 'founder.biography', 'home.hero', 'home.vision', 'home.visionary'],
                'rows carrying supplied text are not flagged as placeholders');
select tests.eq((select count(*) from public.site_content c, jsonb_each_text(c.value) f
                 where c.key in ('site.contact', 'site.seo', 'policies.privacy', 'policies.terms', 'policies.donation')
                   and f.value ilike '%[placeholder]%'), 0::bigint,
                'no "[Placeholder]" text is seeded into contact details, the search description or the legal pages');

-- ---- the migration, run against a database seeded the old way
delete from public.site_content;
insert into public.site_content (key, value, description, is_placeholder) values
  ('home.hero', jsonb_build_object('headline', 'THE GOSPEL TO THE NATIONS.', 'supporting_text', 'Old supporting line',
                                   'primary_cta', jsonb_build_object('label', 'Watch', 'href', '/watch')), 'hero', false),
  ('home.vision', jsonb_build_object('title', 'The Vision', 'body', 'Supplied vision text', 'image_url', null), 'vision', true),
  ('home.visionary', jsonb_build_object('name', 'N', 'roles', jsonb_build_array('Father', 'Husband', 'Prophet'), 'short_bio', 'Supplied bio'), 'visionary', true),
  ('about.ministry', jsonb_build_object('title', 'About', 'body', '[Placeholder] About text awaiting confirmation.'), 'about', true),
  ('founder.biography', jsonb_build_object('roles', 'Already, A, String', 'story', 'Supplied story', 'calling', '[Placeholder] Calling.'), 'founder', true),
  ('contact.details', jsonb_build_object('email', null, 'phone', '+27 11 000 0000', 'address', '[Placeholder] Address awaiting confirmation.', 'office_hours', '[Placeholder]'), 'contact', true),
  ('social.links', jsonb_build_object('youtube', 'https://www.youtube.com/@Example', 'facebook', null, 'instagram', null, 'x', null, 'tiktok', null), 'social', true),
  ('seo.defaults', jsonb_build_object('site_name', 'Jesus Reigns TV', 'default_description', '[Placeholder] Default meta description awaiting confirmation.', 'og_image_url', null), 'seo', true),
  ('policies.privacy', jsonb_build_object('title', 'Privacy Policy', 'body', '[Placeholder] Privacy policy awaiting legal review.', 'version', null), 'privacy', true),
  ('policies.terms', jsonb_build_object('title', 'Terms', 'body', 'Real terms a lawyer wrote.', 'version', '1'), 'terms', true),
  ('policies.donation', jsonb_build_object('title', 'Donation policy', 'text', 'Text staff saved.', 'body', 'stale body'), 'donation', false);

\ir ../../migrations/20261220120001_site_content_keys.sql

select tests.eq(tests.rows($$select * from public.site_content where key in ('contact.details', 'social.links', 'seo.defaults')$$), 0::bigint,
                'migration: the three ignored keys are renamed');
select tests.eq((select value from public.site_content where key = 'site.contact'),
                jsonb_build_object('email', '', 'phone', '+27 11 000 0000', 'whatsapp', '', 'address', '', 'office_hours', ''),
                'migration: contact details keep real values and drop placeholder text');
select tests.eq((select value from public.site_content where key = 'site.social'),
                jsonb_build_object('youtube', 'https://www.youtube.com/@Example', 'facebook', '', 'instagram', '', 'tiktok', '', 'x', ''),
                'migration: social links keep the https link and turn nulls into empty strings');
select tests.eq((select value from public.site_content where key = 'site.seo'), jsonb_build_object('description', '', 'image', ''),
                'migration: the placeholder meta description is not carried over');
select tests.eq((select value from public.site_content where key = 'policies.privacy'), jsonb_build_object('title', 'Privacy Policy', 'version', null),
                'migration: a placeholder policy body is dropped so the built-in draft shows');
select tests.eq((select value ->> 'text' from public.site_content where key = 'policies.terms'), 'Real terms a lawyer wrote.',
                'migration: a real policy body becomes the page text');
select tests.eq((select value from public.site_content where key = 'policies.donation'),
                jsonb_build_object('title', 'Donation policy', 'text', 'Text staff saved.', 'body', 'stale body'),
                'migration: a policy that already has text is left exactly as it is');
select tests.ok((select value ->> 'supporting' = 'Old supporting line' and not value ? 'supporting_text'
                        and value ->> 'headline' = 'THE GOSPEL TO THE NATIONS.' and value ? 'primary_cta'
                 from public.site_content where key = 'home.hero'),
                'migration: the hero supporting text is renamed and nothing else in the row changes');
select tests.eq((select value ->> 'roles' from public.site_content where key = 'home.visionary'), 'Father, Husband, Prophet',
                'migration: a roles array becomes a comma-separated string, in order');
select tests.eq((select value ->> 'roles' from public.site_content where key = 'founder.biography'), 'Already, A, String',
                'migration: a roles string is left alone');
select tests.eq((select array_agg(key order by key) from public.site_content where not is_placeholder),
                array['founder.biography', 'home.hero', 'home.vision', 'home.visionary', 'policies.donation'],
                'migration: only rows whose main text is real lose the placeholder flag');

-- ---- it never replaces what the website already shows, and running it twice changes nothing
delete from public.site_content;
insert into public.site_content (key, value, is_placeholder) values
  ('site.contact', jsonb_build_object('email', 'office@example.test', 'phone', '', 'whatsapp', '', 'address', 'Saved by staff', 'office_hours', ''), false),
  ('contact.details', jsonb_build_object('email', 'old@example.test', 'address', 'Old address'), true),
  ('home.hero', jsonb_build_object('headline', 'Staff headline', 'supporting', 'Staff supporting', 'supporting_text', 'Old'), false);
create temp table before_migration on commit drop as select key, value, is_placeholder from public.site_content;

\ir ../../migrations/20261220120001_site_content_keys.sql
\ir ../../migrations/20261220120001_site_content_keys.sql

select tests.eq((select count(*) from public.site_content c join before_migration b using (key)
                 where c.value = b.value and c.is_placeholder = b.is_placeholder), 3::bigint,
                'migration: rows the website already reads, and old rows whose target exists, are untouched');
select tests.eq((select count(*) from public.site_content), 3::bigint, 'migration: no rows are added or removed in that case');

rollback;
