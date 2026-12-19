-- Email and community (migrations 2026122011000x): newsletter double opt-in, emails to registrants when
-- an event changes, outbox retention, and ministry updates (bulk sending).
begin;

-- =============================================================== 1. newsletter double opt-in
-- ---- nobody but the database may touch tokens or the internal functions
select tests.logout();
set local role anon;
select tests.throws('select * from public.newsletter_confirmations', 'anon cannot read confirmation tokens', '42501');
select tests.throws($$select public.newsletter_issue_confirmation(gen_random_uuid())$$, 'anon cannot issue confirmations directly', '42501');
select tests.throws($$select public.purge_unconfirmed_newsletter(30)$$, 'anon cannot purge unconfirmed sign-ups', '42501');
reset role;
select tests.login('ministry_admin');
set local role authenticated;
select tests.throws('select * from public.newsletter_confirmations', 'staff cannot read confirmation tokens', '42501');
select tests.throws($$select public.newsletter_issue_confirmation(gen_random_uuid())$$, 'staff cannot issue confirmations directly', '42501');
reset role;

-- ---- a new address is pending and gets a confirmation link, nothing else
select tests.logout();
set local role anon;
select tests.lives($$select public.subscribe_newsletter('DOI-New@Example.test', 'Doi New', 'website-home')$$, 'anon signs up');
reset role;
select tests.ok((select status = 'pending' and confirmed_at is null and unsubscribed_at is null and source = 'website-home'
                 from public.newsletter_subscribers where email = 'doi-new@example.test'), 'a new sign-up is stored as pending');
select tests.eq((select array_agg(template_key order by template_key) from public.email_outbox where recipient_email = 'doi-new@example.test'),
                array['newsletter_confirm'], 'the only email queued for an unconfirmed address is the confirmation');
select set_config('tests.t1', (select payload ->> 'confirm_token' from public.email_outbox
                                where template_key = 'newsletter_confirm' and recipient_email = 'doi-new@example.test'), true);
select tests.ok(current_setting('tests.t1') ~ '^[0-9a-f]{64}$', 'the emailed token is 64 hex characters');
select tests.ok((select c.token_hash = encode(sha256(convert_to(current_setting('tests.t1'), 'UTF8')), 'hex')
                        and c.token_hash <> current_setting('tests.t1')
                        and c.expires_at between now() + interval '47 hours' and now() + interval '49 hours' and c.used_at is null
                 from public.newsletter_confirmations c join public.newsletter_subscribers s on s.id = c.subscriber_id
                 where s.email = 'doi-new@example.test'), 'only the SHA-256 hash of the token is stored, with a 48 hour expiry');
select tests.ok(not exists (select 1 from public.newsletter_subscribers s where to_jsonb(s)::text like '%' || current_setting('tests.t1') || '%'),
                'the token is not on the subscriber row staff can read');

-- ---- pending addresses are not in any audience and are not counted as subscribers
select tests.ok(not exists (select 1 from public.ministry_update_recipients(array['newsletter', 'ministry', 'events', 'partners']) r where r.email = 'doi-new@example.test'),
                'a pending address is in no ministry-update audience');

-- ---- asking again straight away sends nothing new (throttle), and changes nothing
select tests.logout();
set local role anon;
select public.subscribe_newsletter('doi-new@example.test', 'Someone Else');
reset role;
select tests.eq((select count(*) from public.email_outbox where recipient_email = 'doi-new@example.test'), 1::bigint, 'a repeat within 10 minutes queues no second email');
select tests.ok((select full_name = 'Doi New' and status = 'pending' from public.newsletter_subscribers where email = 'doi-new@example.test'), 'a repeat sign-up does not change the row');
-- after the throttle window a fresh link replaces the old one
update public.newsletter_confirmations set created_at = now() - interval '11 minutes'
 where subscriber_id = (select id from public.newsletter_subscribers where email = 'doi-new@example.test');
select tests.logout();
set local role anon;
select public.subscribe_newsletter('doi-new@example.test');
reset role;
select set_config('tests.t2', (select payload ->> 'confirm_token' from public.email_outbox
                                where template_key = 'newsletter_confirm' and recipient_email = 'doi-new@example.test'
                                  and payload ->> 'confirm_token' <> current_setting('tests.t1')), true);
select tests.ok(current_setting('tests.t2') ~ '^[0-9a-f]{64}$', 'after 10 minutes a new link is issued');
select tests.eq((select count(*) from public.newsletter_confirmations c join public.newsletter_subscribers s on s.id = c.subscriber_id where s.email = 'doi-new@example.test'),
                1::bigint, 'one current link per address');

-- ---- confirming
select tests.logout();
set local role anon;
select tests.eq(public.confirm_newsletter('not-a-token'), 'invalid', 'a malformed token is invalid');
select tests.eq(public.confirm_newsletter(null), 'invalid', 'a missing token is invalid');
select tests.eq(public.confirm_newsletter(repeat('a', 64)), 'invalid', 'an unknown token is invalid');
select tests.eq(public.confirm_newsletter(upper(current_setting('tests.t2'))), 'invalid', 'tokens are exact (case matters)');
select tests.eq(public.confirm_newsletter(current_setting('tests.t1')), 'invalid', 'a replaced link no longer works');
reset role;
select tests.ok((select status = 'pending' from public.newsletter_subscribers where email = 'doi-new@example.test'), 'failed attempts change nothing');
update public.newsletter_subscribers set consent_at = now() - interval '2 days' where email = 'doi-new@example.test';
select tests.logout();
set local role anon;
select tests.eq(public.confirm_newsletter(current_setting('tests.t2')), 'confirmed', 'the current link confirms the address');
select tests.eq(public.confirm_newsletter(current_setting('tests.t2')), 'confirmed', 'pressing confirm twice is harmless');
reset role;
select tests.ok((select status = 'subscribed' and confirmed_at = now() and consent_at = now()
                 from public.newsletter_subscribers where email = 'doi-new@example.test'), 'confirmation stamps consent and confirmed_at');
select tests.eq((select count(*) from public.email_outbox where template_key = 'newsletter_welcome' and recipient_email = 'doi-new@example.test'),
                1::bigint, 'the welcome email follows confirmation, once');
select tests.ok(exists (select 1 from public.ministry_update_recipients(array['newsletter']) r where r.email = 'doi-new@example.test' and r.list = 'newsletter'),
                'a confirmed address is in the newsletter audience');
