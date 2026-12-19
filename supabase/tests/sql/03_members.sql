-- Members: A and B are isolated from each other everywhere; members read their
-- own payment records but can never write them; favourites, own submissions,
-- partner record, registrations, refund + cancellation requests.
begin;

-- ---------------------------------------------------------------- fixtures (as service_role, like edge functions)
select tests.as_service();
set local role service_role;
insert into public.partners (id, user_id, full_name, email, status) values
  ('b0000000-0000-4000-8000-00000000000b', tests.uid('member_b'), 'Member B', 'member_b@example.test', 'active');
insert into public.subscriptions (id, user_id, partner_id, donor_email, amount_cents, frequency, status, provider, provider_subscription_id, next_billing_date)
values
  ('c0000000-0000-4000-8000-00000000000a', tests.uid('member_a'), null, 'member_a@example.test', 25000, 'monthly', 'active', 'payfast', 'sub-a', current_date + 20),
  ('c0000000-0000-4000-8000-00000000000b', tests.uid('member_b'), 'b0000000-0000-4000-8000-00000000000b', 'member_b@example.test', 50000, 'annual', 'active', 'payfast', 'sub-b', current_date + 200);
insert into public.subscription_provider_tokens (subscription_id, provider, token)
values ('c0000000-0000-4000-8000-00000000000a', 'payfast', 'SECRET-TOKEN-A');
insert into public.donations (id, user_id, donor_email, amount_cents, frequency, status, provider, provider_payment_id, partnership_category_id)
values
  ('d0000000-0000-4000-8000-00000000000a', tests.uid('member_a'), 'member_a@example.test', 10000, 'once', 'pending', 'payfast', 'pf-a1',
   (select id from public.partnership_categories where slug = 'prayer')),
  ('d0000000-0000-4000-8000-00000000000b', tests.uid('member_b'), 'member_b@example.test', 50000, 'annual', 'pending', 'payfast', 'pf-b1', null);
-- webhook-style confirmation
update public.donations set status = 'paid', provider_status = 'COMPLETE' where id in ('d0000000-0000-4000-8000-00000000000a', 'd0000000-0000-4000-8000-00000000000b');
insert into public.payment_events (provider, event_id, event_type, donation_id, payload, signature_verified)
values ('payfast', 'itn-1', 'payment.complete', 'd0000000-0000-4000-8000-00000000000a', '{"x":1}', true);
reset role;

select tests.ok((select receipt_number ~ '^JRTV-[0-9]{4}-[0-9]{6}$' and paid_at is not null
                 from public.donations where id = 'd0000000-0000-4000-8000-00000000000a'), 'paid donation gets a server-side receipt number + paid_at');
select tests.ok((select count(distinct receipt_number) = 2 from public.donations
                 where id in ('d0000000-0000-4000-8000-00000000000a', 'd0000000-0000-4000-8000-00000000000b')), 'receipt numbers are unique');

-- a member testimony / prayer / registration for B (as B)
select tests.login('member_b');
set local role authenticated;
insert into public.prayer_requests (request, privacy_consent) values ('B private prayer', true);
insert into public.testimonies (submitter_name, body, consent_to_publish) values ('Member B', 'B testimony body long enough.', true);
insert into public.event_registrations (event_id, full_name, email) values ('00000000-0000-4000-a000-000000000301', 'Member B', 'member_b@example.test');
insert into public.video_favourites (video_id) values ('00000000-0000-4000-a000-000000000202');
reset role;

-- ---------------------------------------------------------------- member A
select tests.login('member_a');
set local role authenticated;

-- own submissions are readable back (signed-in members MAY use .select())
with x as (insert into public.prayer_requests (request, privacy_consent, status, is_confidential)
           values ('A prayer, please', true, 'praying', true) returning *)
select tests.ok((select status = 'pending' and user_id = tests.uid('member_a') from x),
                'member A inserts prayer and reads it back; user_id forced, status forced pending');
select tests.eq(tests.rows('select * from public.prayer_requests'), 1::bigint, 'member A sees only own prayer request (not B)');
select tests.lives($$insert into public.testimonies (submitter_name, body, consent_to_publish, name_display)
                     values ('Alice Tester', 'My testimony is long enough to pass.', true, 'first_name_only')$$, 'member A submits testimony');
select tests.eq(tests.rows('select * from public.testimonies'), 1::bigint, 'member A sees only own testimony');
select tests.eq(tests.affected($$update public.testimonies set title = 'Edited while pending', status = 'approved', is_featured = true$$), 1::bigint,
                'member A can edit own pending testimony');
