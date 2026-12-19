-- Payments operations (migration 20261220100000_payments_ops.sql, docs/PAYMENTS.md §6.2, §6.3, §14):
-- abandoned gifts, alerts for payment notifications that need attention, linking guest gifts to an
-- account once its email is confirmed, and the 'abandoned' filter of the finance totals.
begin;

-- =============================================================== 0. nobody but service_role may call these
select tests.logout();
set local role anon;
select tests.throws($$select public.expire_abandoned_gifts()$$, 'anon cannot expire gifts', '42501');
select tests.throws($$select public.queue_payment_attention_alerts()$$, 'anon cannot queue payment alerts', '42501');
select tests.throws($$select public.link_guest_gifts(tests.uid('member_a'))$$, 'anon cannot link guest gifts', '42501');
reset role;
select tests.login('member_a');
set local role authenticated;
select tests.throws($$select public.expire_abandoned_gifts()$$, 'a member cannot expire gifts', '42501');
select tests.throws($$select public.link_guest_gifts(tests.uid('member_a'))$$, 'a member cannot link guest gifts to themselves', '42501');
select tests.throws($$select public.link_guest_gifts(tests.uid('member_b'))$$, 'a member cannot link guest gifts to someone else', '42501');
reset role;
select tests.login('finance_manager');
set local role authenticated;
select tests.throws($$select public.expire_abandoned_gifts()$$, 'finance staff cannot expire gifts from the browser', '42501');
select tests.throws($$select public.queue_payment_attention_alerts()$$, 'finance staff cannot queue payment alerts from the browser', '42501');
select tests.throws($$update public.payment_events set handled_at = now()$$, 'finance staff cannot mark a notification handled from the browser', '42501');
reset role;

-- =============================================================== 1. abandoned gifts
select tests.as_service();
set local role service_role;
insert into public.subscriptions (id, donor_email, amount_cents, frequency, status, provider, created_at) values
  ('c1000000-0000-4000-8000-000000000001', 'ops-old-sub@example.test',   10000, 'monthly', 'pending', 'payfast', now() - interval '9 days'),
  ('c1000000-0000-4000-8000-000000000002', 'ops-fresh-sub@example.test', 10000, 'monthly', 'pending', 'payfast', now() - interval '2 days'),
  ('c1000000-0000-4000-8000-000000000003', 'ops-paid-sub@example.test',  10000, 'monthly', 'pending', 'payfast', now() - interval '9 days'),
  ('c1000000-0000-4000-8000-000000000004', 'ops-failed-sub@example.test', 10000, 'annual', 'pending', 'payfast', now() - interval '9 days'),
  ('c1000000-0000-4000-8000-000000000005', 'ops-active-sub@example.test', 10000, 'monthly', 'active', 'payfast', now() - interval '90 days');
insert into public.donations (id, donor_email, amount_cents, frequency, status, provider, subscription_id, created_at) values
  ('d1000000-0000-4000-8000-000000000001', 'ops-old@example.test',        5000, 'once',    'pending', 'payfast', null, now() - interval '8 days'),
  ('d1000000-0000-4000-8000-000000000002', 'ops-fresh@example.test',      5000, 'once',    'pending', 'payfast', null, now() - interval '6 days'),
  ('d1000000-0000-4000-8000-000000000003', 'ops-old-sub@example.test',   10000, 'monthly', 'pending', 'payfast', 'c1000000-0000-4000-8000-000000000001', now() - interval '9 days'),
  ('d1000000-0000-4000-8000-000000000004', 'ops-fresh-sub@example.test', 10000, 'monthly', 'pending', 'payfast', 'c1000000-0000-4000-8000-000000000002', now() - interval '2 days'),
  ('d1000000-0000-4000-8000-000000000005', 'ops-event@example.test',      7000, 'once',    'pending', 'payfast', null, now() - interval '30 days'),
  ('d1000000-0000-4000-8000-000000000006', 'ops-event2@example.test',     7000, 'once',    'pending', 'payfast', null, now() - interval '30 days'),
  ('d1000000-0000-4000-8000-000000000007', 'ops-failed-sub@example.test',10000, 'annual',  'failed',  'payfast', 'c1000000-0000-4000-8000-000000000004', now() - interval '9 days'),
  ('d1000000-0000-4000-8000-000000000008', 'ops-failed@example.test',     5000, 'once',    'failed',  'payfast', null, now() - interval '9 days'),
  ('d1000000-0000-4000-8000-000000000009', 'ops-paid-sub@example.test',  10000, 'monthly', 'pending', 'payfast', 'c1000000-0000-4000-8000-000000000003', now() - interval '9 days'),
  ('d1000000-0000-4000-8000-00000000000a', 'ops-handled@example.test',    7000, 'once',    'pending', 'payfast', null, now() - interval '30 days');
