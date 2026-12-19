-- Abuse protection (migration 20261220130000): flood limits on the public forms, CAPTCHA passes,
-- and caps on event places held by guests whose address is not confirmed.
begin;

-- helper: n prayer requests from one address, as an anonymous visitor
create function pg_temp.anon_prayers(addr text, n integer) returns void language plpgsql as $$
begin
  for i in 1..n loop
    insert into public.prayer_requests (email, request, privacy_consent) values (addr, 'Please pray, request number ' || i, true);
  end loop;
end $$;

-- =============================================================== 1. who can touch the settings
select tests.eq((select count(*) from public.submission_limits), 6::bigint, 'six forms have limits');
select tests.ok((select bool_and(not require_captcha) from public.submission_limits), 'CAPTCHA is off by default for every form');
select tests.logout();
set local role anon;
select tests.throws('select * from public.submission_limits', 'anon cannot read the limits', '42501');
select tests.throws('select * from public.captcha_passes', 'anon cannot read CAPTCHA passes', '42501');
select tests.throws($$select public.issue_captcha_pass('contact', 'a@example.test', 'hello')$$, 'anon cannot issue a CAPTCHA pass', '42501');
select tests.throws($$select public.submission_guard('contact', 'a@example.test', 'hello')$$, 'anon cannot call the guard (no oracle)', '42501');
select tests.throws($$select public.captcha_subject('contact', 'a@example.test', 'hello', null)$$, 'anon cannot compute pass hashes', '42501');
reset role;
select tests.login('member_a');
set local role authenticated;
select tests.eq(tests.rows('select * from public.submission_limits'), 0::bigint, 'a member sees no limits');
select tests.eq(tests.affected($$update public.submission_limits set require_captcha = true$$), 0::bigint, 'a member cannot change the limits');
select tests.throws('select * from public.captcha_passes', 'a member cannot read CAPTCHA passes', '42501');
select tests.throws($$select public.issue_captcha_pass('contact', 'a@example.test', 'hello')$$, 'a member cannot issue a CAPTCHA pass', '42501');
select tests.throws($$select public.submission_guard('contact', 'a@example.test', 'hello')$$, 'a member cannot call the guard', '42501');
reset role;
select tests.login('ministry_admin');
set local role authenticated;
select tests.eq(tests.rows('select * from public.submission_limits'), 0::bigint, 'a ministry admin sees no limits');
select tests.eq(tests.affected($$update public.submission_limits set per_sender_max = 1000$$), 0::bigint, 'a ministry admin cannot change the limits');
reset role;
select tests.login('super_admin');
set local role authenticated;
select tests.eq(tests.rows('select * from public.submission_limits'), 6::bigint, 'the super admin reads the limits');
select tests.eq(tests.affected($$update public.submission_limits set per_sender_max = 5 where form = 'contact'$$), 1::bigint, 'the super admin can change a limit');
select tests.throws($$insert into public.submission_limits (form) values ('contact')$$, 'not even the super admin adds rows', '42501');
select tests.throws($$delete from public.submission_limits$$, 'not even the super admin deletes rows', '42501');
reset role;

-- =============================================================== 2. per-sender limits
-- ---- prayer requests: 5 per address per 24 hours
select tests.logout();
set local role anon;
select tests.lives($$select pg_temp.anon_prayers('flood-a@example.test', 5)$$, 'five prayer requests from one address are accepted');
select tests.throws($$select pg_temp.anon_prayers('Flood-A@Example.test ', 1)$$, 'the sixth is refused, however the address is typed', 'PT429');
select tests.lives($$select pg_temp.anon_prayers('flood-b@example.test', 1)$$, 'another address is not affected');
select tests.lives($$insert into public.prayer_requests (request, privacy_consent) values ('No address given, please pray', true)$$,
                   'a request with no address is accepted');
reset role;
select tests.eq((select count(*) from public.prayer_requests where email = 'flood-a@example.test'), 5::bigint, 'only five were stored');
-- the window moves on
update public.prayer_requests set created_at = now() - interval '25 hours'
 where id = (select id from public.prayer_requests where email = 'flood-a@example.test' limit 1);