-- a confirmed address asking again gets nothing
update public.newsletter_confirmations set created_at = now() - interval '1 hour';
select tests.logout();
set local role anon;
select public.subscribe_newsletter('doi-new@example.test');
reset role;
select tests.eq((select count(*) from public.email_outbox where recipient_email = 'doi-new@example.test'), 3::bigint, 'an already subscribed address is sent nothing more');

-- ---- an expired link does not confirm
select tests.logout();
set local role anon;
select public.subscribe_newsletter('doi-late@example.test');
reset role;
select set_config('tests.t3', (select payload ->> 'confirm_token' from public.email_outbox where template_key = 'newsletter_confirm' and recipient_email = 'doi-late@example.test'), true);
update public.newsletter_confirmations set expires_at = now() - interval '1 second'
 where subscriber_id = (select id from public.newsletter_subscribers where email = 'doi-late@example.test');
select tests.logout();
set local role anon;
select tests.eq(public.confirm_newsletter(current_setting('tests.t3')), 'expired', 'a link past its expiry is refused');
reset role;
select tests.ok((select status = 'pending' and confirmed_at is null from public.newsletter_subscribers where email = 'doi-late@example.test'), 'an expired link leaves the address pending');

-- ---- unsubscribing, then coming back by oneself
select tests.logout();
set local role anon;
reset role;
select set_config('tests.unsub', (select unsubscribe_token::text from public.newsletter_subscribers where email = 'doi-new@example.test'), true);
select tests.logout();
set local role anon;
select tests.ok(public.unsubscribe_newsletter(current_setting('tests.unsub')::uuid), 'the subscriber unsubscribes');
-- the used link must not bring them back
select tests.eq(public.confirm_newsletter(current_setting('tests.t2')), 'expired', 'an already used link cannot re-subscribe someone who left');
-- they ask to come back with the ordinary form (anyone can call this for any address)
select tests.lives($$select public.subscribe_newsletter('doi-new@example.test', 'Stranger Name')$$, 'subscribing again answers success');
reset role;
select tests.ok((select status = 'unsubscribed' and full_name = 'Doi New' and unsubscribed_at is not null
                 from public.newsletter_subscribers where email = 'doi-new@example.test'),
                'the address stays unsubscribed until the new link is confirmed (a stranger cannot override the opt-out)');
select set_config('tests.t4', (select payload ->> 'confirm_token' from public.email_outbox
                                where template_key = 'newsletter_confirm' and recipient_email = 'doi-new@example.test'
                                  and payload ->> 'confirm_token' not in (current_setting('tests.t1'), current_setting('tests.t2'))), true);
select tests.ok(current_setting('tests.t4') ~ '^[0-9a-f]{64}$', 'a fresh confirmation link is emailed to the unsubscribed address');
select tests.ok(not exists (select 1 from public.ministry_update_recipients(array['newsletter']) r where r.email = 'doi-new@example.test'),
                'an unsubscribed address with a pending link is still in no audience');
select tests.logout();
set local role anon;
select tests.eq(public.confirm_newsletter(current_setting('tests.t4')), 'confirmed', 'confirming the new link subscribes them again');
reset role;
select tests.ok((select status = 'subscribed' and unsubscribed_at is null and confirmed_at = now()
                 from public.newsletter_subscribers where email = 'doi-new@example.test'), 're-subscribed with fresh consent');

-- ---- staff cannot subscribe or confirm anyone
select tests.login('ministry_admin');
set local role authenticated;
select tests.lives($$insert into public.newsletter_subscribers (email, status, confirmed_at, consent_at)
                     values ('doi-staff@example.test', 'subscribed', now() - interval '1 year', now() - interval '1 year')$$,
                   'staff may add an address');
select tests.throws($$update public.newsletter_subscribers set status = 'subscribed' where email = 'doi-staff@example.test'$$,
                    'staff cannot confirm a pending address', '42501');
select tests.throws($$update public.newsletter_subscribers set status = 'pending' where email = 'doi-new@example.test'$$,
                    'staff cannot move an address back to pending', '42501');
select tests.lives($$update public.newsletter_subscribers set confirmed_at = now(), email = 'doi-moved@example.test' where email = 'doi-late@example.test'$$,
                   'staff edits of protected columns are ignored, not errors');
select tests.lives($$insert into public.newsletter_subscribers (email, status) values ('doi-optout@example.test', 'unsubscribed')$$,
                   'staff may record an opt-out for an address');
reset role;
select tests.ok((select status = 'pending' and confirmed_at is null and consent_at = now() from public.newsletter_subscribers where email = 'doi-staff@example.test'),
                'an address added by staff as "subscribed" is stored pending, with no forged confirmation or consent date');
select tests.ok(exists (select 1 from public.email_outbox where template_key = 'newsletter_confirm' and recipient_email = 'doi-staff@example.test'),
                'the owner of a staff-added address is emailed the confirmation link');
select tests.ok(not exists (select 1 from public.email_outbox where template_key = 'newsletter_welcome' and recipient_email = 'doi-staff@example.test'),
                'no welcome for a staff-added address');
select tests.ok((select confirmed_at is null and status = 'pending' from public.newsletter_subscribers where email = 'doi-late@example.test')
                and not exists (select 1 from public.newsletter_subscribers where email = 'doi-moved@example.test'),
                'staff cannot stamp confirmed_at or move a subscription to another address');
select tests.ok((select status = 'unsubscribed' and unsubscribed_at = now() from public.newsletter_subscribers where email = 'doi-optout@example.test')
                and not exists (select 1 from public.email_outbox where recipient_email = 'doi-optout@example.test'),
                'a recorded opt-out is stored unsubscribed and emails nobody');

-- ---- the verified owner of an address needs no email round-trip
select tests.login('member_a');
set local role authenticated;
select public.subscribe_newsletter('member_a@example.test', 'Alice');
reset role;
select tests.ok((select status = 'subscribed' and confirmed_at = now() and user_id = tests.uid('member_a')
                 from public.newsletter_subscribers where email = 'member_a@example.test'),
                'a signed-in member subscribing their own verified address is subscribed at once');
select tests.ok(not exists (select 1 from public.email_outbox where template_key = 'newsletter_confirm' and recipient_email = 'member_a@example.test'),
                'no confirmation email is needed for a verified owner');
-- ...but a member subscribing someone else's address is like any visitor
select tests.login('member_a');
set local role authenticated;
select public.subscribe_newsletter('member_b@example.test');
reset role;
select tests.ok((select status = 'pending' and user_id is null from public.newsletter_subscribers where email = 'member_b@example.test'),
                'a member cannot subscribe another person''s address: it is pending and not linked to them');