update public.donations set status = 'paid' where id = 'd1000000-0000-4000-8000-000000000009';
-- A notification that still needs a person blocks expiry of its gift, by link or by merchant reference.
insert into public.payment_events (id, provider, event_id, donation_id, payload, signature_verified, processing_error, received_at) values
  ('e1000000-0000-4000-8000-000000000001', 'payfast', 'pf:ops-1:COMPLETE', 'd1000000-0000-4000-8000-000000000005', '{}', true,
   'amount_mismatch: expected 7000 cents, gateway reported 100', now() - interval '29 days'),
  ('e1000000-0000-4000-8000-000000000002', 'payfast', 'pf:ops-2:COMPLETE', null,
   '{"m_payment_id":"d1000000-0000-4000-8000-000000000006"}', true, 'not_confirmed: gateway did not confirm', now() - interval '29 days'),
  ('e1000000-0000-4000-8000-000000000003', 'payfast', 'pf:ops-3:COMPLETE', 'd1000000-0000-4000-8000-00000000000a', '{}', true,
   'amount_mismatch: expected 7000 cents, gateway reported 100', now() - interval '29 days');
update public.payment_events set handled_at = now(), handled_note = 'Refunded at the gateway' where id = 'e1000000-0000-4000-8000-000000000003';

select tests.throws($$select public.expire_abandoned_gifts(interval '5 minutes')$$, 'a period under an hour is refused', '22023');
select tests.eq(public.expire_abandoned_gifts(), '{"donations": 3, "subscriptions": 2}'::jsonb,
                'default period (7 days): 3 donations and 2 never-started subscriptions expired');
reset role;

select tests.ok((select status = 'cancelled' and abandoned_at is not null from public.donations where id = 'd1000000-0000-4000-8000-000000000001'),
                'a pending gift older than the period is cancelled and stamped abandoned_at (kept, not deleted)');
select tests.ok((select status = 'pending' and abandoned_at is null from public.donations where id = 'd1000000-0000-4000-8000-000000000002'),
                'a pending gift younger than the period is left alone');
select tests.ok((select status = 'cancelled' and abandoned_at is not null from public.donations where id = 'd1000000-0000-4000-8000-000000000003'),
                'the first charge of an unpaid recurring gift is expired');
select tests.ok((select status = 'cancelled' and abandoned_at is not null and cancel_requested_at is null and started_at is null
                 from public.subscriptions where id = 'c1000000-0000-4000-8000-000000000001'),
                'its never-started subscription is expired too, without a cancellation request');
select tests.ok((select status = 'pending' from public.subscriptions where id = 'c1000000-0000-4000-8000-000000000002'),
                'a recent pending subscription is left alone');
select tests.ok((select status = 'pending' from public.subscriptions where id = 'c1000000-0000-4000-8000-000000000003'),
                'a pending subscription with a paid charge is never expired');
select tests.ok((select status = 'cancelled' and abandoned_at is not null from public.subscriptions where id = 'c1000000-0000-4000-8000-000000000004'),
                'a pending subscription whose only charge failed is expired');
select tests.ok((select status = 'active' and abandoned_at is null from public.subscriptions where id = 'c1000000-0000-4000-8000-000000000005'),
                'an active subscription is never touched');
