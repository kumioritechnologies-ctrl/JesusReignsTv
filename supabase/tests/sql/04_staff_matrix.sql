-- Staff role-to-capability matrix (docs/SCHEMA.md §2). For every staff role:
-- exactly the expected tables are readable, the expected writes succeed, the
-- rest are denied; finance is invisible unless entitled; stats RPCs gated.
begin;

-- ---------------------------------------------------------------- fixtures (owner)
insert into public.prayer_requests (id, user_id, request, privacy_consent, is_confidential) values
  ('e0000000-0000-4000-8000-000000000001', tests.uid('member_a'), 'Normal prayer', true, false),
  ('e0000000-0000-4000-8000-000000000002', tests.uid('member_b'), 'Confidential prayer', true, true);
insert into public.prayer_request_notes (prayer_request_id, author_id, note) values
  ('e0000000-0000-4000-8000-000000000001', tests.uid('prayer_team'), 'Prayed on Tuesday');
insert into public.testimonies (id, user_id, submitter_name, body, consent_to_publish) values
  ('f0000000-0000-4000-8000-000000000001', tests.uid('member_a'), 'Alice Tester', 'Consented testimony body text.', true),
  ('f0000000-0000-4000-8000-000000000002', tests.uid('member_b'), 'Bob Tester', 'No consent testimony body text.', false);
insert into public.newsletter_subscribers (email) values ('sub@example.test');
insert into public.contact_submissions (full_name, email, message) values ('C', 'c@example.test', 'Hello ministry');
insert into public.event_registrations (event_id, user_id, full_name, email) values
  ('00000000-0000-4000-a000-000000000301', tests.uid('member_a'), 'Alice', 'member_a@example.test');
insert into public.partners (id, user_id, full_name, email) values ('b0000000-0000-4000-8000-0000000000a1', tests.uid('member_a'), 'Alice', 'member_a@example.test');
insert into public.subscriptions (id, user_id, amount_cents, frequency, status, provider) values
  ('c0000000-0000-4000-8000-0000000000a1', tests.uid('member_a'), 20000, 'monthly', 'active', 'payfast'),
  ('c0000000-0000-4000-8000-0000000000a2', tests.uid('member_b'), 120000, 'annual', 'active', 'payfast');
insert into public.donations (id, user_id, amount_cents, frequency, status, provider, partnership_category_id) values
  ('d0000000-0000-4000-8000-0000000000a1', tests.uid('member_a'), 15000, 'once', 'paid', 'payfast', (select id from public.partnership_categories where slug = 'media-broadcast')),
  ('d0000000-0000-4000-8000-0000000000a2', tests.uid('member_a'), 20000, 'monthly', 'paid', 'payfast', (select id from public.partnership_categories where slug = 'media-broadcast')),
  ('d0000000-0000-4000-8000-0000000000a3', null, 5000, 'once', 'paid', 'eft', null),
  ('d0000000-0000-4000-8000-0000000000a4', null, 7000, 'once', 'failed', 'payfast', null);
insert into public.payment_events (provider, event_id, donation_id) values ('payfast', 'evt-1', 'd0000000-0000-4000-8000-0000000000a1');
insert into public.refund_requests (donation_id, requested_by, reason) values ('d0000000-0000-4000-8000-0000000000a1', tests.uid('member_a'), 'Duplicate gift');
insert into public.partnership_offers (full_name, email, offer_type, message) values ('O', 'o@example.test', 'equipment', 'I have cameras');
insert into public.videos (slug, title) values ('staff-draft', 'Staff draft video');
insert into public.events (slug, title, starts_at) values ('staff-draft-event', 'Staff draft event', now() + interval '5 days');