-- ---- the token is removed from the outbox once the email has been sent or cancelled
select tests.as_service();
set local role service_role;
update public.email_outbox set status = 'sending' where template_key = 'newsletter_confirm' and recipient_email = 'doi-late@example.test';
select tests.ok((select payload ? 'confirm_token' from public.email_outbox where template_key = 'newsletter_confirm' and recipient_email = 'doi-late@example.test'),
                'the token stays in the payload while the email is still to be sent');
select public.mark_email_sent((select id from public.email_outbox where template_key = 'newsletter_confirm' and recipient_email = 'doi-late@example.test'), 'pm-1');
select tests.ok((select status = 'sent' and not payload ? 'confirm_token' and payload ? 'expires_at'
                 from public.email_outbox where template_key = 'newsletter_confirm' and recipient_email = 'doi-late@example.test'),
                'a sent confirmation email no longer holds the token');
update public.email_outbox set status = 'cancelled' where template_key = 'newsletter_confirm' and recipient_email = 'doi-staff@example.test';
select tests.ok((select not payload ? 'confirm_token' from public.email_outbox where template_key = 'newsletter_confirm' and recipient_email = 'doi-staff@example.test'),
                'a cancelled confirmation email no longer holds the token');
update public.email_outbox set status = 'sent' where template_key = 'newsletter_welcome' and recipient_email = 'doi-new@example.test';
select tests.ok((select bool_and(payload ? 'unsubscribe_token') from public.email_outbox where template_key = 'newsletter_welcome' and recipient_email = 'doi-new@example.test'),
                'other templates keep their payload');
reset role;

-- ---- unconfirmed sign-ups are removed after the retention period
insert into public.newsletter_subscribers (id, email, status, created_at) values
  ('d0100000-0000-4000-8000-000000000001', 'doi-stale@example.test',      'pending',      now() - interval '40 days'),
  ('d0100000-0000-4000-8000-000000000002', 'doi-stale-live@example.test', 'pending',      now() - interval '40 days'),
  ('d0100000-0000-4000-8000-000000000003', 'doi-old-sub@example.test',    'subscribed',   now() - interval '400 days'),
  ('d0100000-0000-4000-8000-000000000004', 'doi-old-unsub@example.test',  'unsubscribed', now() - interval '400 days'),
  ('d0100000-0000-4000-8000-000000000005', 'doi-recent@example.test',     'pending',      now() - interval '5 days');
update public.newsletter_confirmations set expires_at = now() - interval '38 days', created_at = now() - interval '40 days'
 where subscriber_id in ('d0100000-0000-4000-8000-000000000001', 'd0100000-0000-4000-8000-000000000005');
-- ...002 asked again yesterday: its link is still valid, so it is kept
update public.newsletter_confirmations set created_at = now() - interval '1 day' where subscriber_id = 'd0100000-0000-4000-8000-000000000002';
select tests.as_service();
set local role service_role;
select tests.throws($$select public.purge_unconfirmed_newsletter(2)$$, 'the period has a floor', '22023');
select tests.eq(public.purge_unconfirmed_newsletter(30), 1, 'one stale unconfirmed sign-up is deleted');
reset role;
select tests.eq((select array_agg(email order by email) from public.newsletter_subscribers where email like 'doi-stale%' or email like 'doi-old%' or email = 'doi-recent@example.test'),
                array['doi-old-sub@example.test', 'doi-old-unsub@example.test', 'doi-recent@example.test', 'doi-stale-live@example.test'],
                'only the old pending address with no live link is removed; subscribed, unsubscribed and recent rows stay');
select tests.ok(not exists (select 1 from public.newsletter_confirmations where subscriber_id = 'd0100000-0000-4000-8000-000000000001'),
                'its token row is gone with it');

-- =============================================================== 2. event changes email every registrant
insert into public.events (id, slug, title, event_type, status, starts_at, ends_at, timezone, venue_name, city, country, registration_enabled, contact_email) values
  ('e9000000-0000-4000-8000-000000000001', 'ec-live',  'EC live event',  'conference', 'published', now() + interval '10 days', now() + interval '10 days 3 hours', 'Africa/Johannesburg', 'Old Hall', 'Johannesburg', 'South Africa', true, 'events@example.test'),
  ('e9000000-0000-4000-8000-000000000002', 'ec-draft', 'EC draft event', 'service',    'draft',     now() + interval '10 days', null, 'Africa/Johannesburg', 'Draft Hall', null, null, false, null),
  ('e9000000-0000-4000-8000-000000000003', 'ec-past',  'EC past event',  'service',    'published', now() - interval '10 days', now() - interval '10 days' + interval '2 hours', 'Africa/Johannesburg', 'Past Hall', null, null, false, null);
insert into public.event_registrations (id, event_id, user_id, full_name, email, attendees_count, status) values
  ('e9100000-0000-4000-8000-000000000001', 'e9000000-0000-4000-8000-000000000001', tests.uid('member_a'), 'Alice Member', 'member_a@example.test', 2, 'registered'),
  ('e9100000-0000-4000-8000-000000000002', 'e9000000-0000-4000-8000-000000000001', null, 'Guest One',  'ec-guest1@example.test', 1, 'registered'),
  ('e9100000-0000-4000-8000-000000000003', 'e9000000-0000-4000-8000-000000000001', null, 'Guest Wait', 'ec-wait@example.test',   1, 'waitlisted'),
  ('e9100000-0000-4000-8000-000000000004', 'e9000000-0000-4000-8000-000000000001', null, 'Guest Gone', 'ec-gone@example.test',   1, 'cancelled'),
  ('e9100000-0000-4000-8000-000000000005', 'e9000000-0000-4000-8000-000000000003', null, 'Past Guest', 'ec-past@example.test',   1, 'attended'),
  ('e9100000-0000-4000-8000-000000000006', 'e9000000-0000-4000-8000-000000000003', null, 'Past Reg',   'ec-past2@example.test',  1, 'registered');
delete from public.email_outbox where template_key = 'event_registration_confirmation';

create function pg_temp.ec_updates(_event uuid) returns bigint language sql as
  $$ select count(*) from public.email_outbox o join public.event_registrations r on r.id = o.related_id
      where o.template_key = 'event_update' and r.event_id = _event $$;

-- ---- edits that do not matter to registrants send nothing
select tests.login('events_manager');
set local role authenticated;
update public.events set title = 'EC live event (renamed)', description = 'New text', capacity = 500, contact_phone = '+27 11 000 0000', is_featured = true
 where id = 'e9000000-0000-4000-8000-000000000001';