select tests.ok((select status = 'failed' and abandoned_at is null from public.donations where id = 'd1000000-0000-4000-8000-000000000008'),
                'a failed gift is not an abandoned gift');
select tests.ok((select status = 'pending' from public.donations where id = 'd1000000-0000-4000-8000-000000000005'),
                'a gift with an unprocessed notification linked to it is not expired');
select tests.ok((select status = 'pending' from public.donations where id = 'd1000000-0000-4000-8000-000000000006'),
                'a gift named by the merchant reference of an unprocessed notification is not expired');
select tests.ok((select status = 'cancelled' and abandoned_at is not null from public.donations where id = 'd1000000-0000-4000-8000-00000000000a'),
                'once finance has marked that notification handled, the gift can be expired');
select tests.ok((select receipt_number is null and paid_at is null from public.donations where id = 'd1000000-0000-4000-8000-000000000001'),
                'an expired gift has no receipt and no payment date');

set local role service_role;
select tests.eq(public.expire_abandoned_gifts(), '{"donations": 0, "subscriptions": 0}'::jsonb, 'running it again changes nothing');
select tests.eq(public.expire_abandoned_gifts(interval '5 days', 1), '{"donations": 1, "subscriptions": 0}'::jsonb,
                'the period is configurable (5 days reaches the 6-day-old gift) and the batch size is honoured');
reset role;

-- A late, genuine notification can still mark an abandoned gift paid; nothing else can leave "cancelled".
select tests.throws($$update public.donations set status = 'failed' where id = 'd1000000-0000-4000-8000-000000000001'$$,
                    'an abandoned gift cannot become failed', '23514');
select tests.throws($$update public.donations set status = 'pending' where id = 'd1000000-0000-4000-8000-000000000001'$$,
                    'an abandoned gift cannot go back to pending', '23514');
select tests.throws($$update public.donations set abandoned_at = now() where id = 'd1000000-0000-4000-8000-000000000008'$$,
                    'abandoned_at cannot be stamped on a gift that is not being expired', '23514');
select tests.lives($$update public.donations set status = 'paid', provider_payment_id = 'pf-ops-late' where id = 'd1000000-0000-4000-8000-000000000001'$$,
                   'an abandoned gift can still be marked paid (late notification)');
select tests.ok((select status = 'paid' and receipt_number ~ '^JRTV-[0-9]{4}-[0-9]{6}$' and paid_at is not null and abandoned_at is not null
                 from public.donations where id = 'd1000000-0000-4000-8000-000000000001'),
                'it then gets a receipt number and payment date; abandoned_at stays as history');
update public.donations set abandoned_at = null where id = 'd1000000-0000-4000-8000-000000000001';
select tests.ok((select abandoned_at is not null from public.donations where id = 'd1000000-0000-4000-8000-000000000001'), 'abandoned_at cannot be cleared');
-- a gift cancelled in the ordinary way stays terminal
insert into public.donations (id, donor_email, amount_cents, status, provider) values
  ('d1000000-0000-4000-8000-00000000000b', 'ops-cancelled@example.test', 5000, 'pending', 'payfast');
update public.donations set status = 'cancelled' where id = 'd1000000-0000-4000-8000-00000000000b';
select tests.throws($$update public.donations set status = 'paid' where id = 'd1000000-0000-4000-8000-00000000000b'$$,
                    'a gift cancelled without abandoned_at stays terminal', '23514');
select tests.throws($$insert into public.donations (donor_email, amount_cents, status, provider) values ('x@example.test', 100, 'cancelled', 'payfast')$$,
                    'a donation still cannot be inserted as cancelled', '23514');

-- finance totals: 'abandoned' is a filter value; abandoned gifts never add to an amount
select tests.login('finance_manager');
set local role authenticated;
select tests.eq((select sum(matching_count) from public.admin_donation_totals(p_status => 'abandoned', p_search => 'ops-')), 3::numeric,
                'admin_donation_totals: abandoned = cancelled rows with abandoned_at (the late-paid one no longer counts)');