select tests.logout();
set local role anon;
select tests.lives($$select pg_temp.anon_prayers('flood-a@example.test', 1)$$, 'after 24 hours the address can write again');
reset role;

-- ---- the error says what happened, in words a visitor can read
do $$
declare _msg text; _detail text;
begin
  perform tests.logout();
  set local role anon;
  begin
    insert into public.prayer_requests (email, request, privacy_consent) values ('flood-a@example.test', 'One more request', true);
  exception when sqlstate 'PT429' then
    get stacked diagnostics _msg = message_text, _detail = pg_exception_detail;
  end;
  reset role;
  perform tests.eq(_detail, 'rate_limited:sender', 'the detail names the limit that was reached');
  perform tests.ok(_msg ~ '^You have sent this form several times recently', 'the message is a plain sentence');
end $$;

-- ---- a signed-in member is limited by account as well as by address
select tests.login('member_a');
set local role authenticated;
select tests.lives($$insert into public.prayer_requests (email, request, privacy_consent)
                     select 'member-a-alt' || g || '@example.test', 'Member request number ' || g, true from generate_series(1, 5) g$$,
                   'a member sends five requests');
select tests.throws($$insert into public.prayer_requests (email, request, privacy_consent) values ('yet-another@example.test', 'Sixth request', true)$$,
                    'changing the address does not get a member past the limit', 'PT429');
reset role;

-- ---- staff and the service role are exempt
select tests.login('prayer_team');
set local role authenticated;
select tests.lives($$insert into public.prayer_requests (email, request, privacy_consent)
                     select 'staff-entered@example.test', 'Phoned-in request number ' || g, true from generate_series(1, 8) g$$,
                   'staff can record more than the limit for one address');
reset role;
select tests.as_service();
set local role service_role;
select tests.lives($$insert into public.prayer_requests (email, request, privacy_consent)
                     select 'service-entered@example.test', 'Imported request number ' || g, true from generate_series(1, 8) g$$,
                   'the service role is exempt');
reset role;

-- ---- contact (5), testimonies (3), partnership offers (3)
select tests.logout();
set local role anon;
select tests.lives($$insert into public.contact_submissions (full_name, email, message)
                     select 'Flood Contact', 'flood-c@example.test', 'Contact message number ' || g from generate_series(1, 5) g$$,
                   'five contact messages from one address are accepted');
select tests.throws($$insert into public.contact_submissions (full_name, email, message) values ('Flood Contact', 'flood-c@example.test', 'A sixth message')$$,
                    'the sixth contact message is refused', 'PT429');
select tests.lives($$insert into public.testimonies (submitter_name, email, body)
                     select 'Flood Testimony', 'flood-t@example.test', 'A testimony that is long enough, number ' || g from generate_series(1, 3) g$$,
                   'three testimonies from one address are accepted');
select tests.throws($$insert into public.testimonies (submitter_name, email, body) values ('Flood Testimony', 'flood-t@example.test', 'A fourth testimony that is long enough')$$,
                    'the fourth testimony is refused', 'PT429');
select tests.lives($$insert into public.partnership_offers (full_name, email, offer_type, message)
                     select 'Flood Offer', 'flood-o@example.test', 'volunteering', 'Offer message number ' || g from generate_series(1, 3) g$$,
                   'three partnership offers from one address are accepted');
select tests.throws($$insert into public.partnership_offers (full_name, email, offer_type, message) values ('Flood Offer', 'flood-o@example.test', 'volunteering', 'A fourth offer')$$,
                    'the fourth partnership offer is refused', 'PT429');
reset role;

-- =============================================================== 3. whole-form limits (people without a confirmed account)
update public.submission_limits set overall_max = (select count(*) + 2 from public.contact_submissions where user_id is null and created_at > now() - interval '1 hour')
 where form = 'contact';