update public.events set venue_name = 'Draft Hall 2', starts_at = now() + interval '20 days' where id = 'e9000000-0000-4000-8000-000000000002';
update public.events set venue_name = 'Past Hall 2', status = 'cancelled' where id = 'e9000000-0000-4000-8000-000000000003';
reset role;
select tests.eq((select count(*) from public.email_outbox where template_key = 'event_update'), 0::bigint,
                'title/description/capacity edits, draft events and events already over email nobody');
select tests.eq((select count(*) from public.event_change_notices where event_id::text like 'e9000000%'), 0::bigint, 'and record no notice');

-- ---- a venue change: one email per active registrant, members and guests, registered and waitlisted
select tests.login('events_manager');
set local role authenticated;
update public.events set venue_name = 'New Hall', city = 'Pretoria' where id = 'e9000000-0000-4000-8000-000000000001';
reset role;
select tests.eq((select array_agg(o.recipient_email order by o.recipient_email) from public.email_outbox o where o.template_key = 'event_update'),
                array['ec-guest1@example.test', 'ec-wait@example.test', 'member_a@example.test'],
                'venue change: every active registrant is emailed; a cancelled registration is not');
select tests.ok((select bool_and(o.status = 'pending' and o.related_table = 'event_registrations'
                                 and o.payload ->> 'change' = 'changed' and (o.payload ->> 'venue_changed')::boolean and not (o.payload ->> 'date_changed')::boolean
                                 and o.payload ->> 'venue_name' = 'New Hall' and o.payload ->> 'previous_venue_name' = 'Old Hall'
                                 and o.payload ->> 'city' = 'Pretoria' and o.payload ->> 'previous_city' = 'Johannesburg'
                                 and o.payload ->> 'event_title' = 'EC live event (renamed)' and o.payload ->> 'event_slug' = 'ec-live'
                                 and o.payload ->> 'registration_id' = o.related_id::text
                                 and o.dedupe_key = 'event_update:' || (o.payload ->> 'notice_id') || ':' || o.related_id::text)
                 from public.email_outbox o where o.template_key = 'event_update'),
                'the email carries the new and the previous venue, and a per-change, per-registrant dedupe key');
select tests.ok((select o.payload ->> 'registration_status' = 'waitlisted' and o.recipient_name = 'Guest Wait'
                 from public.email_outbox o where o.template_key = 'event_update' and o.recipient_email = 'ec-wait@example.test'), 'waitlisted registrants are told their own status');
select tests.ok((select n.change = 'changed' and n.venue_changed and not n.date_changed and n.recipients = 3 and n.created_by = tests.uid('events_manager')
                 from public.event_change_notices n where n.event_id = 'e9000000-0000-4000-8000-000000000001'),
                'the change is recorded: what, who and how many were emailed');

-- ---- idempotent: saving again without a change, or replaying the same notice, sends nothing more
select tests.login('events_manager');
set local role authenticated;
update public.events set venue_name = 'New Hall', city = 'Pretoria', title = 'EC live event' where id = 'e9000000-0000-4000-8000-000000000001';
reset role;
select tests.eq(pg_temp.ec_updates('e9000000-0000-4000-8000-000000000001'), 3::bigint, 'saving the same details again sends no second email');
insert into public.email_outbox (template_key, recipient_email, payload, related_table, related_id, dedupe_key)
select o.template_key, o.recipient_email, o.payload, o.related_table, o.related_id, o.dedupe_key
  from public.email_outbox o where o.template_key = 'event_update'
on conflict (dedupe_key) do nothing;
select tests.eq(pg_temp.ec_updates('e9000000-0000-4000-8000-000000000001'), 3::bigint, 'the dedupe key makes a replay of the same change a no-op');

-- ---- a date change is a new change: one more email each
select tests.login('ministry_admin');
set local role authenticated;
update public.events set starts_at = starts_at + interval '7 days', ends_at = ends_at + interval '7 days' where id = 'e9000000-0000-4000-8000-000000000001';
reset role;
select tests.eq(pg_temp.ec_updates('e9000000-0000-4000-8000-000000000001'), 6::bigint, 'date change: one more email per registrant');
select tests.eq((select count(*) from public.email_outbox o where o.template_key = 'event_update' and o.payload ->> 'change' = 'changed'
                    and (o.payload ->> 'date_changed')::boolean and not (o.payload ->> 'venue_changed')::boolean
                    and (o.payload ->> 'previous_starts_at')::timestamptz = (o.payload ->> 'starts_at')::timestamptz - interval '7 days'),
                3::bigint, 'the email carries the new and the previous date');

-- ---- a registrant who cancels is not told about later changes
update public.event_registrations set status = 'cancelled' where id = 'e9100000-0000-4000-8000-000000000002';
-- ---- postponed, then cancelled, then put back on
select tests.login('events_manager');
set local role authenticated;
update public.events set status = 'postponed' where id = 'e9000000-0000-4000-8000-000000000001';
reset role;
select tests.eq((select array_agg(o.recipient_email order by o.recipient_email) from public.email_outbox o where o.template_key = 'event_update' and o.payload ->> 'change' = 'postponed'),
                array['ec-wait@example.test', 'member_a@example.test'], 'postponed: the remaining registrants are emailed');
select tests.login('events_manager');
set local role authenticated;
update public.events set status = 'cancelled' where id = 'e9000000-0000-4000-8000-000000000001';
update public.events set summary = 'Still cancelled' where id = 'e9000000-0000-4000-8000-000000000001';
reset role;
select tests.eq((select count(*) from public.email_outbox o where o.template_key = 'event_update' and o.payload ->> 'change' = 'cancelled'), 2::bigint,
                'cancelled: one email per registrant, and editing a cancelled event sends nothing more');
select tests.login('events_manager');
set local role authenticated;
update public.events set status = 'published' where id = 'e9000000-0000-4000-8000-000000000001';
reset role;
select tests.eq((select count(*) from public.email_outbox o where o.template_key = 'event_update' and o.payload ->> 'change' = 'reinstated'), 2::bigint,
                'put back on: registrants are told it is going ahead');
select tests.eq((select array_agg(n.change order by n.created_at, n.change) from public.event_change_notices n where n.event_id = 'e9000000-0000-4000-8000-000000000001'),
                array['cancelled', 'changed', 'changed', 'postponed', 'reinstated'], 'every change is on record (same transaction, so ordered by name here)');
select tests.eq((select count(*) from public.email_outbox o where o.template_key = 'event_update' and o.recipient_email in ('ec-gone@example.test', 'ec-past@example.test', 'ec-past2@example.test')),
                0::bigint, 'cancelled registrations and past events were never emailed');
