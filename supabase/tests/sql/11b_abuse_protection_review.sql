-- Abuse protection, review fixes (migration 20261220130001): who counts as one sender, which
-- rows count as "guest" rows, and the newsletter exemption for members.
begin;

-- an account that signed up but never confirmed its address (holds a session only where
-- sign-up hands one out before confirmation)
insert into auth.users (id, email) values
  ('cccccccc-0000-4000-8000-000000000021', 'rv-unconfirmed@example.test');
create function pg_temp.login_unconfirmed() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', 'cccccccc-0000-4000-8000-000000000021', 'role', 'authenticated')::text, true);
end $$;

-- =============================================================== 1. a member cannot be locked out by strangers typing their address
select tests.logout();
set local role anon;
select tests.lives($$insert into public.contact_submissions (full_name, email, message)
                     select 'Stranger', 'member_a@example.test', 'Not from the member, number ' || g from generate_series(1, 5) g$$,
                   'a stranger sends five contact messages with a member''s address typed in');
select tests.throws($$insert into public.contact_submissions (full_name, email, message) values ('Stranger', 'member_a@example.test', 'A sixth')$$,
                    'the stranger is stopped at the per-address limit', 'PT429');
reset role;
select tests.login('member_a');
set local role authenticated;
select tests.lives($$insert into public.contact_submissions (full_name, email, message)
                     select 'Member A', 'member_a@example.test', 'From the member, number ' || g from generate_series(1, 5) g$$,
                   'the member can still write: only their own account is counted');
select tests.throws($$insert into public.contact_submissions (full_name, email, message) values ('Member A', 'member_a@example.test', 'A sixth')$$,
                    'the member is still limited by account', 'PT429');
select tests.throws($$insert into public.contact_submissions (full_name, email, message) values ('Member A', 'fresh-address@example.test', 'A sixth')$$,
                    'and typing a different address does not help', 'PT429');
reset role;

-- the same for prayer requests
select tests.logout();
set local role anon;
select tests.lives($$insert into public.prayer_requests (email, request, privacy_consent)
                     select 'member_b@example.test', 'Stranger request number ' || g, true from generate_series(1, 5) g$$,
                   'a stranger uses up a member''s address on the prayer form');
reset role;
select tests.login('member_b');
set local role authenticated;
select tests.lives($$insert into public.prayer_requests (email, request, privacy_consent) values ('member_b@example.test', 'Please pray for my family', true)$$,
                   'the member''s own prayer request is accepted');
reset role;

-- =============================================================== 2. an unconfirmed account is a guest, and its rows count as guest rows
-- per sender: counted by address and by account
select pg_temp.login_unconfirmed();
set local role authenticated;
select tests.lives($$insert into public.testimonies (submitter_name, email, body)
                     select 'Unconfirmed', 'rv-u' || g || '@example.test', 'A testimony that is long enough, number ' || g from generate_series(1, 3) g$$,
                   'an unconfirmed account sends three testimonies with different addresses');
select tests.throws($$insert into public.testimonies (submitter_name, email, body) values ('Unconfirmed', 'rv-u9@example.test', 'A fourth testimony that is long enough')$$,
                    'the fourth is refused by account, whatever address is typed', 'PT429');
reset role;
select tests.logout();
set local role anon;
select tests.lives($$insert into public.testimonies (submitter_name, email, body)
                     select 'Stranger', 'rv-unconfirmed@example.test', 'A testimony that is long enough, stranger ' || g from generate_series(1, 3) g$$,
                   'a stranger uses the unconfirmed account''s address three times');
reset role;
select pg_temp.login_unconfirmed();
set local role authenticated;
select tests.throws($$insert into public.partnership_offers (full_name, email, offer_type, message)
                      select 'Unconfirmed', 'rv-unconfirmed@example.test', 'volunteering', 'Offer number ' || g from generate_series(1, 4) g$$,
                    'an unconfirmed account is limited by address like any guest', 'PT429');
reset role;

-- whole-form limit: rows from unconfirmed accounts fill it like anonymous rows do
delete from public.partnership_offers where email = 'rv-unconfirmed@example.test';
update public.submission_limits
   set overall_max = 2 + (select count(*) from public.partnership_offers p
                           where p.created_at > now() - interval '1 hour'
                             and (p.user_id is null or not exists (select 1 from auth.users u where u.id = p.user_id and u.email_confirmed_at is not null)))
 where form = 'partnership_offer';