select tests.logout();
set local role anon;
select tests.lives($$insert into public.contact_submissions (full_name, email, message)
                     select 'Crowd ' || g, 'crowd-' || g || '@example.test', 'A message from the crowd' from generate_series(1, 2) g$$,
                   'different addresses are accepted up to the whole-form limit');
select tests.throws($$insert into public.contact_submissions (full_name, email, message) values ('Crowd 3', 'crowd-3@example.test', 'One message too many')$$,
                    'above it, an anonymous visitor is asked to try later', 'PT429');
reset role;
select tests.login('member_b');
set local role authenticated;
select tests.lives($$insert into public.contact_submissions (full_name, email, message) values ('Member B', 'member_b@example.test', 'A member writes during a flood')$$,
                   'a signed-in member with a confirmed address still gets through');
reset role;
update public.submission_limits set overall_max = 60 where form = 'contact';

-- ---- newsletter: the whole-form limit counts unconfirmed sign-ups
update public.submission_limits set overall_max = (select count(*) + 1 from public.newsletter_subscribers where status = 'pending' and created_at > now() - interval '1 hour')
 where form = 'newsletter';
select tests.logout();
set local role anon;
select tests.lives($$select public.subscribe_newsletter('nl-flood-1@example.test')$$, 'a newsletter sign-up below the limit is accepted');
select tests.throws($$select public.subscribe_newsletter('nl-flood-2@example.test')$$, 'above the limit a sign-up is refused', 'PT429');
reset role;
select tests.ok(not exists (select 1 from public.newsletter_subscribers where email = 'nl-flood-2@example.test'), 'and nothing was stored for it');
select tests.login('member_b');
set local role authenticated;
select tests.lives($$select public.subscribe_newsletter('member_b@example.test')$$, 'a member subscribing their own confirmed address is not limited');
reset role;
select tests.ok((select status = 'subscribed' from public.newsletter_subscribers where email = 'member_b@example.test'), 'and is subscribed at once, as before');
update public.submission_limits set overall_max = 200 where form = 'newsletter';

-- =============================================================== 4. CAPTCHA passes
update public.submission_limits set require_captcha = true where form in ('contact', 'newsletter', 'event_registration', 'prayer_request');

select tests.logout();
set local role anon;
select tests.throws($$insert into public.contact_submissions (full_name, email, message) values ('No Pass', 'captcha-1@example.test', 'A message without a pass')$$,
                    'with CAPTCHA required, an anonymous message without a pass is refused', 'PT403');
select tests.throws($$select public.subscribe_newsletter('captcha-nl@example.test')$$, 'and so is a newsletter sign-up', 'PT403');
select tests.lives($$insert into public.testimonies (submitter_name, body) values ('Not Required', 'This form does not require the check yet')$$,
                   'a form whose switch is off is not affected');
reset role;

-- the edge function (service role) issues a pass for one exact submission
select tests.as_service();
set local role service_role;
select tests.lives($$select public.issue_captcha_pass('contact', ' Captcha-1@Example.test', E'  The message I checked\n')$$, 'the service role issues a pass');
select tests.throws($$select public.issue_captcha_pass('nonsense', 'a@example.test', 'x')$$, 'a pass for an unknown form is refused', '22023');
reset role;
select tests.ok((select expires_at between now() + interval '9 minutes' and now() + interval '11 minutes' and used_at is null
                 from public.captcha_passes where form = 'contact'), 'the pass lasts 10 minutes');

select tests.logout();
set local role anon;
select tests.throws($$insert into public.contact_submissions (full_name, email, message) values ('Other Text', 'captcha-1@example.test', 'A different message')$$,
                    'the pass does not cover a different message', 'PT403');
select tests.throws($$insert into public.contact_submissions (full_name, email, message) values ('Other Sender', 'captcha-2@example.test', 'The message I checked')$$,
                    'nor a different address', 'PT403');
select tests.throws($$insert into public.prayer_requests (email, request, privacy_consent) values ('captcha-1@example.test', 'The message I checked', true)$$,
                    'nor a different form', 'PT403');