-- ---------------------------------------------------------------- read matrix
create temp table read_matrix (tbl text, query text, roles text[]);
grant select on read_matrix to public;
insert into read_matrix values
  ('profiles (others)',      'select * from public.profiles where id <> auth.uid()',            '{super_admin,ministry_admin}'),
  ('user_roles (others)',    'select * from public.user_roles where user_id <> auth.uid()',      '{super_admin}'),
  ('prayer_requests',        'select * from public.prayer_requests',                               '{super_admin,ministry_admin,prayer_team}'),
  ('confidential prayer',    'select * from public.prayer_requests where is_confidential',         '{super_admin,ministry_admin}'),
  ('prayer_request_notes',   'select * from public.prayer_request_notes',                          '{super_admin,ministry_admin,prayer_team}'),
  ('testimonies',            'select * from public.testimonies',                                   '{super_admin,ministry_admin,prayer_team}'),
  ('newsletter_subscribers', 'select * from public.newsletter_subscribers',                        '{super_admin,ministry_admin}'),
  ('contact_submissions',    'select * from public.contact_submissions',                           '{super_admin,ministry_admin}'),
  ('event_registrations',    'select * from public.event_registrations',                           '{super_admin,ministry_admin,events_manager}'),
  ('draft events',           $$select * from public.events where status = 'draft'$$,               '{super_admin,ministry_admin,events_manager}'),
  ('draft videos',           'select * from public.videos where not is_published',                 '{super_admin,ministry_admin,media_manager}'),
  ('partners',               'select * from public.partners',                                      '{super_admin,finance_manager}'),
  ('donations',              'select * from public.donations',                                     '{super_admin,finance_manager}'),
  ('subscriptions',          'select * from public.subscriptions',                                 '{super_admin,finance_manager}'),
  ('payment_events',         'select * from public.payment_events',                                '{super_admin,finance_manager}'),
  ('refund_requests',        'select * from public.refund_requests',                               '{super_admin,finance_manager}'),
  ('partnership_offers',     'select * from public.partnership_offers',                            '{super_admin,ministry_admin,finance_manager}'),
  ('inactive projects',      'select * from public.projects where not is_active',                  '{super_admin,finance_manager}'),
  ('unpublished resources',  'select * from public.member_resources where not is_published',       '{super_admin,ministry_admin}'),
  ('audit: finance',         $$select * from public.audit_log where domain = 'finance'$$,          '{super_admin,finance_manager}'),
  ('audit: prayer',          $$select * from public.audit_log where domain = 'prayer'$$,           '{super_admin,ministry_admin,prayer_team}'),
  ('audit: media',           $$select * from public.audit_log where domain = 'media'$$,            '{super_admin,ministry_admin,media_manager}'),
  ('audit: events',          $$select * from public.audit_log where domain = 'events'$$,           '{super_admin,ministry_admin,events_manager}'),
  ('audit: roles',           $$select * from public.audit_log where domain = 'roles'$$,            '{super_admin}'),
  ('audit: members',         $$select * from public.audit_log where domain = 'members'$$,          '{super_admin,ministry_admin}');

do $$
declare
  r text;
  m record;
  n bigint;
begin
  foreach r in array array['super_admin', 'ministry_admin', 'media_manager', 'events_manager', 'prayer_team', 'finance_manager'] loop
    perform tests.login(r);
    execute 'set local role authenticated';
    for m in select * from read_matrix loop
      begin
        n := tests.rows(m.query);
      exception when insufficient_privilege then
        n := 0;
      end;
      if r = any (m.roles) then
        perform tests.ok(n > 0, format('%s CAN read %s', r, m.tbl));
      else
        perform tests.eq(n, 0::bigint, format('%s can NOT read %s', r, m.tbl));
      end if;
    end loop;
    execute 'reset role';
  end loop;
end $$;

-- provider tokens / outbox: no staff role at all
do $$
declare r text;
begin
  foreach r in array array['super_admin', 'finance_manager'] loop
    perform tests.login(r);
    execute 'set local role authenticated';
    perform tests.throws('select * from public.subscription_provider_tokens', r || ' cannot read provider tokens (service_role only)', '42501');
    perform tests.throws('select * from public.email_outbox', r || ' cannot read email outbox (service_role only)', '42501');
    execute 'reset role';
  end loop;
end $$;

