-- Regression tests for the 2026-12-18 data-security audit findings
-- (migration 20261219090000_security_audit_data_fixes.sql, docs/SECURITY.md).
begin;

-- =============================================================== 1. payment_events secrets
select tests.as_service();
set local role service_role;
insert into public.payment_events (provider, event_id, event_type, payload, signature_verified)
values ('payfast', 'audit-itn-1', 'payment.complete',
        '{"m_payment_id":"x","token":"TOKEN-AUDIT-1","signature":"sig-audit-1","_field_order":"m_payment_id,token,signature"}', true);
-- webhook-style upsert of a replay: must not fail and must not leave a secrets row for a row that was not inserted
insert into public.payment_events (provider, event_id, payload)
values ('payfast', 'audit-itn-1', '{"token":"TOKEN-REPLAY","signature":"x"}')
on conflict (provider, event_id) do nothing;
-- rejected notifications (recordRejected) are redacted too
insert into public.payment_events (provider, event_id, payload) values ('payfast', 'rejected:audit', '{"token":"TOKEN-REJ","signature":"bad"}');
-- an update that writes a token back into the payload is redacted as well
insert into public.payment_events (provider, event_id, payload) values ('payfast', 'audit-itn-2', '{"a":"1"}');
update public.payment_events set payload = payload || '{"token":"TOKEN-LATE"}' where event_id = 'audit-itn-2';
select tests.eq((select fields from public.payment_event_secrets s join public.payment_events e on e.id = s.payment_event_id
                 where e.event_id = 'audit-itn-1'), '{"token":"TOKEN-AUDIT-1","signature":"sig-audit-1"}'::jsonb,
                'token + signature kept for re-verification in payment_event_secrets (service_role)');
select tests.eq((select payload from public.payment_events where event_id = 'audit-itn-1'),
                '{"m_payment_id":"x","_field_order":"m_payment_id,token,signature"}'::jsonb,
                'payment_events.payload keeps every other field and the field order, without token/signature');
select tests.eq((select fields ->> 'token' from public.payment_event_secrets s join public.payment_events e on e.id = s.payment_event_id
                 where e.event_id = 'audit-itn-2'), 'TOKEN-LATE', 'a token written by UPDATE is moved out too');
reset role;
select tests.eq((select count(*) from public.payment_events where payload ?| array['token', 'signature']), 0::bigint,
                'no payment_events row holds a token or signature');
select tests.eq((select count(*) from public.payment_event_secrets where fields ->> 'token' = 'TOKEN-REPLAY'), 0::bigint,
                'the ignored replay stored no secrets');

select tests.login('finance_manager');
set local role authenticated;
select tests.ok(tests.rows('select * from public.payment_events') >= 3, 'finance still reads payment_events');
select tests.eq(tests.rows($$select * from public.payment_events where payload ? 'token' or payload ? 'signature'$$), 0::bigint,
                'finance sees no billing token or signature in payment_events.payload');
select tests.throws('select * from public.payment_event_secrets', 'finance cannot read payment_event_secrets', '42501');
reset role;
select tests.ok(not has_table_privilege('authenticated', 'public.payment_event_secrets', 'select,insert,update,delete')
            and not has_table_privilege('anon', 'public.payment_event_secrets', 'select,insert,update,delete'),
                'payment_event_secrets: no client privileges at all');

-- =============================================================== 2. testimony image re-pointing
insert into public.testimonies (id, user_id, submitter_name, body, image_path, consent_to_publish, status) values
  ('f6000000-0000-4000-8000-00000000000b', tests.uid('member_b'), 'Member B', 'B private testimony, never consented.',
   tests.uid('member_b')::text || '/private.png', false, 'pending'),
  ('f6000000-0000-4000-8000-00000000000a', tests.uid('member_a'), 'Member A', 'A consented testimony body text.', null, true, 'pending'),
  ('f6000000-0000-4000-8000-0000000000a2', tests.uid('member_a'), 'Member A', 'A testimony with own image attached.',
   tests.uid('member_a')::text || '/mine.png', true, 'pending'),
  ('f6000000-0000-4000-8000-0000000000a3', tests.uid('member_a'), 'Member A', 'A testimony with a video link attached.',
   null, true, 'pending');
update public.testimonies set video_url = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' where id = 'f6000000-0000-4000-8000-0000000000a3';
insert into storage.objects (bucket_id, name) values
  ('testimony-images', tests.uid('member_b')::text || '/private.png'),
  ('testimony-images', tests.uid('member_a')::text || '/mine.png');

select tests.login('prayer_team');
set local role authenticated;
select tests.throws(format($$update public.testimonies set status = 'approved', image_path = %L where id = 'f6000000-0000-4000-8000-00000000000a'$$,
                           tests.uid('member_b')::text || '/private.png'),
                    'moderator cannot attach another member''s private image while approving', '42501');