-- an unpublish (back to draft) and a completed event are not announcements
select tests.login('events_manager');
set local role authenticated;
update public.events set status = 'draft' where id = 'e9000000-0000-4000-8000-000000000001';
update public.events set status = 'published' where id = 'e9000000-0000-4000-8000-000000000001';
update public.events set status = 'completed' where id = 'e9000000-0000-4000-8000-000000000001';
reset role;
select tests.eq(pg_temp.ec_updates('e9000000-0000-4000-8000-000000000001'), 12::bigint, 'draft and completed transitions email nobody');

-- ---- who can see the notices
select tests.login('events_manager');
set local role authenticated;
select tests.eq(tests.rows($$select * from public.event_change_notices where event_id = 'e9000000-0000-4000-8000-000000000001'$$), 5::bigint, 'event staff read the notices');
select tests.throws($$insert into public.event_change_notices (event_id, change) values ('e9000000-0000-4000-8000-000000000001', 'cancelled')$$, 'event staff cannot forge a notice', '42501');
select tests.throws($$delete from public.event_change_notices$$, 'event staff cannot delete notices', '42501');
reset role;
select tests.login('prayer_team');
set local role authenticated;
select tests.eq(tests.rows('select * from public.event_change_notices'), 0::bigint, 'other staff see no notices');
reset role;
select tests.login('member_a');
set local role authenticated;
select tests.eq(tests.rows('select * from public.event_change_notices'), 0::bigint, 'members see no notices');
reset role;
select tests.logout();
set local role anon;
select tests.throws('select * from public.event_change_notices', 'anon cannot read notices', '42501');
reset role;

-- =============================================================== 3. outbox retention
delete from public.email_outbox;
insert into public.email_outbox (id, template_key, recipient_email, status, updated_at, sent_at) values
  ('0b000000-0000-4000-8000-000000000001', 'member_welcome', 'ret-sent-old@example.test',      'sent',      now() - interval '91 days', now() - interval '91 days'),
  ('0b000000-0000-4000-8000-000000000002', 'member_welcome', 'ret-cancelled-old@example.test', 'cancelled', now() - interval '200 days', null),
  ('0b000000-0000-4000-8000-000000000003', 'member_welcome', 'ret-sent-new@example.test',      'sent',      now() - interval '89 days', now() - interval '89 days'),
  ('0b000000-0000-4000-8000-000000000004', 'member_welcome', 'ret-pending-old@example.test',   'pending',   now() - interval '400 days', null),
  ('0b000000-0000-4000-8000-000000000005', 'member_welcome', 'ret-sending-old@example.test',   'sending',   now() - interval '400 days', null),
  ('0b000000-0000-4000-8000-000000000006', 'member_welcome', 'ret-failed-old@example.test',    'failed',    now() - interval '400 days', null),
  ('0b000000-0000-4000-8000-000000000007', 'member_welcome', 'ret-sent-mid@example.test',      'sent',      now() - interval '40 days', now() - interval '40 days');

select tests.logout();
set local role anon;
select tests.throws($$select public.purge_email_outbox()$$, 'anon cannot purge the outbox', '42501');
reset role;
select tests.login('super_admin');
set local role authenticated;
select tests.throws($$select public.purge_email_outbox(90)$$, 'not even a super admin can purge the outbox from the browser', '42501');
reset role;
select tests.as_service();
set local role service_role;
select tests.throws($$select public.purge_email_outbox(6)$$, 'the retention period cannot be shorter than 7 days', '22023');
select tests.throws($$select public.purge_email_outbox(0)$$, 'zero is refused', '22023');
select tests.throws($$select public.purge_email_outbox(null)$$, 'null is refused', '22023');
select tests.throws($$select public.purge_email_outbox(100000)$$, 'an absurd period is refused', '22023');
select tests.eq(public.purge_email_outbox(90, 1), 1, 'max_rows bounds one call (oldest first)');
select tests.ok(not exists (select 1 from public.email_outbox where id = '0b000000-0000-4000-8000-000000000002'), 'the oldest finished row went first');
select tests.eq(public.purge_email_outbox(), 1, 'the default period is 90 days');
select tests.eq(public.purge_email_outbox(90), 0, 'nothing left to delete');
reset role;
select tests.eq((select array_agg(right(id::text, 1) order by id) from public.email_outbox), array['3', '4', '5', '6', '7'],
                'sent/cancelled rows older than 90 days are gone; newer ones and every unsent row (pending, sending, failed) are kept');
select tests.as_service();
set local role service_role;
select tests.eq(public.purge_email_outbox(30), 2, 'a shorter configured period deletes more');
reset role;
select tests.eq((select array_agg(status::text order by status::text) from public.email_outbox), array['failed', 'pending', 'sending'],
                'unsent rows are never deleted, whatever their age');

-- =============================================================== 4. ministry updates
delete from public.email_outbox;
-- audience fixtures (owner)
delete from public.newsletter_subscribers;
insert into public.newsletter_subscribers (email, full_name, status) values
  ('mu-news1@example.test',    'News One',  'subscribed'),
  ('mu-news2@example.test',    null,        'subscribed'),
  ('mu-pending@example.test',  'Pending',   'pending'),
  ('mu-unsub@example.test',    'Unsub',     'unsubscribed'),
  ('member_a@example.test',    'Alice',     'subscribed');     -- also a member who wants ministry updates: one email only
update public.profiles set pref_ministry_updates = false, pref_event_updates = false, pref_partner_updates = false;
update public.profiles set pref_ministry_updates = true, pref_event_updates = true where id = tests.uid('member_a');
update public.profiles set pref_ministry_updates = true, pref_partner_updates = true where id = tests.uid('member_b');
update public.profiles set pref_ministry_updates = true where id = tests.uid('media_manager');      -- unverified email: excluded
update auth.users set email_confirmed_at = null where id = tests.uid('media_manager');
update public.profiles set pref_ministry_updates = true, deletion_requested_at = now() where id = tests.uid('prayer_team'); -- leaving: excluded
update public.profiles set pref_partner_updates = true where id = tests.uid('events_manager');
delete from public.partners;
insert into public.partners (id, user_id, full_name, email, receive_updates, status) values
  ('ba000000-0000-4000-8000-000000000001', null, 'Guest Giver', 'mu-giver@example.test', true, 'active'),
  ('ba000000-0000-4000-8000-000000000002', null, 'Quiet Giver', 'mu-quiet@example.test', false, 'active'),
  ('ba000000-0000-4000-8000-000000000003', null, 'Former Giver', 'mu-former@example.test', true, 'inactive'),
  -- events_manager ticked "partnership news" on their profile but said no on their partner record: the record wins
  ('ba000000-0000-4000-8000-000000000004', tests.uid('events_manager'), 'Events Manager', 'events_manager@example.test', false, 'active'),
  -- finance_manager has no profile preference but said yes when giving
  ('ba000000-0000-4000-8000-000000000005', tests.uid('finance_manager'), 'Finance Manager', 'finance_manager@example.test', true, 'active');