select tests.lives($$insert into public.contact_submissions (full_name, email, message) values ('With Pass', 'captcha-1@example.test', 'The message I checked')$$,
                   'the submission it was issued for is accepted');
select tests.throws($$insert into public.contact_submissions (full_name, email, message) values ('With Pass', 'captcha-1@example.test', 'The message I checked')$$,
                    'a pass works once', 'PT403');
reset role;
select tests.ok((select used_at is not null from public.captcha_passes where form = 'contact'), 'the pass is marked used');

-- an expired pass is worthless
select tests.as_service();
set local role service_role;
select public.issue_captcha_pass('contact', 'captcha-3@example.test', 'A slow writer');
select public.issue_captcha_pass('newsletter', 'captcha-nl@example.test', '');
select public.issue_captcha_pass('prayer_request', null, 'Please pray for my family');
reset role;
update public.captcha_passes set expires_at = now() - interval '1 second' where subject_hash = public.captcha_subject('contact', 'captcha-3@example.test', 'A slow writer', null);
select tests.logout();
set local role anon;
select tests.throws($$insert into public.contact_submissions (full_name, email, message) values ('Slow', 'captcha-3@example.test', 'A slow writer')$$,
                    'an expired pass is refused', 'PT403');
select tests.lives($$select public.subscribe_newsletter('captcha-nl@example.test')$$, 'a newsletter sign-up with a pass is accepted');
select tests.lives($$insert into public.prayer_requests (request, privacy_consent) values ('Please pray for my family', true)$$,
                   'a prayer request with no address is covered by a pass for its text');
reset role;

-- members with a confirmed address and staff are not asked
select tests.login('member_b');
set local role authenticated;
select tests.lives($$insert into public.contact_submissions (full_name, email, message) values ('Member B', 'member_b@example.test', 'No pass needed for a member')$$,
                   'a signed-in member with a confirmed address needs no pass');
reset role;
update auth.users set email_confirmed_at = null where id = tests.uid('member_a');
select tests.login('member_a');
set local role authenticated;
select tests.throws($$insert into public.contact_submissions (full_name, email, message) values ('Member A', 'member_a@example.test', 'My address is not confirmed')$$,
                    'an account whose address is not confirmed is treated as a guest', 'PT403');
reset role;
update auth.users set email_confirmed_at = now() where id = tests.uid('member_a');
select tests.login('ministry_admin');
set local role authenticated;
select tests.lives($$insert into public.contact_submissions (full_name, email, message) values ('Entered By Staff', 'walk-in@example.test', 'Recorded at the office')$$,
                   'staff need no pass');
reset role;

-- old passes are cleared when a new one is issued
update public.captcha_passes set expires_at = now() - interval '2 hours';
select tests.as_service();
set local role service_role;
select public.issue_captcha_pass('contact', 'captcha-9@example.test', 'Housekeeping');
reset role;
select tests.eq((select count(*) from public.captcha_passes), 1::bigint, 'passes that expired over an hour ago are deleted');

-- =============================================================== 5. guest event places
insert into public.events (id, slug, title, event_type, status, starts_at, registration_enabled, capacity) values
  ('ab000000-0000-4000-8000-000000000001', 'abuse-big',   'Abuse big',   'conference', 'published', now() + interval '10 days', true, 40),
  ('ab000000-0000-4000-8000-000000000002', 'abuse-small', 'Abuse small', 'conference', 'published', now() + interval '11 days', true, 8),
  ('ab000000-0000-4000-8000-000000000003', 'abuse-open',  'Abuse open',  'conference', 'published', now() + interval '12 days', true, null),
  ('ab000000-0000-4000-8000-000000000004', 'abuse-four',  'Abuse four',  'conference', 'published', now() + interval '13 days', true, null);

-- ---- the CAPTCHA pass for a registration is tied to the event and the address
select tests.logout();
set local role anon;
select tests.throws($$insert into public.event_registrations (event_id, full_name, email) values ('ab000000-0000-4000-8000-000000000001', 'Guest One', 'guest-1@example.test')$$,
                    'with CAPTCHA required a guest registration needs a pass', 'PT403');