select tests.throws(format($$update public.testimonies set image_path = %L where id = 'f6000000-0000-4000-8000-0000000000a2'$$,
                           tests.uid('member_b')::text || '/private.png'),
                    'moderator cannot swap an existing image for someone else''s', '42501');
select tests.throws($$update public.testimonies set video_url = 'https://example.test/other' where id = 'f6000000-0000-4000-8000-00000000000a'$$,
                    'moderator cannot set a video link', '42501');
select tests.throws($$update public.testimonies set video_url = 'https://example.test/other' where id = 'f6000000-0000-4000-8000-0000000000a3'$$,
                    'moderator cannot change a video link', '42501');
select tests.eq(tests.affected($$update public.testimonies set status = 'approved' where id in ('f6000000-0000-4000-8000-00000000000a', 'f6000000-0000-4000-8000-0000000000a2', 'f6000000-0000-4000-8000-0000000000a3')$$),
                3::bigint, 'moderator still approves consented testimonies');
select tests.lives($$update public.testimonies set video_url = null where id = 'f6000000-0000-4000-8000-0000000000a3'$$,
                   'moderator may remove a video link');
reset role;

select tests.logout();
set local role anon;
select tests.ok(public.is_public_testimony_image(tests.uid('member_a')::text || '/mine.png'),
                'image in the author''s own folder on an approved testimony is public');
select tests.ok(not public.is_public_testimony_image(tests.uid('member_b')::text || '/private.png'),
                'B''s unconsented image is not public');
reset role;
-- legacy / service_role data that points at another user's folder still does not publish it
update public.testimonies set image_path = tests.uid('member_b')::text || '/private.png' where id = 'f6000000-0000-4000-8000-00000000000a';
select tests.logout();
set local role anon;
select tests.ok(not public.is_public_testimony_image(tests.uid('member_b')::text || '/private.png'),
                'an approved testimony pointing at another user''s folder does not make that file public');
select tests.eq(tests.rows($$select * from storage.objects where bucket_id = 'testimony-images' and name like '%/private.png'$$), 0::bigint,
                'anon cannot read the re-pointed private object through the storage policy');
select tests.ok((select image_path is null from public.public_testimonies where id = 'f6000000-0000-4000-8000-00000000000a'),
                'public_testimonies hides an image path outside the author''s folder');
select tests.ok((select image_path is not null from public.public_testimonies where id = 'f6000000-0000-4000-8000-0000000000a2'),
                'public_testimonies still shows the author''s own image');
reset role;

-- =============================================================== 3 + 5. newsletter
select tests.logout();
set local role anon;
select tests.throws($$insert into public.newsletter_subscribers (email) values ('audit-nl@example.test')$$,
                    'anon direct insert refused (no 23505 membership oracle)', '42501');
select public.subscribe_newsletter('audit-nl@example.test', 'Victim');
reset role;
-- (double opt-in, migration 20261220110001: the address owner confirms with the emailed link)
select tests.eq(public.confirm_newsletter((select payload ->> 'confirm_token' from public.email_outbox
                                            where template_key = 'newsletter_confirm' and recipient_email = 'audit-nl@example.test')),
                'confirmed', 'the owner confirms the sign-up');
select tests.login('member_a');
set local role authenticated;
select tests.throws($$insert into public.newsletter_subscribers (email) values ('audit-nl@example.test')$$,
                    'member direct insert refused', '42501');
reset role;
select tests.login('ministry_admin');
set local role authenticated;
select tests.lives($$insert into public.newsletter_subscribers (email, source) values ('audit-staff-added@example.test', 'admin')$$,
                   'member managers can still add a subscriber directly');
reset role;
select tests.ok((select status = 'pending' and confirmed_at is null from public.newsletter_subscribers where email = 'audit-staff-added@example.test'),
                'an address added by staff is unconfirmed until its owner confirms');

select public.unsubscribe_newsletter((select unsubscribe_token from public.newsletter_subscribers where email = 'audit-nl@example.test'));
update public.newsletter_subscribers set consent_at = now() - interval '30 days' where email = 'audit-nl@example.test';
select tests.logout();
set local role anon;
select tests.lives($$select public.subscribe_newsletter('audit-nl@example.test', 'Whoever')$$, 'anon re-subscribe call still answers success');
reset role;
select tests.login('member_b');
set local role authenticated;
select tests.lives($$select public.subscribe_newsletter('Audit-NL@example.test', 'Member B')$$, 'another member''s re-subscribe call answers success');
reset role;
select tests.ok((select status = 'unsubscribed' and consent_at < now() - interval '29 days' and user_id is null and full_name = 'Victim'
                 from public.newsletter_subscribers where email = 'audit-nl@example.test'),
                'a stranger cannot reverse an opt-out or re-stamp consent');
