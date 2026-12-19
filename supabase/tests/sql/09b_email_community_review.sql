-- Email and community, review fixes (migration 20261220110005): confirmation links from before an
-- unsubscribe are dead, and an unsubscribe covers the address (duplicate partner records, and the
-- newsletter / "ministry updates" pair).
begin;

-- =============================================================== 1. internal helpers are not on the API
select tests.logout();
set local role anon;
select tests.throws($$select public.newsletter_token_hash('x')$$, 'anon cannot call the token hash helper', '42501');
select tests.throws($$select public.ministry_update_check_audiences(array['newsletter'])$$, 'anon cannot call the audience check helper', '42501');
reset role;
select tests.login('member_a');
set local role authenticated;
select tests.throws($$select public.newsletter_token_hash('x')$$, 'a member cannot call the token hash helper', '42501');
select tests.throws($$select public.ministry_update_check_audiences(array['newsletter'])$$, 'a member cannot call the audience check helper', '42501');
reset role;

-- =============================================================== 2. a link from before an unsubscribe is dead
select tests.logout();
set local role anon;
select tests.lives($$select public.subscribe_newsletter('rv-link@example.test', 'Rv Link')$$, 'a visitor signs up');
reset role;
select set_config('tests.l1', (select payload ->> 'confirm_token' from public.email_outbox
                                where template_key = 'newsletter_confirm' and recipient_email = 'rv-link@example.test'), true);
-- the address is confirmed another way (its owner, signed in), so the emailed link is never used ...
update public.newsletter_subscribers set status = 'subscribed' where email = 'rv-link@example.test';
-- ... the link was sent an hour ago, and the person has now unsubscribed
update public.newsletter_confirmations set created_at = now() - interval '1 hour'
 where subscriber_id = (select id from public.newsletter_subscribers where email = 'rv-link@example.test');
select tests.logout();
set local role anon;
select tests.ok(public.unsubscribe_email_list((select '00000000-0000-4000-8000-000000000000'::uuid)) is false, 'an unknown newsletter token unsubscribes nobody');
reset role;
select tests.ok(public.unsubscribe_newsletter((select unsubscribe_token from public.newsletter_subscribers where email = 'rv-link@example.test')), 'the person unsubscribes');
select tests.logout();
set local role anon;
select tests.eq(public.confirm_newsletter(current_setting('tests.l1')), 'expired', 'a link sent before the unsubscribe no longer confirms');
reset role;
select tests.ok((select status = 'unsubscribed' from public.newsletter_subscribers where email = 'rv-link@example.test'), 'the address stays unsubscribed');
-- asking again straight away sends a fresh link: the dead one does not count for the 10 minute throttle
update public.newsletter_confirmations set created_at = now() - interval '1 minute'
 where subscriber_id = (select id from public.newsletter_subscribers where email = 'rv-link@example.test');
update public.newsletter_subscribers set unsubscribed_at = now() - interval '30 seconds' where email = 'rv-link@example.test';
select tests.logout();
set local role anon;
select tests.lives($$select public.subscribe_newsletter('rv-link@example.test')$$, 'the person asks to come back');
reset role;
select set_config('tests.l2', (select payload ->> 'confirm_token' from public.email_outbox
                                where template_key = 'newsletter_confirm' and recipient_email = 'rv-link@example.test'
                                  and payload ->> 'confirm_token' <> current_setting('tests.l1')), true);
select tests.ok(current_setting('tests.l2') ~ '^[0-9a-f]{64}$', 'a new link is sent even though the dead one was under 10 minutes old');
select tests.logout();
set local role anon;
select tests.eq(public.confirm_newsletter(current_setting('tests.l1')), 'invalid', 'the old link is replaced');
select tests.eq(public.confirm_newsletter(current_setting('tests.l2')), 'confirmed', 'the link asked for after unsubscribing confirms');
reset role;
select tests.ok((select status = 'subscribed' from public.newsletter_subscribers where email = 'rv-link@example.test'), 'the address is subscribed again');
-- the throttle still holds for a live link
update public.newsletter_subscribers set status = 'unsubscribed' where email = 'rv-link@example.test';
update public.newsletter_subscribers set unsubscribed_at = now() - interval '1 hour' where email = 'rv-link@example.test';
select tests.logout();
set local role anon;
select public.subscribe_newsletter('rv-link@example.test');
select public.subscribe_newsletter('rv-link@example.test');
reset role;
select tests.eq((select count(*) from public.email_outbox where template_key = 'newsletter_confirm' and recipient_email = 'rv-link@example.test'),
                3::bigint, 'a second request within 10 minutes of a live link queues nothing more');