-- ---------------------------------------------------------------- write matrix
create temp table write_matrix (action text, stmt text, roles text[]);
grant select on write_matrix to public;
insert into write_matrix values
  ('insert video',            $$insert into public.videos (slug, title) values ('v-' || md5(random()::text), 'T')$$,                    '{super_admin,ministry_admin,media_manager}'),
  ('update video category',   $$update public.video_categories set description = 'x' where slug = 'teachings'$$,                        '{super_admin,ministry_admin,media_manager}'),
  ('insert event',            $$insert into public.events (slug, title, starts_at) values ('e-' || md5(random()::text), 'T', now())$$, '{super_admin,ministry_admin,events_manager}'),
  ('update registration',     $$update public.event_registrations set status = 'attended'$$,                                           '{super_admin,ministry_admin,events_manager}'),
  ('update site content',     $$update public.site_content set description = 'edited' where key = 'home.vision'$$,                     '{super_admin,ministry_admin}'),
  ('insert announcement',     $$insert into public.announcements (title) values ('T')$$,                                                '{super_admin,ministry_admin}'),
  ('insert member resource',  $$insert into public.member_resources (title, url) values ('T', 'https://example.com/x')$$,               '{super_admin,ministry_admin}'),
  ('update prayer status',    $$update public.prayer_requests set status = 'praying' where not is_confidential$$,                      '{super_admin,ministry_admin,prayer_team}'),
  ('add prayer note',         $$insert into public.prayer_request_notes (prayer_request_id, note) values ('e0000000-0000-4000-8000-000000000001', 'n')$$, '{super_admin,ministry_admin,prayer_team}'),
  ('approve testimony',       $$update public.testimonies set status = 'approved' where consent_to_publish$$,                          '{super_admin,ministry_admin,prayer_team}'),
  ('update newsletter',       $$update public.newsletter_subscribers set full_name = 'x'$$,                                            '{super_admin,ministry_admin}'),
  ('update contact',          $$update public.contact_submissions set status = 'in_progress'$$,                                        '{super_admin,ministry_admin}'),
  ('update member profile',   $$update public.profiles set country = 'Kenya' where id = tests.uid('member_a')$$,                      '{super_admin,ministry_admin}'),
  ('insert giving option',    $$insert into public.giving_options (amount_cents, currency) values ((random() * 1000000)::bigint + 1, 'USD')$$, '{super_admin,finance_manager}'),
  ('insert project',          $$insert into public.projects (slug, name) values ('p-' || md5(random()::text), 'P')$$,                   '{super_admin,finance_manager}'),
  ('update partnership cat.', $$update public.partnership_categories set description = 'x' where slug = 'prayer'$$,                    '{super_admin,ministry_admin,finance_manager}'),
  ('update partner',          $$update public.partners set status = 'paused'$$,                                                         '{super_admin,finance_manager}'),
  ('review refund',           $$update public.refund_requests set status = 'approved'$$,                                                '{super_admin,finance_manager}'),
  ('update offer',            $$update public.partnership_offers set status = 'contacted'$$,                                            '{super_admin,ministry_admin,finance_manager}'),
  ('grant role',              $$insert into public.user_roles (user_id, role) values (tests.uid('member_b'), 'media_manager')$$,     '{super_admin}');

do $$
declare
  r text;
  w record;
  ok boolean;
  n bigint;
begin
  foreach r in array array['super_admin', 'ministry_admin', 'media_manager', 'events_manager', 'prayer_team', 'finance_manager'] loop
    perform tests.login(r);
    execute 'set local role authenticated';
    for w in select * from write_matrix loop
      begin
        n := tests.affected(w.stmt);
        ok := n > 0;
      exception when insufficient_privilege or check_violation then
        ok := false;
      end;
      if r = any (w.roles) then
        perform tests.ok(ok, format('%s CAN %s', r, w.action));
      else
        perform tests.ok(not ok, format('%s can NOT %s', r, w.action));
      end if;
    end loop;
    execute 'reset role';
  end loop;
end $$;