select tests.eq((select count(*) from public.email_outbox where template_key = 'newsletter_welcome' and recipient_email = 'audit-nl@example.test'), 1::bigint,
                'no second welcome email is queued for the opted-out address');

select tests.login('ministry_admin');
set local role authenticated;
select tests.throws($$update public.newsletter_subscribers set status = 'subscribed' where email = 'audit-nl@example.test'$$,
                    'staff cannot turn an opt-out back into a subscription', '42501');
select tests.lives($$update public.newsletter_subscribers set consent_at = now() - interval '1 year', full_name = 'Renamed' where email = 'audit-nl@example.test'$$,
                   'staff may edit other fields');
select tests.ok((select consent_at < now() - interval '29 days' and consent_at > now() - interval '31 days' from public.newsletter_subscribers where email = 'audit-nl@example.test'),
                'consent_at cannot be rewritten by clients');
reset role;

-- the verified owner of the address can re-subscribe
insert into public.newsletter_subscribers (email, status, user_id) values ('member_a@example.test', 'subscribed', null);
select public.unsubscribe_newsletter((select unsubscribe_token from public.newsletter_subscribers where email = 'member_a@example.test'));
update public.newsletter_subscribers set consent_at = now() - interval '30 days' where email = 'member_a@example.test';
select tests.login('member_a');
set local role authenticated;
select public.subscribe_newsletter('Member_A@example.test');
reset role;
select tests.ok((select status = 'subscribed' and consent_at = now() and unsubscribed_at is null and user_id = tests.uid('member_a')
                 from public.newsletter_subscribers where email = 'member_a@example.test'),
                'the signed-in, verified owner re-subscribes their own address with fresh consent');
-- but not while their email is unconfirmed
update auth.users set email_confirmed_at = null where id = tests.uid('member_b');
insert into public.newsletter_subscribers (email, status, user_id) values ('member_b@example.test', 'subscribed', null);
select public.unsubscribe_newsletter((select unsubscribe_token from public.newsletter_subscribers where email = 'member_b@example.test'));
select tests.login('member_b');
set local role authenticated;
select public.subscribe_newsletter('member_b@example.test');
reset role;
select tests.ok((select status = 'unsubscribed' from public.newsletter_subscribers where email = 'member_b@example.test'),
                'an unconfirmed account email does not count as owning the address');

-- =============================================================== 4. event registration squatting
insert into public.events (id, slug, title, event_type, status, starts_at, registration_enabled, capacity)
values ('e6000000-0000-4000-8000-000000000001', 'audit-capacity-five', 'Capacity five', 'service', 'published', now() + interval '10 days', true, 5);

select tests.logout();
set local role anon;
select tests.throws($$insert into public.event_registrations (event_id, full_name, email, attendees_count)
  values ('e6000000-0000-4000-8000-000000000001', 'Squatter', 'big@example.test', 6)$$,
  'guests may register at most 5 people', '23514');
select tests.eq(tests.affected($$insert into public.event_registrations (event_id, full_name, email, attendees_count)
  values ('e6000000-0000-4000-8000-000000000001', 'Squatter', 'member_a@example.test', 5)$$), 1::bigint,
  'anon registers member A''s address for 5 places');
select tests.eq(tests.affected($$insert into public.event_registrations (event_id, full_name, email)
  values ('e6000000-0000-4000-8000-000000000001', 'Prober', 'MEMBER_A@example.test')$$), 0::bigint,
  'a second guest registration for that address succeeds silently and stores nothing (no attendance oracle)');
select tests.throws($$select public.event_registration_resolve_conflict('e6000000-0000-4000-8000-000000000001', 'member_a@example.test')$$,
  'the conflict helper cannot be called directly as an RPC', '42501');
reset role;

select tests.login('member_b');
set local role authenticated;
select tests.eq(tests.affected($$insert into public.event_registrations (event_id, full_name, email)
  values ('e6000000-0000-4000-8000-000000000001', 'Member B', 'member_a@example.test')$$), 0::bigint,
  'another member using A''s address gets no 23505 and stores nothing');
reset role;

select tests.login('member_a');
set local role authenticated;
select tests.eq(tests.affected($$insert into public.event_registrations (event_id, full_name, email, attendees_count)
  values ('e6000000-0000-4000-8000-000000000001', 'Member A', 'member_a@example.test', 2)$$), 1::bigint,
  'the verified owner of the address registers despite the squatter');
select tests.ok((select status = 'registered' and user_id = tests.uid('member_a') from public.event_registrations
                 where event_id = 'e6000000-0000-4000-8000-000000000001'),
                'owner''s registration is theirs and holds a place (not waitlisted)');