select tests.ok((select status = 'pending' and not is_featured and title = 'Edited while pending' from public.testimonies), 'member edit cannot approve/feature own testimony');
select tests.lives($$insert into public.testimonies (submitter_name, body, image_path)
                     values ('Alice Tester', 'A testimony with my own image attached.', tests.uid('member_a')::text || '/pic.jpg')$$,
                   'member may attach an image from own upload folder');
select tests.throws($$insert into public.testimonies (submitter_name, body, image_path)
                     values ('Alice Tester', 'A testimony with someone else''s image.', tests.uid('member_b')::text || '/pic.jpg')$$,
                    'member cannot attach an image from another user''s folder', '42501');

-- favourites
select tests.lives($$insert into public.video_favourites (video_id) values ('00000000-0000-4000-a000-000000000201')$$, 'member A saves a favourite');
select tests.throws($$insert into public.video_favourites (video_id) values ('00000000-0000-4000-a000-000000000201')$$, 'duplicate favourite rejected', '23505');
select tests.throws($$insert into public.video_favourites (user_id, video_id) values (tests.uid('member_b'), '00000000-0000-4000-a000-000000000203')$$,
                    'member A cannot add a favourite for member B', '42501');
select tests.eq(tests.rows('select * from public.video_favourites'), 1::bigint, 'member A sees only own favourites');
select tests.eq(tests.affected($$delete from public.video_favourites where video_id = '00000000-0000-4000-a000-000000000202'$$), 0::bigint,
                'member A cannot delete member B favourite');
select tests.eq(tests.affected($$delete from public.video_favourites where video_id = '00000000-0000-4000-a000-000000000201'$$), 1::bigint,
                'member A removes own favourite');

-- registrations: own only; may cancel but not alter
select tests.lives($$insert into public.event_registrations (event_id, full_name, email, user_id)
                     values ('00000000-0000-4000-a000-000000000302', 'Alice', 'member_a@example.test', tests.uid('member_b'))$$,
                   'member A registers for an event (user_id smuggling ignored)');
select tests.eq(tests.rows('select * from public.event_registrations'), 1::bigint, 'member A sees only own registration');
select tests.ok((select user_id = tests.uid('member_a') from public.event_registrations), 'registration user_id forced to auth.uid()');
select tests.throws($$update public.event_registrations set status = 'attended'$$, 'member cannot mark own registration attended', '42501');
update public.event_registrations set status = 'cancelled', attendees_count = 9, email = 'x@example.test';
select tests.ok((select status = 'cancelled' and cancelled_at is not null and attendees_count = 1 and email = 'member_a@example.test'
                 from public.event_registrations), 'member cancels registration; other columns frozen');
select tests.eq(tests.affected($$update public.event_registrations set status = 'cancelled' where email = 'member_b@example.test'$$), 0::bigint,
                'member A cannot cancel member B registration');

-- payment records: read own, never write
select tests.eq(tests.rows('select * from public.donations'), 1::bigint, 'member A sees only own donation');
select tests.eq(tests.rows('select * from public.subscriptions'), 1::bigint, 'member A sees only own subscription');
select tests.throws('select * from public.subscription_provider_tokens', 'member cannot read provider tokens', '42501');
select tests.eq(tests.rows('select * from public.payment_events'), 0::bigint, 'member sees no payment events');
select tests.throws($$insert into public.donations (user_id, amount_cents, provider, status) values (tests.uid('member_a'), 100, 'manual', 'paid')$$,
                    'member cannot insert donations', '42501');
select tests.throws($$update public.donations set status = 'refunded'$$, 'member cannot update donation status', '42501');
select tests.throws($$delete from public.donations$$, 'member cannot delete donations', '42501');
select tests.throws($$update public.subscriptions set status = 'cancelled'$$, 'member cannot update subscriptions directly', '42501');
select tests.throws($$insert into public.payment_events (provider, event_id) values ('payfast', 'forged')$$, 'member cannot forge payment events', '42501');

-- subscription cancellation request (RPC)
select tests.ok(public.request_subscription_cancellation('c0000000-0000-4000-8000-00000000000a', 'budget') is not null,
                'member A requests cancellation of own subscription');
select tests.ok((select cancel_requested_at is not null and status = 'active' from public.subscriptions), 'cancellation flagged; status unchanged until gateway confirms');
select tests.throws($$select public.request_subscription_cancellation('c0000000-0000-4000-8000-00000000000b')$$,
                    'member A cannot cancel member B subscription', 'P0002');