delete from public.email_outbox;   -- welcome/confirmation emails from the fixtures above

-- ---- who may count and send
select tests.logout();
set local role anon;
select tests.throws($$select public.count_ministry_update_recipients(array['newsletter'])$$, 'anon cannot count recipients', '42501');
select tests.throws($$select public.send_ministry_update(gen_random_uuid(), 'Subject', 'A body long enough', array['newsletter'], 1)$$, 'anon cannot send', '42501');
select tests.throws($$select * from public.ministry_update_recipients(array['newsletter'])$$, 'anon cannot list recipients', '42501');
select tests.throws('select * from public.ministry_updates', 'anon cannot read updates', '42501');
select tests.throws('select * from public.email_list_tokens', 'anon cannot read unsubscribe tokens', '42501');
reset role;
do $$
declare r text;
begin
  foreach r in array array['member_a', 'media_manager', 'events_manager', 'prayer_team', 'finance_manager'] loop
    perform tests.login(r);
    set local role authenticated;
    perform tests.throws($q$select public.count_ministry_update_recipients(array['newsletter'])$q$, r || ' cannot count recipients', '42501');
    perform tests.throws($q$select public.send_ministry_update(gen_random_uuid(), 'Subject', 'A body long enough', array['newsletter'], 3)$q$, r || ' cannot send a ministry update', '42501');
    perform tests.throws($q$select * from public.ministry_update_recipients(array['newsletter'])$q$, r || ' cannot list recipient addresses', '42501');
    perform tests.throws($q$select * from public.get_ministry_update_delivery(array[]::uuid[])$q$, r || ' cannot read delivery figures', '42501');
    perform tests.throws($q$select public.queue_ministry_update_batches()$q$, r || ' cannot run the queue', '42501');
    perform tests.throws($q$insert into public.ministry_updates (subject, body, audiences, recipient_count) values ('Subject', 'A body long enough', array['newsletter'], 1)$q$,
                         r || ' cannot insert an update directly', '42501');
    perform tests.eq(tests.rows('select * from public.ministry_updates'), 0::bigint, r || ' sees no updates');
    reset role;
  end loop;
end $$;

-- ---- counts honour preferences, confirmation state and de-duplicate
select tests.login('ministry_admin');
set local role authenticated;
select tests.eq(public.count_ministry_update_recipients(array['newsletter']), 3, 'newsletter: confirmed subscribers only (not pending, not unsubscribed)');
select tests.eq(public.count_ministry_update_recipients(array['ministry']), 2, 'ministry: opted-in members with a verified email and no pending deletion');
select tests.eq(public.count_ministry_update_recipients(array['events']), 1, 'events: members who opted in to event updates');
select tests.eq(public.count_ministry_update_recipients(array['partners']), 3, 'partners: member preference, the partner record where there is one, and opted-in givers who are still partners');
select tests.eq(public.count_ministry_update_recipients(array['newsletter', 'ministry']), 4, 'an address in two audiences is counted once');
select tests.eq(public.count_ministry_update_recipients(array['newsletter', 'ministry', 'events', 'partners']), 6, 'all audiences, de-duplicated');
select tests.throws($$select public.count_ministry_update_recipients(array[]::text[])$$, 'an audience is required', '22023');
select tests.throws($$select public.count_ministry_update_recipients(array['everyone'])$$, 'unknown audiences are refused', '22023');
select tests.throws($$select * from public.ministry_update_recipients(array['newsletter'])$$, 'even senders cannot list the addresses', '42501');
reset role;
select tests.eq((select array_agg(r.email || '=' || r.list order by r.email) from public.ministry_update_recipients(array['newsletter', 'ministry', 'events', 'partners']) r),
                array['finance_manager@example.test=partners', 'member_a@example.test=newsletter', 'member_b@example.test=ministry',
                      'mu-giver@example.test=partners', 'mu-news1@example.test=newsletter', 'mu-news2@example.test=newsletter'],
                'each address is listed once, under the first audience it belongs to');

-- ---- sending needs valid content and the count the sender was shown
select tests.login('ministry_admin');
set local role authenticated;
select tests.throws($$select public.send_ministry_update('aa000000-0000-4000-8000-000000000001', 'Hi', 'A body long enough', array['newsletter'], 3)$$, 'a subject under 3 characters is refused', '22023');
select tests.throws($$select public.send_ministry_update('aa000000-0000-4000-8000-000000000001', repeat('s', 151), 'A body long enough', array['newsletter'], 3)$$, 'a subject over 150 characters is refused', '22023');
select tests.throws($$select public.send_ministry_update('aa000000-0000-4000-8000-000000000001', 'Subject', 'short', array['newsletter'], 3)$$, 'a body under 10 characters is refused', '22023');
select tests.throws($$select public.send_ministry_update('aa000000-0000-4000-8000-000000000001', 'Subject', repeat('b', 10001), array['newsletter'], 3)$$, 'a body over 10,000 characters is refused', '22023');
select tests.throws($$select public.send_ministry_update('aa000000-0000-4000-8000-000000000001', 'Subject', 'A body long enough', array['newsletter', 'all'], 3)$$, 'an unknown audience is refused', '22023');
select tests.throws($$select public.send_ministry_update(null, 'Subject', 'A body long enough', array['newsletter'], 3)$$, 'a request id is required', '22023');
select tests.throws($$select public.send_ministry_update('aa000000-0000-4000-8000-000000000001', 'Subject', 'A body long enough', array['newsletter'], 2)$$,
                    'a stale recipient count is refused: the sender must confirm the real number', 'P0001');
select tests.throws($$select public.send_ministry_update('aa000000-0000-4000-8000-000000000001', 'Subject', 'A body long enough', array['newsletter'], null)$$,
                    'no confirmed count, no send', 'P0001');
reset role;
select tests.eq((select count(*) from public.ministry_updates), 0::bigint, 'refused requests record nothing');
select tests.eq((select count(*) from public.email_outbox), 0::bigint, 'and queue nothing');