select tests.eq((select coalesce(sum(received_gross_cents), 0) from public.admin_donation_totals(p_status => 'abandoned', p_search => 'ops-')), 0::numeric,
                'abandoned gifts add nothing to received money');
select tests.eq((select sum(matching_count) from public.admin_subscription_totals(p_status => 'abandoned', p_search => 'ops-')), 2::numeric,
                'admin_subscription_totals: abandoned subscriptions');
select tests.throws($$select * from public.admin_donation_totals(p_status => 'nonsense')$$, 'unknown donation status still refused', '22023');
select tests.eq(tests.rows($$select 1 from public.donations where abandoned_at is not null and donor_email like 'ops-%'$$), 4::bigint,
                'finance staff can read abandoned_at');
reset role;
select tests.login('member_a');
set local role authenticated;
select tests.throws($$select * from public.admin_donation_totals(p_status => 'abandoned')$$, 'members cannot call the finance totals', '42501');
reset role;

-- =============================================================== 2. alerts for notifications needing attention
delete from public.email_outbox where template_key = 'payment_needs_attention';
update public.payment_events set attention_notified_at = now() where attention_notified_at is null and event_id not like 'pf:ops-%' and event_id not like 'rejected:ops%';
select tests.as_service();
set local role service_role;
insert into public.payment_events (id, provider, event_id, payload, signature_verified, processing_error, received_at, processed_at) values
  -- given up: signed rejection
  ('e1000000-0000-4000-8000-000000000011', 'payfast', 'rejected:ops:source', '{}', true, 'source: caller is not a PayFast address', now() - interval '1 hour', null),
  -- given up: retried for longer than the period
  ('e1000000-0000-4000-8000-000000000012', 'payfast', 'pf:ops-12:COMPLETE', '{}', true, 'processing_failed: database error', now() - interval '8 days', null),
  -- given up: processed with a warning
  ('e1000000-0000-4000-8000-000000000013', 'payfast', 'pf:ops-13:COMPLETE', '{}', true, 'paid after cancellation was requested; gateway cancel failed: 500', now() - interval '1 hour', now()),
  -- NOT given up: still being retried
  ('e1000000-0000-4000-8000-000000000014', 'payfast', 'pf:ops-14:COMPLETE', '{}', true, 'processing_failed: database error', now() - interval '1 day', null),
  ('e1000000-0000-4000-8000-000000000015', 'payfast', 'pf:ops-15:COMPLETE', '{}', true, null, now() - interval '1 minute', null),
  -- NOT an alert: processed normally
  ('e1000000-0000-4000-8000-000000000016', 'payfast', 'pf:ops-16:COMPLETE', '{}', true, null, now() - interval '1 day', now()),
  -- NOT an alert: unsigned legacy row
  ('e1000000-0000-4000-8000-000000000017', 'payfast', 'rejected:ops:legacy', '{}', false, 'signature: missing', now() - interval '1 day', null);

select tests.throws($$select public.queue_payment_attention_alerts(interval '1 minute')$$, 'a give-up period under an hour is refused', '22023');
select tests.eq(public.queue_payment_attention_alerts(), '{"events": 5, "emails": 2}'::jsonb,
                'five notifications given up on: one digest email each for the finance manager and the super admin');
reset role;

select tests.eq((select array_agg(recipient_email order by recipient_email) from public.email_outbox where template_key = 'payment_needs_attention'),
                array['finance_manager@example.test', 'super_admin@example.test'],
                'alert recipients are exactly the finance roles (no ministry admin, no member)');
select tests.ok((select (payload ->> 'count')::int = 5 and jsonb_array_length(payload -> 'events') = 5
                        and status = 'pending' and related_table = 'payment_events'
                 from public.email_outbox where template_key = 'payment_needs_attention' and recipient_email = 'finance_manager@example.test'),
                'the digest lists the five notifications');