-- refund requests
select tests.lives($$insert into public.refund_requests (donation_id, reason, status, reviewed_by)
                     values ('d0000000-0000-4000-8000-00000000000a', 'Gave twice by mistake', 'approved', tests.uid('member_a'))$$,
                   'member A requests a refund for own paid donation');
select tests.ok((select status = 'requested' and reviewed_by is null and requested_by = tests.uid('member_a') from public.refund_requests),
                'refund request forced to requested');
select tests.throws($$insert into public.refund_requests (donation_id, reason) values ('d0000000-0000-4000-8000-00000000000b', 'Not mine at all')$$,
                    'member A cannot request refund of member B donation', '42501');
select tests.eq(tests.affected($$update public.refund_requests set status = 'approved'$$), 0::bigint, 'member cannot approve own refund (RLS: 0 rows)');

-- partner record: create own, edit preferences, not status
select tests.lives($$insert into public.partners (full_name, email, status, display_preference, partnership_category_id)
                     values ('Alice Tester', 'Member_A@Example.test', 'paused', 'public_name', (select id from public.partnership_categories where slug = 'prayer'))$$,
                   'member A becomes a partner');
select tests.ok((select status = 'active' and user_id = tests.uid('member_a') and email = 'member_a@example.test' from public.partners),
                'partner record forced active + own user_id');
select tests.eq(tests.rows('select * from public.partners'), 1::bigint, 'member A sees only own partner record');
update public.partners set status = 'inactive', receive_updates = true;
select tests.ok((select status = 'active' and receive_updates from public.partners), 'partner can change preferences but not status');
select tests.throws($$insert into public.partners (user_id, full_name, email) values (tests.uid('member_b'), 'X', 'x@example.test')$$,
                    'member A cannot create a partner record for member B (user_id forced to self -> already a partner)', '23505');

-- announcements / resources by audience (A is now an active partner)
select tests.eq(tests.rows($$select * from public.announcements where audience = 'members'$$), 1::bigint, 'member sees member announcements');
select tests.eq(tests.affected($$update public.announcements set title = 'x'$$), 0::bigint, 'member cannot edit announcements');

-- roles: no self-escalation
select tests.throws($$insert into public.user_roles (user_id, role) values (tests.uid('member_a'), 'super_admin')$$, 'member cannot grant self super_admin', '42501');
select tests.eq(tests.rows('select * from public.user_roles'), 0::bigint, 'member sees no roles (has none)');
select tests.eq(cardinality(public.get_my_roles()), 0, 'get_my_roles empty for member');
select tests.ok(not public.is_staff(), 'is_staff false for member');

-- other private areas
select tests.eq(tests.rows('select * from public.newsletter_subscribers'), 0::bigint, 'member sees no newsletter subscribers');
select tests.eq(tests.rows('select * from public.contact_submissions'), 0::bigint, 'member sees no contact submissions');
select tests.eq(tests.rows('select * from public.audit_log'), 0::bigint, 'member sees no audit log');
select tests.throws('select * from public.email_outbox', 'member cannot read email outbox', '42501');
select tests.eq(tests.rows('select * from public.prayer_request_notes'), 0::bigint, 'member sees no prayer notes');

-- stats RPCs reject non-staff
select tests.throws($$select * from public.get_admin_overview()$$, 'get_admin_overview rejects member', '42501');
select tests.throws($$select * from public.get_finance_summary()$$, 'get_finance_summary rejects member', '42501');
select tests.throws($$select * from public.get_partner_stats()$$, 'get_partner_stats rejects member', '42501');
select tests.throws($$select * from public.get_contributions_by_category()$$, 'get_contributions_by_category rejects member', '42501');

-- content writes
select tests.throws($$insert into public.videos (slug, title) values ('mine', 'Mine')$$, 'member cannot insert videos', '42501');
select tests.eq(tests.affected($$update public.site_content set value = '{}'::jsonb$$), 0::bigint, 'member cannot update site content');
select tests.eq(tests.affected($$update public.events set title = 'x'$$), 0::bigint, 'member cannot update events');
reset role;