reset role;
select tests.as_service();
set local role service_role;
select public.issue_captcha_pass('event_registration', 'guest-1@example.test', '', 'ab000000-0000-4000-8000-000000000001');
reset role;
select tests.logout();
set local role anon;
select tests.throws($$insert into public.event_registrations (event_id, full_name, email) values ('ab000000-0000-4000-8000-000000000002', 'Guest One', 'guest-1@example.test')$$,
                    'a pass for one event does not register for another', 'PT403');
select tests.lives($$insert into public.event_registrations (event_id, full_name, email) values ('ab000000-0000-4000-8000-000000000001', 'Guest One', 'guest-1@example.test')$$,
                   'the registration the pass was issued for is accepted');
reset role;
update public.submission_limits set require_captcha = false;

-- ---- guests may newly hold greatest(10, 50% of capacity) places per event per hour: 20 of 40 here
select tests.logout();
set local role anon;
select tests.lives($$insert into public.event_registrations (event_id, full_name, email, attendees_count)
                     select 'ab000000-0000-4000-8000-000000000001', 'Guest Hold ' || g, 'hold-' || g || '@example.test', 5 from generate_series(1, 3) g$$,
                   'guests book 16 of 40 places');
select tests.throws($$insert into public.event_registrations (event_id, full_name, email, attendees_count)
                      values ('ab000000-0000-4000-8000-000000000001', 'Guest Hold 4', 'hold-4@example.test', 5)$$,
                    'a booking that would take guests past 20 places in the hour is refused', 'PT429');
select tests.lives($$insert into public.event_registrations (event_id, full_name, email, attendees_count)
                     values ('ab000000-0000-4000-8000-000000000001', 'Guest Hold 5', 'hold-5@example.test', 4)$$,
                   'a smaller booking that still fits is accepted');
reset role;
select tests.eq((select sum(attendees_count) from public.event_registrations
                  where event_id = 'ab000000-0000-4000-8000-000000000001' and user_id is null and status = 'registered'),
                20::bigint, 'guests hold exactly 20 places');
-- members with a confirmed address are not held back, and can use the remaining capacity
select tests.login('member_a');
set local role authenticated;
select tests.lives($$insert into public.event_registrations (event_id, full_name, email, attendees_count)
                     values ('ab000000-0000-4000-8000-000000000001', 'Member A', 'member_a@example.test', 12)$$,
                   'a member registers a group while guests are capped');
reset role;
select tests.ok((select status = 'registered' from public.event_registrations
                  where event_id = 'ab000000-0000-4000-8000-000000000001' and user_id = tests.uid('member_a')), 'and gets real places');
-- staff are exempt
select tests.login('events_manager');
set local role authenticated;
select tests.lives($$insert into public.event_registrations (event_id, full_name, email, attendees_count, user_id)
                     values ('ab000000-0000-4000-8000-000000000001', 'Phoned In', 'phoned-in@example.test', 5, null)$$,
                   'event staff can add a guest booking past the cap');
reset role;
-- an hour later guests can book again
update public.event_registrations set created_at = now() - interval '61 minutes'
 where event_id = 'ab000000-0000-4000-8000-000000000001' and email like 'hold-%';
select tests.logout();
set local role anon;
select tests.lives($$insert into public.event_registrations (event_id, full_name, email, attendees_count)
                     values ('ab000000-0000-4000-8000-000000000001', 'Guest Later', 'hold-later@example.test', 3)$$,
                   'after the window guests can book again');
reset role;

-- ---- the floor of 10 places: a small event is not throttled below its own capacity
select tests.logout();
set local role anon;
select tests.lives($$insert into public.event_registrations (event_id, full_name, email, attendees_count)
                     select 'ab000000-0000-4000-8000-000000000002', 'Small Guest ' || g, 'small-' || g || '@example.test', 4 from generate_series(1, 2) g$$,
                   'guests can fill a small event (8 places, below the floor of 10)');