select tests.eq((select array_agg(e ->> 'event_id' order by e ->> 'event_id')
                   from public.email_outbox o, jsonb_array_elements(o.payload -> 'events') e
                  where o.template_key = 'payment_needs_attention' and o.recipient_email = 'finance_manager@example.test'),
                array['pf:ops-12:COMPLETE', 'pf:ops-13:COMPLETE', 'pf:ops-1:COMPLETE', 'pf:ops-2:COMPLETE', 'rejected:ops:source'],
                'deterministic failures, timed-out retries, signed rejections and processed-with-warning; not in-flight, handled, processed or unsigned ones');
select tests.eq((select count(*) from public.payment_events where attention_notified_at is not null and (event_id like 'pf:ops-%' or event_id like 'rejected:ops%')),
                5::bigint, 'each announced notification is stamped');
select tests.ok((select attention_notified_at is null from public.payment_events where id = 'e1000000-0000-4000-8000-000000000003'),
                'a notification finance already handled is not announced');
select tests.ok(not exists (select 1 from public.email_outbox where template_key = 'payment_needs_attention' and payload::text ~* 'example\.test|m_payment_id|token'),
                'the alert carries no giver details and no payload fields');

set local role service_role;
select tests.eq(public.queue_payment_attention_alerts(), '{"events": 0, "emails": 0}'::jsonb, 'running it again sends nothing: once per notification');
reset role;
select tests.eq((select count(*) from public.email_outbox where template_key = 'payment_needs_attention'), 2::bigint, 'still two emails');

-- a newly failed notification produces a new alert that lists only the new one
insert into public.payment_events (id, provider, event_id, payload, signature_verified, processing_error) values
  ('e1000000-0000-4000-8000-000000000018', 'payfast', 'pf:ops-18:COMPLETE', '{}', true, 'unknown_reference: no donation with this merchant reference');
set local role service_role;
select tests.eq(public.queue_payment_attention_alerts(), '{"events": 1, "emails": 2}'::jsonb, 'a new failure is announced on its own');
reset role;

-- with no finance user to tell, nothing is stamped (the alert is sent once someone holds the role)
insert into public.payment_events (id, provider, event_id, payload, signature_verified, processing_error) values
  ('e1000000-0000-4000-8000-000000000019', 'payfast', 'pf:ops-19:COMPLETE', '{}', true, 'unknown_reference: no donation with this merchant reference');
create temporary table _ops_roles on commit drop as select * from public.user_roles where role in ('finance_manager', 'super_admin');
alter table public.user_roles disable trigger user;
delete from public.user_roles where role in ('finance_manager', 'super_admin');
set local role service_role;
select tests.eq(public.queue_payment_attention_alerts(), '{"events": 0, "emails": 0, "waiting": 1}'::jsonb, 'no finance user: nothing sent, nothing stamped');
reset role;
select tests.ok((select attention_notified_at is null from public.payment_events where id = 'e1000000-0000-4000-8000-000000000019'), 'the notification stays unannounced');
insert into public.user_roles select * from _ops_roles;
alter table public.user_roles enable trigger user;

-- =============================================================== 3. guest gifts are linked once the email is confirmed
select tests.as_service();
set local role service_role;
insert into public.partners (id, user_id, full_name, email) values
  ('b1000000-0000-4000-8000-000000000001', null, 'Guest Giver', 'ops.guest@example.test'),
  ('b1000000-0000-4000-8000-000000000002', null, 'Someone Else', 'ops.other@example.test');
insert into public.subscriptions (id, donor_email, partner_id, amount_cents, frequency, status, provider) values
  ('c1000000-0000-4000-8000-000000000021', 'ops.guest@example.test', 'b1000000-0000-4000-8000-000000000001', 15000, 'monthly', 'active', 'payfast'),
  ('c1000000-0000-4000-8000-000000000022', 'ops.other@example.test', 'b1000000-0000-4000-8000-000000000002', 15000, 'monthly', 'active', 'payfast');