-- ---- a send: recorded, queued once per address with the right unsubscribe token
select tests.login('ministry_admin');
set local role authenticated;
select tests.ok((select u.status = 'queued' and u.recipient_count = 6 and u.queued_count = 6 and u.completed_at is not null
                        and u.subject = 'A <b>word</b> of thanks' and u.created_by = tests.uid('ministry_admin')
                        and u.audiences = array['events', 'ministry', 'newsletter', 'partners']
                 from public.send_ministry_update('aa000000-0000-4000-8000-000000000001', E'  A <b>word</b>\n of   thanks ', E'First paragraph.\r\n\r\nSecond <i>paragraph</i>.',
                                                  array['partners', 'newsletter', 'ministry', 'events'], 6) u),
                'the update is recorded with its sender, cleaned subject, audiences and the confirmed count, and fully queued');
select tests.eq(tests.rows('select * from public.ministry_updates'), 1::bigint, 'senders can read the record');
select tests.throws($$update public.ministry_updates set subject = 'Rewritten'$$, 'a sent update cannot be edited', '42501');
select tests.throws($$delete from public.ministry_updates$$, 'a sent update cannot be deleted', '42501');
-- repeating the same request (double click / retry) does not send again
select tests.ok((select u.queued_count = 6 and u.subject = 'A <b>word</b> of thanks'
                 from public.send_ministry_update('aa000000-0000-4000-8000-000000000001', 'A different subject', 'A different body entirely', array['newsletter'], 3) u),
                'a repeat of the same request returns the first result');
reset role;
select tests.eq((select count(*) from public.email_outbox where template_key = 'ministry_update'), 6::bigint, 'one email per address, however many audiences it is in, and no duplicates on repeat');
select tests.eq((select count(distinct recipient_email) from public.email_outbox where template_key = 'ministry_update'), 6::bigint, 'six different addresses');
select tests.ok((select body = E'First paragraph.\n\nSecond <i>paragraph</i>.' from public.ministry_updates), 'the body is stored as the plain text that was typed');
select tests.ok((select bool_and(o.status = 'pending' and o.related_table = 'ministry_updates' and o.related_id = 'aa000000-0000-4000-8000-000000000001'
                                 and o.payload ->> 'update_id' = 'aa000000-0000-4000-8000-000000000001'
                                 and not o.payload ?| array['subject', 'body']
                                 and o.dedupe_key = 'ministry_update:aa000000-0000-4000-8000-000000000001:' || md5(o.recipient_email))
                 from public.email_outbox o where o.template_key = 'ministry_update'),
                'queued emails reference the update (the text is stored once) and carry a per-address dedupe key');
select tests.ok((select o.payload ->> 'list' = 'newsletter' and (o.payload ->> 'unsubscribe_token')::uuid = s.unsubscribe_token and o.recipient_name = 'Alice'
                 from public.email_outbox o join public.newsletter_subscribers s on s.email = o.recipient_email where o.recipient_email = 'member_a@example.test'),
                'a newsletter recipient gets their newsletter unsubscribe token');
select tests.ok((select o.payload ->> 'list' = 'ministry' and (o.payload ->> 'unsubscribe_token')::uuid = t.token and o.recipient_name = 'Member B Tester'
                 from public.email_outbox o join public.email_list_tokens t on t.user_id = tests.uid('member_b') where o.recipient_email = 'member_b@example.test'),
                'a member gets a personal token for their preference');
select tests.ok((select o.payload ->> 'list' = 'partners' and (o.payload ->> 'unsubscribe_token')::uuid = t.token
                 from public.email_outbox o join public.email_list_tokens t on t.partner_id = 'ba000000-0000-4000-8000-000000000001' where o.recipient_email = 'mu-giver@example.test'),
                'a giver without an account gets a token for their partner record');
select tests.eq((select count(*) from public.email_outbox where recipient_email in ('mu-pending@example.test', 'mu-unsub@example.test', 'media_manager@example.test',
                                                                                   'prayer_team@example.test', 'mu-quiet@example.test', 'mu-former@example.test', 'events_manager@example.test')),
                0::bigint, 'pending, unsubscribed, unverified, leaving, opted-out and former-partner addresses are not emailed');
select tests.ok(exists (select 1 from public.audit_log a where a.table_name = 'ministry_updates' and a.action = 'insert' and a.domain = 'newsletter'
                          and a.actor_id = tests.uid('ministry_admin') and a.record_id = 'aa000000-0000-4000-8000-000000000001' and a.summary = 'A <b>word</b> of thanks'),
                'the send is in the audit log with the sender and the subject');
select tests.eq((select count(*) from public.audit_log a where a.table_name = 'ministry_updates'), 1::bigint, 'queueing progress does not flood the audit log');

-- another administrator cannot reuse someone else's request id
select tests.login('super_admin');
set local role authenticated;
select tests.throws($$select public.send_ministry_update('aa000000-0000-4000-8000-000000000001', 'Subject', 'A body long enough', array['newsletter'], 3)$$,
                    'a request id belongs to its sender', '42501');
select tests.eq((select sent + waiting + failed + not_sent from public.get_ministry_update_delivery(array['aa000000-0000-4000-8000-000000000001']::uuid[])), 6::bigint,
                'delivery figures are available to senders');
select tests.ok((select waiting = 6 and sent = 0 from public.get_ministry_update_delivery(array['aa000000-0000-4000-8000-000000000001']::uuid[])), 'all six are waiting to be sent');
reset role;

-- ---- an audience with nobody in it
update public.profiles set pref_event_updates = false;
select tests.login('super_admin');
set local role authenticated;
select tests.eq(public.count_ministry_update_recipients(array['events']), 0, 'an empty audience counts zero');
select tests.throws($$select public.send_ministry_update('aa000000-0000-4000-8000-000000000002', 'Subject', 'A body long enough', array['events'], 0)$$,
                    'an update to nobody is refused', 'P0001');
reset role;

-- ---- batches: a large audience is queued in address order by the worker's function, never twice
insert into public.newsletter_subscribers (email, status)
select 'mu-bulk-' || lpad(g::text, 4, '0') || '@example.test', 'subscribed' from generate_series(1, 1203) g;
select tests.login('super_admin');
set local role authenticated;
select tests.ok((select u.status = 'queueing' and u.recipient_count = 1206 and u.queued_count = 500 and u.completed_at is null
                 from public.send_ministry_update('aa000000-0000-4000-8000-000000000003', 'Bulk update', 'A body long enough', array['newsletter'], 1206) u),
                'the request itself queues only the first batch of 500');