-- nobody (not even super_admin) writes payment records from the client
do $$
declare r text;
begin
  foreach r in array array['super_admin', 'finance_manager'] loop
    perform tests.login(r);
    execute 'set local role authenticated';
    perform tests.throws($q$insert into public.donations (amount_cents, provider) values (100, 'manual')$q$, r || ' cannot insert donations from the client', '42501');
    perform tests.throws($q$update public.donations set status = 'refunded'$q$, r || ' cannot update donations from the client', '42501');
    perform tests.throws($q$update public.subscriptions set status = 'cancelled'$q$, r || ' cannot update subscriptions from the client', '42501');
    perform tests.throws($q$insert into public.payment_events (provider, event_id) values ('payfast', 'x')$q$, r || ' cannot insert payment events', '42501');
    perform tests.throws($q$update public.refund_requests set status = 'processed'$q$, r || ' cannot mark a refund processed (service only)', '42501');
    execute 'reset role';
  end loop;
end $$;

-- ---------------------------------------------------------------- moderation details
select tests.login('prayer_team');
set local role authenticated;
update public.prayer_requests set is_confidential = true, request = 'rewritten', status = 'followed_up'
 where id = 'e0000000-0000-4000-8000-000000000001';
reset role;
select tests.ok((select not is_confidential and request = 'Normal prayer' and status = 'followed_up'
                        and reviewed_by = tests.uid('prayer_team') and reviewed_at is not null
                 from public.prayer_requests where id = 'e0000000-0000-4000-8000-000000000001'),
                'prayer_team updates status (reviewer stamped) but cannot rewrite text or change confidentiality');

select tests.login('ministry_admin');
set local role authenticated;
select tests.throws($$update public.testimonies set status = 'approved' where id = 'f0000000-0000-4000-8000-000000000002'$$,
                    'cannot approve a testimony without consent_to_publish', '23514');
update public.testimonies set body = 'Rewritten by staff', consent_to_publish = false, review_note = 'Lovely', is_featured = true
 where id = 'f0000000-0000-4000-8000-000000000001';
reset role;
select tests.ok((select body = 'Consented testimony body text.' and consent_to_publish and review_note = 'Lovely' and is_featured
                 from public.testimonies where id = 'f0000000-0000-4000-8000-000000000001'),
                'moderator can add review note / feature, cannot rewrite author text or consent');
select tests.ok((select published_at is not null and reviewed_by is not null from public.testimonies where id = 'f0000000-0000-4000-8000-000000000001'),
                'approval stamps published_at + reviewer');

select tests.logout();
set local role anon;
select tests.ok(exists (select 1 from public.public_testimonies where id = 'f0000000-0000-4000-8000-000000000001' and display_name = 'Alice'),
                'approved + consented testimony now public with first-name display');
select tests.ok(not exists (select 1 from public.public_testimonies where id = 'f0000000-0000-4000-8000-000000000002'),
                'non-consented testimony never public');
reset role;

-- submitter cannot edit after approval
select tests.login('member_a');
set local role authenticated;
select tests.eq(tests.affected($$update public.testimonies set body = 'changed after approval!!' where id = 'f0000000-0000-4000-8000-000000000001'$$), 0::bigint,
                'submitter cannot edit an approved testimony');
select tests.eq(tests.affected($$delete from public.testimonies where id = 'f0000000-0000-4000-8000-000000000001'$$), 1::bigint,
                'submitter can withdraw (delete) own testimony even after approval');
reset role;

-- ---------------------------------------------------------------- roles management
select tests.login('ministry_admin');
set local role authenticated;
select tests.throws($$insert into public.user_roles (user_id, role) values (tests.uid('ministry_admin'), 'super_admin')$$,
                    'ministry_admin cannot grant itself super_admin', '42501');
select tests.eq(tests.affected($$delete from public.user_roles where role = 'super_admin'$$), 0::bigint, 'ministry_admin cannot remove super_admin');
select tests.eq(tests.rows('select * from public.user_roles'), 1::bigint, 'ministry_admin sees only own role row');
select tests.ok(public.get_my_roles() = array['ministry_admin']::public.app_role[], 'get_my_roles returns own roles');
reset role;

select tests.login('super_admin');
set local role authenticated;
select tests.ok((select granted_by = tests.uid('super_admin') from public.user_roles where user_id = tests.uid('member_b') and role = 'media_manager'),
                'role grant records granted_by');