select pg_temp.login_unconfirmed();
set local role authenticated;
select tests.lives($$insert into public.partnership_offers (full_name, email, offer_type, message)
                     select 'Unconfirmed', 'rv-o' || g || '@example.test', 'volunteering', 'Offer number ' || g from generate_series(1, 2) g$$,
                   'an unconfirmed account sends offers up to the whole-form limit');
select tests.throws($$insert into public.partnership_offers (full_name, email, offer_type, message) values ('Unconfirmed', 'rv-o3@example.test', 'volunteering', 'One too many')$$,
                    'its own rows count toward that limit, so it is stopped there', 'PT429');
reset role;
select tests.logout();
set local role anon;
select tests.throws($$insert into public.partnership_offers (full_name, email, offer_type, message) values ('Anon', 'rv-o4@example.test', 'volunteering', 'One too many')$$,
                    'and so is an anonymous visitor', 'PT429');
reset role;
select tests.login('member_a');
set local role authenticated;
select tests.lives($$insert into public.partnership_offers (full_name, email, offer_type, message) values ('Member A', 'member_a@example.test', 'volunteering', 'A member offers help')$$,
                   'a member with a confirmed address still gets through');
reset role;

-- guest event places: places taken by an unconfirmed account count as guest places
insert into public.events (id, slug, title, event_type, status, starts_at, registration_enabled, capacity) values
  ('ac000000-0000-4000-8000-000000000001', 'abuse-rv-big', 'Abuse review big', 'conference', 'published', now() + interval '10 days', true, 40);
update public.submission_limits set per_sender_max = 100 where form = 'event_registration';
select pg_temp.login_unconfirmed();
set local role authenticated;
select tests.lives($$insert into public.event_registrations (event_id, full_name, email, attendees_count)
                     select 'ac000000-0000-4000-8000-000000000001', 'Unconfirmed ' || g, 'rv-e' || g || '@example.test', 5 from generate_series(1, 4) g$$,
                   'an unconfirmed account takes 20 of 40 places (the guest share for one hour)');
select tests.throws($$insert into public.event_registrations (event_id, full_name, email) values ('ac000000-0000-4000-8000-000000000001', 'Unconfirmed 5', 'rv-e5@example.test')$$,
                    'and is refused the 21st place', 'PT429');
reset role;
select tests.logout();
set local role anon;
select tests.throws($$insert into public.event_registrations (event_id, full_name, email) values ('ac000000-0000-4000-8000-000000000001', 'Anon', 'rv-e6@example.test')$$,
                    'an anonymous guest is refused too: the share is already used', 'PT429');
reset role;
select tests.login('member_a');
set local role authenticated;
select tests.lives($$insert into public.event_registrations (event_id, full_name, email) values ('ac000000-0000-4000-8000-000000000001', 'Member A', 'member_a@example.test')$$,
                   'a member with a confirmed address can still register');
reset role;

-- =============================================================== 3. newsletter: a member is exempt for their own address only
update public.submission_limits
   set overall_max = 1 + (select count(*) from public.newsletter_subscribers where status = 'pending' and created_at > now() - interval '1 hour')
 where form = 'newsletter';
select tests.login('member_a');
set local role authenticated;
select tests.lives($$select public.subscribe_newsletter('rv-nl-1@example.test')$$, 'a member can sign up someone else''s address below the limit');
select tests.throws($$select public.subscribe_newsletter('rv-nl-2@example.test')$$,
                    'above the whole-form limit a member cannot queue confirmation emails to other addresses', 'PT429');
select tests.lives($$select public.subscribe_newsletter('Member_A@example.test')$$, 'the member''s own confirmed address is still accepted');
reset role;
select tests.ok(not exists (select 1 from public.newsletter_subscribers where email = 'rv-nl-2@example.test'), 'nothing was stored for the refused address');
select tests.ok((select status = 'subscribed' from public.newsletter_subscribers where email = 'member_a@example.test'), 'and the member is subscribed at once');

-- staff stay exempt
select tests.login('ministry_admin');
set local role authenticated;
select tests.lives($$select public.subscribe_newsletter('rv-nl-3@example.test')$$, 'staff can still add an address during a flood');
reset role;

-- =============================================================== 4. the guard is still not callable by clients
select tests.logout();
set local role anon;
select tests.throws($$select public.submission_guard('contact', 'a@example.test', 'hello')$$, 'anon cannot call the replaced guard', '42501');
reset role;
select tests.login('member_a');
set local role authenticated;
select tests.throws($$select public.submission_guard('contact', 'a@example.test', 'hello')$$, 'a member cannot call the replaced guard', '42501');
reset role;

rollback;