select tests.lives($$insert into public.event_registrations (event_id, full_name, email, attendees_count)
                     values ('ab000000-0000-4000-8000-000000000002', 'Small Guest 3', 'small-3@example.test', 2)$$,
                   'the next guest is put on the waiting list, not refused');
reset role;
select tests.ok((select status = 'waitlisted' from public.event_registrations where email = 'small-3@example.test'), 'waiting-list places are not counted as held');

-- ---- an event without a capacity has no places cap, only the registrations-per-hour cap
update public.submission_limits set per_event_max = 3 where form = 'event_registration';
select tests.logout();
set local role anon;
select tests.lives($$insert into public.event_registrations (event_id, full_name, email, attendees_count)
                     select 'ab000000-0000-4000-8000-000000000003', 'Open Guest ' || g, 'open-' || g || '@example.test', 5 from generate_series(1, 3) g$$,
                   'three guest registrations for an open event are accepted');
select tests.throws($$insert into public.event_registrations (event_id, full_name, email) values ('ab000000-0000-4000-8000-000000000003', 'Open Guest 4', 'open-4@example.test')$$,
                    'above the per-event limit a guest is asked to try later', 'PT429');
reset role;
select tests.login('member_b');
set local role authenticated;
select tests.lives($$insert into public.event_registrations (event_id, full_name, email) values ('ab000000-0000-4000-8000-000000000003', 'Member B', 'member_b@example.test')$$,
                   'a member still registers');
reset role;
update public.submission_limits set per_event_max = 60 where form = 'event_registration';

-- ---- one guest address: at most 3 upcoming events at a time
select tests.logout();
set local role anon;
select tests.lives($$insert into public.event_registrations (event_id, full_name, email)
                     select e, 'Busy Guest', 'busy-guest@example.test'
                     from unnest(array['ab000000-0000-4000-8000-000000000001', 'ab000000-0000-4000-8000-000000000002', 'ab000000-0000-4000-8000-000000000003']::uuid[]) e$$,
                   'a guest address registers for three upcoming events');
select tests.throws($$insert into public.event_registrations (event_id, full_name, email) values ('ab000000-0000-4000-8000-000000000004', 'Busy Guest', 'busy-guest@example.test')$$,
                    'a fourth upcoming event is refused for the same guest address', 'PT429');
reset role;
-- once one of them is over (or cancelled by staff) there is room again
update public.event_registrations set status = 'cancelled' where email = 'busy-guest@example.test' and event_id = 'ab000000-0000-4000-8000-000000000003';
select tests.logout();
set local role anon;
select tests.lives($$insert into public.event_registrations (event_id, full_name, email) values ('ab000000-0000-4000-8000-000000000004', 'Busy Guest', 'busy-guest@example.test')$$,
                   'after a cancellation the address can register for another event');
reset role;

-- ---- a duplicate that is silently ignored is not turned into an error by the guard
select tests.logout();
set local role anon;
select tests.eq(tests.affected($$insert into public.event_registrations (event_id, full_name, email) values ('ab000000-0000-4000-8000-000000000004', 'Busy Guest', 'busy-guest@example.test')$$),
                0::bigint, 'a duplicate guest registration is still accepted silently and stores nothing');
reset role;

-- ---- per address: 10 registrations in 24 hours across all events
update public.submission_limits set per_sender_max = 2, guest_open_events_max = null where form = 'event_registration';
select tests.logout();
set local role anon;
select tests.lives($$insert into public.event_registrations (event_id, full_name, email)
                     select e, 'Serial Guest', 'serial-guest@example.test'
                     from unnest(array['ab000000-0000-4000-8000-000000000003', 'ab000000-0000-4000-8000-000000000004']::uuid[]) e$$,
                   'registrations up to the per-address limit are accepted');
select tests.throws($$insert into public.event_registrations (event_id, full_name, email) values ('ab000000-0000-4000-8000-000000000001', 'Serial Guest', 'serial-guest@example.test')$$,
                    'above it the address is asked to wait', 'PT429');
reset role;

rollback;