-- =============================================================== 3. an unsubscribe covers the address
-- ---- a giver with two partner records at one address
insert into public.partners (id, full_name, email, receive_updates) values
  ('bb000000-0000-4000-8000-000000000001', 'Rv Giver', 'rv-giver@example.test', true),
  ('bb000000-0000-4000-8000-000000000002', 'Rv Giver', 'RV-Giver@example.test', true),
  ('bb000000-0000-4000-8000-000000000003', 'Rv Other', 'rv-other@example.test', true);
-- ---- member_b: on the newsletter and opted in to ministry and partner updates, with a guest partner record too
update public.profiles set pref_ministry_updates = true, pref_partner_updates = true, pref_event_updates = true where id = tests.uid('member_b');
insert into public.newsletter_subscribers (email, status) values ('member_b@example.test', 'subscribed')
on conflict (email) do update set status = 'subscribed';
insert into public.partners (id, full_name, email, receive_updates) values
  ('bb000000-0000-4000-8000-000000000004', 'Member B', 'member_b@example.test', true);
-- ---- member_a: on the newsletter and opted in to ministry updates
update public.profiles set pref_ministry_updates = true where id = tests.uid('member_a');
insert into public.newsletter_subscribers (email, status) values ('member_a@example.test', 'subscribed')
on conflict (email) do update set status = 'subscribed';

select tests.login('super_admin');
set local role authenticated;
select tests.lives(format($$select public.send_ministry_update('bb000000-0000-4000-8000-0000000000aa', 'Review update', 'A body long enough to send', array['ministry', 'partners'], %s)$$,
                          public.count_ministry_update_recipients(array['ministry', 'partners'])), 'an update goes to members and partners');
reset role;
select set_config('tests.rg', (select payload ->> 'unsubscribe_token' from public.email_outbox
                                where template_key = 'ministry_update' and recipient_email = 'rv-giver@example.test'), true);
select set_config('tests.rb', (select token::text from public.email_list_tokens where user_id = tests.uid('member_b')), true);
select set_config('tests.ra', (select unsubscribe_token::text from public.newsletter_subscribers where email = 'member_a@example.test'), true);
select tests.eq((select count(*) from public.email_outbox where template_key = 'ministry_update' and recipient_email = 'rv-giver@example.test'
                    and related_id = 'bb000000-0000-4000-8000-0000000000aa'), 1::bigint, 'two partner records at one address still mean one email');

select tests.logout();
set local role anon;
select tests.ok(public.unsubscribe_email_list(current_setting('tests.rg')::uuid, 'partners'), 'the giver opts out with the emailed link');
reset role;
select tests.eq((select count(*) from public.partners where lower(email) = 'rv-giver@example.test' and receive_updates), 0::bigint,
                'every partner record at that address is switched off');
select tests.ok((select receive_updates from public.partners where id = 'bb000000-0000-4000-8000-000000000003'), 'another giver is not touched');
select tests.ok(not exists (select 1 from public.ministry_update_recipients(array['newsletter', 'ministry', 'events', 'partners']) r where r.email = 'rv-giver@example.test'),
                'the address is in no audience any more');

-- ---- a member's partner-updates link also covers a guest partner record at their address
select tests.logout();
set local role anon;
select tests.ok(public.unsubscribe_email_list(current_setting('tests.rb')::uuid, 'partners'), 'member_b opts out of partner updates');
reset role;
select tests.ok((select not pref_partner_updates and pref_ministry_updates and pref_event_updates from public.profiles where id = tests.uid('member_b')),
                'only the partner-updates preference is switched off');
select tests.ok((select not receive_updates from public.partners where id = 'bb000000-0000-4000-8000-000000000004'), 'the guest partner record at the member''s address is switched off');
select tests.ok(not exists (select 1 from public.ministry_update_recipients(array['partners']) r where r.email = 'member_b@example.test'),
                'member_b is no longer in the partners audience');
select tests.ok((select status = 'subscribed' from public.newsletter_subscribers where email = 'member_b@example.test'), 'the newsletter subscription is not affected by a partner-updates opt-out');

-- ---- ministry updates and the newsletter are the same emails: opting out of one covers the other
select tests.logout();
set local role anon;
select tests.ok(public.unsubscribe_email_list(current_setting('tests.rb')::uuid, 'ministry'), 'member_b opts out of ministry updates');
reset role;
select tests.ok((select not pref_ministry_updates and pref_event_updates from public.profiles where id = tests.uid('member_b')), 'the ministry preference is off, event updates stay on');
select tests.ok((select status = 'unsubscribed' and unsubscribed_at is not null from public.newsletter_subscribers where email = 'member_b@example.test'),
                'the newsletter subscription at the same address is ended too');