select tests.throws($$select public.queue_ministry_update_batch('aa000000-0000-4000-8000-000000000003', 500)$$, 'the sender cannot run batches from the browser', '42501');
reset role;
select tests.as_service();
set local role service_role;
select tests.eq(public.queue_ministry_update_batches(500, 1), 500, 'the worker queues the next batch');
-- someone subscribes and someone leaves while the update is still being queued
reset role;
insert into public.newsletter_subscribers (email, status) values ('mu-zzz-late@example.test', 'subscribed');
update public.newsletter_subscribers set status = 'unsubscribed' where email = 'mu-news2@example.test';
select tests.as_service();
set local role service_role;
select tests.eq(public.queue_ministry_update_batches(500, 10), 206, 'and the rest on the following run');
select tests.eq(public.queue_ministry_update_batches(500, 10), 0, 'a finished update is not queued again');
reset role;
select tests.ok((select status = 'queued' and queued_count = 1206 and completed_at is not null from public.ministry_updates where id = 'aa000000-0000-4000-8000-000000000003'),
                'the update is marked fully queued');
select tests.ok((select count(*) = 1206 and count(distinct recipient_email) = 1206 from public.email_outbox where related_id = 'aa000000-0000-4000-8000-000000000003'),
                'every address was queued exactly once across the batches');
select tests.ok(exists (select 1 from public.email_outbox where related_id = 'aa000000-0000-4000-8000-000000000003' and recipient_email = 'mu-zzz-late@example.test'),
                'someone who subscribed before their place in the order was reached is included');
select tests.ok(not exists (select 1 from public.email_outbox where related_id = 'aa000000-0000-4000-8000-000000000003' and recipient_email = 'mu-news2@example.test'),
                'someone who unsubscribed before their batch was queued is not');

-- ---- still wanted? (checked by the worker just before each send) and unsubscribing
select set_config('tests.mb', (select token::text from public.email_list_tokens where user_id = tests.uid('member_b')), true);
select set_config('tests.fm', (select token::text from public.email_list_tokens where user_id = tests.uid('finance_manager')), true);
select set_config('tests.giver', (select token::text from public.email_list_tokens where partner_id = 'ba000000-0000-4000-8000-000000000001'), true);
select set_config('tests.news', (select unsubscribe_token::text from public.newsletter_subscribers where email = 'mu-news1@example.test'), true);
select tests.logout();
set local role anon;
select tests.throws($$select public.email_list_still_wanted(gen_random_uuid(), 'ministry')$$, 'anon cannot probe preferences', '42501');
reset role;
select tests.as_service();
set local role service_role;
select tests.ok(public.email_list_still_wanted(current_setting('tests.mb')::uuid, 'ministry'), 'member_b still wants ministry updates');
select tests.ok(public.email_list_still_wanted(current_setting('tests.mb')::uuid, 'partners'), 'member_b still wants partner updates');
select tests.ok(not public.email_list_still_wanted(current_setting('tests.mb')::uuid, 'events'), 'member_b never wanted event updates');
select tests.ok(public.email_list_still_wanted(current_setting('tests.fm')::uuid, 'partners'), 'a member''s partner record carries their partner-updates choice');
select tests.ok(public.email_list_still_wanted(current_setting('tests.giver')::uuid, 'partners'), 'the giver still wants partner updates');
select tests.ok(not public.email_list_still_wanted(current_setting('tests.giver')::uuid, 'ministry'), 'a giver token is only for partner updates');
select tests.ok(public.email_list_still_wanted(current_setting('tests.news')::uuid, 'newsletter'), 'the subscriber is still subscribed');
select tests.ok(not public.email_list_still_wanted(gen_random_uuid(), 'ministry'), 'an unknown token wants nothing');
select tests.ok(not public.email_list_still_wanted(current_setting('tests.mb')::uuid, 'everything'), 'an unknown list wants nothing');
reset role;

select tests.logout();
set local role anon;
select tests.ok(not public.unsubscribe_email_list(gen_random_uuid(), 'ministry'), 'an unknown token unsubscribes nobody');
select tests.ok(not public.unsubscribe_email_list(current_setting('tests.mb')::uuid, 'everything'), 'an unknown list is refused');
select tests.ok(not public.unsubscribe_email_list(current_setting('tests.giver')::uuid, 'ministry'), 'a giver token cannot touch other lists');
select tests.ok(public.unsubscribe_email_list(current_setting('tests.mb')::uuid, 'ministry'), 'a member opts out of ministry updates with the emailed link, without signing in');
select tests.ok(not public.unsubscribe_email_list(current_setting('tests.mb')::uuid, 'ministry'), 'doing it again reports nothing to change');
select tests.ok(public.unsubscribe_email_list(current_setting('tests.fm')::uuid, 'partners'), 'a member-partner opts out of partner updates');
select tests.ok(public.unsubscribe_email_list(current_setting('tests.giver')::uuid, 'partners'), 'a giver opts out of partner updates');
select tests.ok(public.unsubscribe_email_list(current_setting('tests.news')::uuid), 'the default list is the newsletter');
select tests.ok(not public.unsubscribe_email_list(current_setting('tests.news')::uuid, 'newsletter'), 'already unsubscribed');
reset role;
select tests.ok((select not pref_ministry_updates and pref_partner_updates from public.profiles where id = tests.uid('member_b')),
                'only the chosen preference is switched off');
select tests.ok((select not receive_updates from public.partners where id = 'ba000000-0000-4000-8000-000000000005'), 'the member''s partner record is switched off');
select tests.ok((select not receive_updates from public.partners where id = 'ba000000-0000-4000-8000-000000000001'), 'the giver''s partner record is switched off');
select tests.ok((select status = 'unsubscribed' from public.newsletter_subscribers where email = 'mu-news1@example.test'), 'the newsletter subscriber is unsubscribed');
select tests.as_service();
set local role service_role;
select tests.ok(not public.email_list_still_wanted(current_setting('tests.mb')::uuid, 'ministry')
                and not public.email_list_still_wanted(current_setting('tests.fm')::uuid, 'partners')
                and not public.email_list_still_wanted(current_setting('tests.giver')::uuid, 'partners')
                and not public.email_list_still_wanted(current_setting('tests.news')::uuid, 'newsletter'),
                'after opting out, queued emails are no longer wanted (the worker cancels them)');
select tests.ok(public.email_list_still_wanted(current_setting('tests.mb')::uuid, 'partners'), 'the other preference is untouched');
reset role;
select tests.login('ministry_admin');
set local role authenticated;
select tests.eq(public.count_ministry_update_recipients(array['ministry', 'partners']), 2, 'the next count reflects the opt-outs (member_a: ministry, member_b: partners)');
reset role;

rollback;