insert into public.donations (id, donor_email, partner_id, subscription_id, amount_cents, frequency, status, provider) values
  ('d1000000-0000-4000-8000-000000000021', 'ops.guest@example.test', 'b1000000-0000-4000-8000-000000000001', null, 5000, 'once', 'paid', 'payfast'),
  ('d1000000-0000-4000-8000-000000000022', 'Ops.Guest@Example.test', 'b1000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000021', 15000, 'monthly', 'paid', 'payfast'),
  ('d1000000-0000-4000-8000-000000000023', 'ops.guest@example.test', null, null, 2000, 'once', 'pending', 'payfast'),
  ('d1000000-0000-4000-8000-000000000024', 'ops.other@example.test', 'b1000000-0000-4000-8000-000000000002', 'c1000000-0000-4000-8000-000000000022', 15000, 'monthly', 'paid', 'payfast');
reset role;

-- sign-up (unconfirmed): nothing is linked
insert into auth.users (id, email) values ('44444444-4444-4444-8444-444444444444', 'Ops.Guest@Example.test');
select tests.eq((select count(*) from public.donations where user_id = '44444444-4444-4444-8444-444444444444'), 0::bigint,
                'signing up with a giver''s address links nothing while the address is unconfirmed');
set local role service_role;
select tests.eq(public.link_guest_gifts('44444444-4444-4444-8444-444444444444'), '{"donations": 0, "subscriptions": 0, "partner_linked": false}'::jsonb,
                'calling the function for an unconfirmed account links nothing either');
select tests.eq(public.link_guest_gifts('99999999-9999-4999-8999-999999999999'), '{"donations": 0, "subscriptions": 0, "partner_linked": false}'::jsonb,
                'an unknown account links nothing');
reset role;
select tests.eq((select count(*) from public.donations where user_id is not null and donor_email ilike 'ops.guest@example.test'), 0::bigint, 'still unlinked');

-- the member cannot link by writing the rows either
select set_config('request.jwt.claims', json_build_object('sub', '44444444-4444-4444-8444-444444444444', 'role', 'authenticated')::text, true);
set local role authenticated;
select tests.throws($$update public.donations set user_id = auth.uid() where donor_email ilike 'ops.guest@example.test'$$,
                    'an unconfirmed member cannot claim guest gifts from the browser', '42501');
select tests.eq(tests.rows('select 1 from public.donations'), 0::bigint, 'and sees none of them');
reset role;

-- confirmation (GoTrue /verify updates email_confirmed_at)
select tests.lives($$update auth.users set email_confirmed_at = now() where id = '44444444-4444-4444-8444-444444444444'$$,
                   'confirming the email succeeds');
select tests.eq((select count(*) from public.donations where user_id = '44444444-4444-4444-8444-444444444444'), 3::bigint,
                'confirmation links every guest gift made with that address, whatever its letter case or status');
select tests.eq((select user_id from public.subscriptions where id = 'c1000000-0000-4000-8000-000000000021'), '44444444-4444-4444-8444-444444444444'::uuid,
                'the recurring gift is linked');
select tests.eq((select user_id from public.partners where id = 'b1000000-0000-4000-8000-000000000001'), '44444444-4444-4444-8444-444444444444'::uuid,
                'the guest partner record now belongs to the account');
select tests.ok((select user_id is null from public.donations where id = 'd1000000-0000-4000-8000-000000000024'), 'another giver''s gift is untouched');
select tests.ok((select user_id is null from public.subscriptions where id = 'c1000000-0000-4000-8000-000000000022'), 'another giver''s recurring gift is untouched');
select tests.ok((select user_id is null from public.partners where id = 'b1000000-0000-4000-8000-000000000002'), 'another giver''s partner record is untouched');

select set_config('request.jwt.claims', json_build_object('sub', '44444444-4444-4444-8444-444444444444', 'role', 'authenticated')::text, true);
set local role authenticated;
select tests.eq(tests.rows('select 1 from public.donations'), 3::bigint, 'the member now reads those gifts (My giving)');
select tests.eq(tests.rows('select 1 from public.subscriptions'), 1::bigint, 'and the recurring gift');
select tests.eq(tests.rows('select 1 from public.partners'), 1::bigint, 'and their partner record');
reset role;