select tests.throws($$insert into public.event_registrations (event_id, full_name, email)
  values ('e6000000-0000-4000-8000-000000000001', 'Member A', 'member_a@example.test')$$,
  'registering twice yourself is still reported as already registered', '23505');
reset role;
select tests.ok((select status = 'cancelled' and cancelled_at is not null from public.event_registrations
                 where event_id = 'e6000000-0000-4000-8000-000000000001' and full_name = 'Squatter'),
                'the squatter''s registration was cancelled');
select tests.ok((select registered_attendees = 2 from public.get_event_registration_counts('e6000000-0000-4000-8000-000000000001')),
                'the squatted places were released');

-- an unconfirmed account cannot claim an address (member_b is unconfirmed above)
select tests.logout();
set local role anon;
insert into public.event_registrations (event_id, full_name, email) values ('e6000000-0000-4000-8000-000000000001', 'Guest', 'member_b@example.test');
reset role;
select tests.login('member_b');
set local role authenticated;
select tests.eq(tests.affected($$insert into public.event_registrations (event_id, full_name, email)
  values ('e6000000-0000-4000-8000-000000000001', 'Member B', 'member_b@example.test')$$), 0::bigint,
  'an unconfirmed account email does not release a registration');
reset role;
select tests.ok((select status <> 'cancelled' from public.event_registrations
                 where event_id = 'e6000000-0000-4000-8000-000000000001' and full_name = 'Guest'), 'guest registration kept');
update auth.users set email_confirmed_at = now() where id = tests.uid('member_b');

-- staff paths unchanged
select tests.login('events_manager');
set local role authenticated;
select tests.lives($$insert into public.event_registrations (event_id, full_name, email, attendees_count)
  values ('e6000000-0000-4000-8000-000000000001', 'Group booking', 'group@example.test', 12)$$,
  'event managers can still add large registrations');
reset role;

-- =============================================================== 6. finance-forged refunds
select tests.as_service();
set local role service_role;
insert into public.donations (id, user_id, donor_email, amount_cents, frequency, status, provider, provider_payment_id)
values ('d6000000-0000-4000-8000-00000000000a', tests.uid('member_a'), 'member_a@example.test', 10000, 'once', 'pending', 'payfast', 'pf-audit-a');
update public.donations set status = 'paid' where id = 'd6000000-0000-4000-8000-00000000000a';
reset role;

select tests.login('finance_manager');
set local role authenticated;
select tests.throws($$insert into public.refund_requests (donation_id, reason, status, provider_refund_id, processed_at, requested_by, reviewed_by)
  values ('d6000000-0000-4000-8000-00000000000a', 'audit fake processed', 'processed', 'FAKE-REF-1', '2026-01-01', tests.uid('member_a'), tests.uid('super_admin'))$$,
  'finance cannot insert a refund already processed', '42501');
insert into public.refund_requests (donation_id, reason, status, provider_refund_id, processed_at, requested_by, reviewed_by, reviewed_at)
values ('d6000000-0000-4000-8000-00000000000a', 'forged people on a rejected request', 'rejected', 'FAKE-REF-2', '2026-01-01',
        tests.uid('member_b'), tests.uid('super_admin'), '2020-01-01');
select tests.ok((select requested_by = tests.uid('finance_manager') and reviewed_by = tests.uid('finance_manager') and reviewed_at = now()
                        and processed_at is null and provider_refund_id is null
                 from public.refund_requests where reason = 'forged people on a rejected request'),
                'finance insert: requester other than the donor, reviewer and gateway fields are server-set');
insert into public.refund_requests (donation_id, reason, requested_by, reviewed_by)
values ('d6000000-0000-4000-8000-00000000000a', 'donor phoned in to ask', tests.uid('member_a'), tests.uid('super_admin'));
select tests.ok((select requested_by = tests.uid('member_a') and status = 'requested' and reviewed_by is null and reviewed_at is null
                 from public.refund_requests where reason = 'donor phoned in to ask'),
                'finance may record a request on the donor''s behalf; an unreviewed request has no reviewer');
update public.refund_requests set reviewed_by = tests.uid('super_admin'), reviewed_at = '2020-01-01' where reason = 'donor phoned in to ask';
select tests.ok((select reviewed_by is null and reviewed_at is null from public.refund_requests where reason = 'donor phoned in to ask'),
                'finance cannot forge the reviewer by UPDATE either');
update public.refund_requests set status = 'approved' where reason = 'donor phoned in to ask';
select tests.ok((select reviewed_by = tests.uid('finance_manager') and reviewed_at = now() from public.refund_requests where reason = 'donor phoned in to ask'),
                'approving stamps the real reviewer');
reset role;

rollback;