-- ---------------------------------------------------------------- member B
select tests.login('member_b');
set local role authenticated;
select tests.eq(tests.rows('select * from public.prayer_requests'), 1::bigint, 'member B sees only own prayer request');
select tests.ok((select request = 'B private prayer' from public.prayer_requests), 'member B prayer is B''s');
select tests.eq(tests.rows('select * from public.testimonies'), 1::bigint, 'member B sees only own testimony');
select tests.eq(tests.rows('select * from public.donations'), 1::bigint, 'member B sees only own donation');
select tests.eq(tests.rows('select * from public.subscriptions'), 1::bigint, 'member B sees only own subscription');
select tests.eq(tests.rows('select * from public.refund_requests'), 0::bigint, 'member B cannot see member A refund request');
select tests.eq(tests.rows('select * from public.partners'), 1::bigint, 'member B sees only own partner record');
select tests.eq(tests.rows('select * from public.video_favourites'), 1::bigint, 'member B sees only own favourite');
select tests.eq(tests.rows('select * from public.event_registrations'), 1::bigint, 'member B sees only own registration');
select tests.eq(tests.rows($$select * from public.announcements where audience = 'partners'$$), 0::bigint, 'no partner announcements exist yet');
-- B can withdraw own prayer request
select tests.eq(tests.affected($$delete from public.prayer_requests$$), 1::bigint, 'member B can delete (withdraw) own prayer request');
reset role;

-- partners-only content
insert into public.announcements (title, audience, is_published, published_at) values ('Partners only', 'partners', true, now());
select tests.login('member_b');
set local role authenticated;
select tests.eq(tests.rows($$select * from public.announcements where audience = 'partners'$$), 1::bigint, 'active partner B sees partner announcements');
reset role;
update public.partners set status = 'inactive' where user_id = tests.uid('member_b');
select tests.login('member_b');
set local role authenticated;
select tests.eq(tests.rows($$select * from public.announcements where audience = 'partners'$$), 0::bigint, 'inactive partner loses partner announcements');
reset role;

-- ---------------------------------------------------------------- donation lifecycle guard (service_role)
select tests.as_service();
set local role service_role;
select tests.throws($$update public.donations set status = 'pending' where id = 'd0000000-0000-4000-8000-00000000000a'$$,
                    'paid -> pending transition rejected even for service_role', '23514');
select tests.throws($$insert into public.donations (amount_cents, provider, status) values (100, 'manual', 'refunded')$$,
                    'donation cannot be created refunded', '23514');
select tests.throws($$insert into public.donations (amount_cents, provider, provider_payment_id) values (100, 'payfast', 'pf-a1')$$,
                    'duplicate provider payment id rejected', '23505');
select tests.throws($$insert into public.payment_events (provider, event_id) values ('payfast', 'itn-1')$$,
                    'duplicate webhook event rejected (idempotency)', '23505');
select tests.lives($$insert into public.payment_events (provider, event_id) values ('payfast', 'itn-1') on conflict (provider, event_id) do nothing$$,
                   'webhook replay with ON CONFLICT DO NOTHING is a no-op');
select tests.lives($$update public.refund_requests set status = 'processed'$$, 'service_role marks refund processed');
select tests.ok((select processed_at is not null from public.refund_requests), 'processed_at stamped');
update public.donations set status = 'refunded' where id = 'd0000000-0000-4000-8000-00000000000a';
select tests.ok((select refunded_amount_cents = amount_cents and refunded_at is not null and receipt_number is not null
                 from public.donations where id = 'd0000000-0000-4000-8000-00000000000a'), 'refund keeps receipt, records full refunded amount');
select tests.throws($$update public.donations set amount_cents = 1, refunded_amount_cents = 5 where id = 'd0000000-0000-4000-8000-00000000000b'$$,
                    'refunded amount cannot exceed amount', '23514');
select tests.lives($$select * from public.claim_email_batch(5)$$, 'service_role can claim email batch');
select tests.ok(public.enqueue_email('donation_receipt', 'member_a@example.test', null, '{}'::jsonb, 'donations', 'd0000000-0000-4000-8000-00000000000a', 'receipt:a') is not null,
                'service_role can enqueue emails (edge functions: donation emails)');
reset role;

select tests.ok((select count(*) = 1 from public.email_outbox where status = 'pending' and template_key = 'donation_receipt'), 'enqueued email pending');
do $$
declare _id uuid;
begin
  select id into _id from public.email_outbox where dedupe_key = 'receipt:a';
  update public.email_outbox set status = 'sending', attempts = 1 where id = _id;
  perform public.mark_email_failed(_id, 'smtp 451');
  perform tests.ok((select status = 'pending' and scheduled_at > now() and last_error = 'smtp 451' from public.email_outbox where id = _id),
                   'mark_email_failed reschedules with backoff');
  update public.email_outbox set attempts = 5 where id = _id;
  perform public.mark_email_failed(_id, 'smtp 550');
  perform tests.ok((select status = 'failed' from public.email_outbox where id = _id), 'mark_email_failed gives up after max_attempts');
  perform public.mark_email_sent(_id, 'msg-1');
  perform tests.ok((select status = 'sent' and sent_at is not null from public.email_outbox where id = _id), 'mark_email_sent');
end $$;

rollback;