-- a later guest gift is linked by the next confirmation event only; re-running is harmless
set local role service_role;
select tests.eq(public.link_guest_gifts('44444444-4444-4444-8444-444444444444'), '{"donations": 0, "subscriptions": 0, "partner_linked": false}'::jsonb,
                'linking again changes nothing');
reset role;

-- a confirmed change of address links gifts made with the new address; the account keeps its one partner record
insert into public.partners (id, user_id, full_name, email) values ('b1000000-0000-4000-8000-000000000003', null, 'Guest Giver', 'ops.new@example.test');
insert into public.donations (id, donor_email, partner_id, amount_cents, status, provider) values
  ('d1000000-0000-4000-8000-000000000025', 'ops.new@example.test', 'b1000000-0000-4000-8000-000000000003', 3000, 'paid', 'payfast');
update auth.users set raw_user_meta_data = '{"first_name":"Changed"}' where id = '44444444-4444-4444-8444-444444444444';
select tests.ok((select user_id is null from public.donations where id = 'd1000000-0000-4000-8000-000000000025'), 'an unrelated account update links nothing');
update auth.users set email = 'ops.new@example.test' where id = '44444444-4444-4444-8444-444444444444';
select tests.eq((select user_id from public.donations where id = 'd1000000-0000-4000-8000-000000000025'), '44444444-4444-4444-8444-444444444444'::uuid,
                'a confirmed change of address links gifts made with the new address');
select tests.eq((select partner_id from public.donations where id = 'd1000000-0000-4000-8000-000000000025'), 'b1000000-0000-4000-8000-000000000001'::uuid,
                'they move to the account''s existing partner record');
select tests.ok((select user_id is null from public.partners where id = 'b1000000-0000-4000-8000-000000000003'), 'the other guest partner row is left for finance');

-- an account created already confirmed (admin-created, OAuth) is linked at once
insert into public.donations (id, donor_email, amount_cents, status, provider) values
  ('d1000000-0000-4000-8000-000000000026', 'ops.instant@example.test', 3000, 'paid', 'payfast');
insert into auth.users (id, email, email_confirmed_at) values ('55555555-5555-4555-8555-555555555555', 'ops.instant@example.test', now());
select tests.eq((select user_id from public.donations where id = 'd1000000-0000-4000-8000-000000000026'), '55555555-5555-4555-8555-555555555555'::uuid,
                'an account created already confirmed gets its guest gifts at once');

-- anonymous accounts and accounts without an email never link anything
insert into public.donations (id, donor_email, amount_cents, status, provider) values
  ('d1000000-0000-4000-8000-000000000027', 'ops.anon@example.test', 3000, 'paid', 'payfast');
insert into auth.users (id, email, email_confirmed_at, is_anonymous) values ('66666666-6666-4666-8666-666666666666', 'ops.anon@example.test', now(), true);
select tests.ok((select user_id is null from public.donations where id = 'd1000000-0000-4000-8000-000000000027'), 'an anonymous account links nothing');

-- a failure while linking never blocks confirmation
alter table public.donations add constraint _ops_block check (user_id is distinct from '77777777-7777-4777-8777-777777777777') not valid;
insert into public.donations (id, donor_email, amount_cents, status, provider) values
  ('d1000000-0000-4000-8000-000000000028', 'ops.blocked@example.test', 3000, 'paid', 'payfast');
insert into auth.users (id, email) values ('77777777-7777-4777-8777-777777777777', 'ops.blocked@example.test');
select tests.lives($$update auth.users set email_confirmed_at = now() where id = '77777777-7777-4777-8777-777777777777'$$,
                   'confirmation still succeeds when linking fails');
select tests.ok((select email_confirmed_at is not null from auth.users where id = '77777777-7777-4777-8777-777777777777'), 'the account is confirmed');
alter table public.donations drop constraint _ops_block;

rollback;