select tests.eq(tests.affected($$delete from public.user_roles where user_id = tests.uid('member_b')$$), 1::bigint, 'super_admin revokes a role');
select tests.throws($$delete from public.user_roles where role = 'super_admin'$$, 'cannot remove the last super_admin', 'P0001');
select tests.lives($$insert into public.user_roles (user_id, role) values (tests.uid('member_b'), 'super_admin')$$, 'super_admin grants another super_admin');
select tests.lives($$delete from public.user_roles where user_id = tests.uid('super_admin') and role = 'super_admin'$$,
                   'a super_admin can step down when another remains');
reset role;
select tests.ok(exists (select 1 from public.audit_log where domain = 'roles' and table_name = 'user_roles' and action = 'delete'), 'role changes are audited');

-- ---------------------------------------------------------------- stats RPCs
select tests.login('media_manager');
set local role authenticated;
select tests.ok((select total_members is null and new_prayer_requests is null and upcoming_events is null and published_videos >= 4
                 from public.get_admin_overview()), 'media_manager overview: only media figures');
select tests.throws($$select * from public.get_finance_summary()$$, 'media_manager cannot call get_finance_summary', '42501');
reset role;

select tests.login('prayer_team');
set local role authenticated;
select tests.ok((select new_prayer_requests = 0 and pending_testimonies >= 0 and total_members is null
                 from public.get_admin_overview()), 'prayer_team overview: prayer figures exclude confidential, no member figures');
reset role;
select tests.login('ministry_admin');
set local role authenticated;
select tests.ok((select total_members >= 8 and new_members >= 8 and upcoming_events >= 3 and new_prayer_requests = 1
                        and newsletter_subscribers = 1 and published_videos >= 4
                 from public.get_admin_overview()), 'ministry_admin overview: all non-finance figures');
select tests.throws($$select * from public.get_partner_stats()$$, 'ministry_admin cannot call get_partner_stats', '42501');
select tests.throws($$select * from public.get_contributions_by_category()$$, 'ministry_admin cannot call get_contributions_by_category', '42501');
reset role;

select tests.login('finance_manager');
set local role authenticated;
select tests.ok((select monthly_recurring_cents = 20000 and annual_recurring_cents = 120000 and active_subscriptions = 2
                        and once_off_received_cents = 20000 and recurring_received_cents = 20000 and total_received_cents = 40000
                        and paid_donation_count = 3
                 from public.get_finance_summary(now() - interval '1 day', now() + interval '1 day') where currency = 'ZAR'),
                'finance summary figures (failed donations excluded)');
select tests.ok((select active_subscriptions = 2 and total_partners = 1 and active_partners = 0 and open_refund_requests = 1 and new_partnership_offers = 0
                 from public.get_partner_stats()), 'get_partner_stats for finance_manager (partner paused, refund approved, offer contacted by matrix writes)');
select tests.ok((select total_cents = 35000 and donation_count = 2 from public.get_contributions_by_category(now() - interval '1 day', now() + interval '1 day')
                 where category_name = 'Media & Broadcast Partner'), 'contributions by category');
select tests.ok((select total_cents = 5000 from public.get_contributions_by_category(now() - interval '1 day', now() + interval '1 day')
                 where category_name = 'Unassigned'), 'uncategorised contributions reported as Unassigned');
select tests.ok((select total_members is null and published_videos is null from public.get_admin_overview()), 'finance_manager overview has no non-finance figures');
reset role;

select tests.login('super_admin');
set local role authenticated;
select tests.throws($$select * from public.get_finance_summary()$$, 'former super_admin (stepped down above) loses access immediately', '42501');
reset role;
-- member_b was promoted to super_admin in the roles section above
select tests.login('member_b');
set local role authenticated;
select tests.lives($$select * from public.get_finance_summary()$$, 'super_admin can call get_finance_summary');
select tests.ok((select total_members is not null and new_prayer_requests = 1 from public.get_admin_overview()), 'super_admin overview counts confidential pending prayer');
reset role;

select tests.as_service();
set local role service_role;
select tests.lives($$select * from public.get_finance_summary()$$, 'service_role can call stats RPCs');
reset role;

rollback;