select tests.ok(not exists (select 1 from public.ministry_update_recipients(array['newsletter', 'ministry']) r where r.email = 'member_b@example.test'),
                'member_b receives no more ministry updates through either list');
select tests.ok(exists (select 1 from public.ministry_update_recipients(array['events']) r where r.email = 'member_b@example.test'), 'member_b still receives event updates');

select tests.logout();
set local role anon;
select tests.ok(public.unsubscribe_email_list(current_setting('tests.ra')::uuid), 'member_a unsubscribes with the newsletter link');
select tests.ok(not public.unsubscribe_email_list(current_setting('tests.ra')::uuid, 'newsletter'), 'doing it again reports nothing to change');
reset role;
select tests.ok((select status = 'unsubscribed' from public.newsletter_subscribers where email = 'member_a@example.test'), 'the newsletter subscription is ended');
select tests.ok((select not pref_ministry_updates from public.profiles where id = tests.uid('member_a')), 'the member''s ministry-updates preference is switched off too');
select tests.ok(not exists (select 1 from public.ministry_update_recipients(array['newsletter', 'ministry']) r where r.email = 'member_a@example.test'),
                'member_a receives no more ministry updates through either list');
select tests.as_service();
set local role service_role;
select tests.ok(not public.email_list_still_wanted(current_setting('tests.rb')::uuid, 'ministry')
                and not public.email_list_still_wanted(current_setting('tests.rg')::uuid, 'partners')
                and not public.email_list_still_wanted(current_setting('tests.ra')::uuid, 'newsletter'),
                'emails already queued for these opt-outs are no longer wanted (the worker cancels them)');
reset role;

-- =============================================================== 4. event details that only look different
-- (migration 20261220110006) An event stored with seconds and blank venue text, as SQL or an import leaves it.
insert into public.events (id, slug, title, event_type, status, starts_at, ends_at, venue_name, address, city, country)
values ('e9b00000-0000-4000-8000-000000000001', 'rv-same-details', 'Rv same details', 'conference', 'published',
        date_trunc('minute', now()) + interval '20 days 17 seconds', date_trunc('minute', now()) + interval '20 days 2 hours 5 seconds',
        'Rv Hall ', '', 'Rv City', null);
insert into public.event_registrations (event_id, full_name, email, user_id)
values ('e9b00000-0000-4000-8000-000000000001', 'Rv Guest', 'rv-guest@example.test', null);
select tests.login('events_manager');
set local role authenticated;
-- what the admin form sends when it is saved untouched: whole minutes, trimmed text, null for empty
select tests.eq(tests.affected($$update public.events
                                    set starts_at = date_trunc('minute', starts_at), ends_at = date_trunc('minute', ends_at),
                                        venue_name = 'Rv Hall', address = null, city = 'Rv City', country = null
                                  where id = 'e9b00000-0000-4000-8000-000000000001'$$), 1::bigint, 'staff save the event form without changing anything');
reset role;
select tests.eq((select count(*) from public.email_outbox where template_key = 'event_update' and recipient_email = 'rv-guest@example.test'),
                0::bigint, 'seconds and blank-only differences are not a change: nobody is emailed');
select tests.eq((select count(*) from public.event_change_notices where event_id = 'e9b00000-0000-4000-8000-000000000001'), 0::bigint, 'and no notice is recorded');
select tests.login('events_manager');
set local role authenticated;
select tests.eq(tests.affected($$update public.events set starts_at = starts_at + interval '1 hour', ends_at = ends_at + interval '1 hour'
                                  where id = 'e9b00000-0000-4000-8000-000000000001'$$), 1::bigint, 'staff move the event by an hour');
select tests.eq(tests.affected($$update public.events set address = '1 Rv Street' where id = 'e9b00000-0000-4000-8000-000000000001'$$), 1::bigint, 'staff add an address');
reset role;
select tests.eq((select array_agg((payload ->> 'date_changed') || '/' || (payload ->> 'venue_changed') order by payload ->> 'date_changed' desc)
                   from public.email_outbox where template_key = 'event_update' and recipient_email = 'rv-guest@example.test'),
                array['true/false', 'false/true'], 'real changes to the time and to the venue are each emailed once');

rollback;
