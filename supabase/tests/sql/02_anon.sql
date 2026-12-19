-- Anonymous visitor: public reads work; private tables are unreadable; the
-- public forms accept inserts (PostgREST-style "INSERT ... RETURNING 1", i.e.
-- supabase-js insert WITHOUT .select()) but cannot set status/user/reviewer
-- fields and cannot read their row back.
begin;

-- fixtures created as the owner (bypass RLS)
insert into public.testimonies (id, submitter_name, email, title, body, consent_to_publish, name_display, status)
values
  ('a0000000-0000-4000-8000-000000000001', 'Grace Mokoena', 'grace@example.test', 'Approved full', repeat('Thank God. ', 5), true, 'full_name', 'approved'),
  ('a0000000-0000-4000-8000-000000000002', 'Sipho Dlamini', 'sipho@example.test', 'Approved first', repeat('Thank God. ', 5), true, 'first_name_only', 'approved'),
  ('a0000000-0000-4000-8000-000000000003', 'Lerato Khumalo', 'lerato@example.test', 'Approved anon', repeat('Thank God. ', 5), true, 'anonymous', 'approved'),
  ('a0000000-0000-4000-8000-000000000004', 'Pending Person', null, 'Pending', repeat('Thank God. ', 5), true, 'full_name', 'pending'),
  ('a0000000-0000-4000-8000-000000000005', 'Rejected Person', null, 'Rejected', repeat('Thank God. ', 5), true, 'full_name', 'rejected');
insert into public.videos (slug, title, is_published, published_at) values
  ('draft-video', 'Draft video', false, null),
  ('scheduled-video', 'Scheduled video', true, now() + interval '7 days');
insert into public.events (slug, title, status, starts_at) values ('draft-event', 'Draft event', 'draft', now() + interval '3 days');
insert into public.announcements (title, audience, is_published, published_at) values
  ('Partners only', 'partners', true, now()),
  ('Draft public', 'public', false, null);
insert into public.member_resources (title, url, audience, is_published)
values ('Published members resource', 'https://example.com/r', 'members', true);

select tests.logout();
set local role anon;

-- ---------------------------------------------------------------- public reads
select tests.eq(tests.rows('select * from public.video_categories'), 9::bigint, 'anon reads 9 seeded video categories');
select tests.eq(tests.rows('select * from public.videos'), 4::bigint, 'anon sees only the 4 published placeholder videos (no draft, no scheduled)');
select tests.eq(tests.rows($$select * from public.videos where slug in ('draft-video','scheduled-video')$$), 0::bigint, 'anon cannot see draft / future-scheduled videos');
select tests.eq(tests.rows('select * from public.events'), 3::bigint, 'anon sees published events only (no drafts)');
select tests.eq(tests.rows('select * from public.partnership_categories'), 7::bigint, 'anon reads 7 partnership categories');
select tests.eq(tests.rows('select * from public.projects'), 1::bigint, 'anon reads active projects only');
select tests.eq(tests.rows('select * from public.giving_options'), 4::bigint, 'anon reads suggested giving amounts');
select tests.ok(tests.rows('select * from public.site_content') >= 15, 'anon reads site content');
select tests.eq(tests.rows('select * from public.announcements'), 1::bigint, 'anon sees only the published PUBLIC announcement');
select tests.eq(tests.rows('select * from public.member_resources'), 0::bigint, 'anon sees no member resources');

-- testimonies: only via the display-safe view
select tests.throws('select * from public.testimonies', 'anon cannot select the testimonies table', '42501');
select tests.eq(tests.rows('select * from public.public_testimonies'), 3::bigint, 'public_testimonies shows only approved+consented');
select tests.eq((select display_name from public.public_testimonies where id = 'a0000000-0000-4000-8000-000000000001'), 'Grace Mokoena', 'name_display=full_name shows full name');
select tests.eq((select display_name from public.public_testimonies where id = 'a0000000-0000-4000-8000-000000000002'), 'Sipho', 'name_display=first_name_only shows first name');
select tests.eq((select display_name from public.public_testimonies where id = 'a0000000-0000-4000-8000-000000000003'), 'Anonymous', 'name_display=anonymous hides name');
select tests.throws('select email from public.public_testimonies', 'public_testimonies exposes no email column', '42703');

-- search RPC
select tests.eq(tests.rows($$select * from public.search_videos('teaching')$$), 1::bigint, 'search_videos full-text finds "teaching"');
select tests.eq(tests.rows($$select * from public.search_videos(null, 'ministry-broadcasts')$$), 1::bigint, 'search_videos filters by category slug');
select tests.eq(tests.rows($$select * from public.search_videos('Draft')$$), 0::bigint, 'search_videos never returns drafts');
select tests.eq(tests.rows($$select * from public.search_videos(null, null, 2, 0)$$), 2::bigint, 'search_videos result_limit');
select tests.eq(tests.rows($$select * from public.search_videos('100%_\')$$), 0::bigint, 'search_videos tolerates LIKE metacharacters');
select tests.eq(tests.rows($$select * from public.get_related_videos('00000000-0000-4000-a000-000000000201', 10)$$), 3::bigint, 'get_related_videos excludes the video itself');

-- ---------------------------------------------------------------- private tables are unreadable
do $$
declare t text;
begin
  foreach t in array array['prayer_requests', 'prayer_request_notes', 'donations', 'subscriptions',
    'subscription_provider_tokens', 'payment_events', 'refund_requests', 'partners', 'profiles',
    'newsletter_subscribers', 'contact_submissions', 'user_roles', 'audit_log', 'email_outbox',
    'event_registrations', 'video_favourites', 'partnership_offers'] loop
    perform tests.throws(format('select * from public.%I', t), 'anon cannot read ' || t, '42501');
  end loop;
end $$;

-- ---------------------------------------------------------------- anonymous form submissions
-- prayer request: tries to smuggle status/assignment; must be forced to the safe values
select tests.lives($$insert into public.prayer_requests (name, email, category, request, privacy_consent, status, user_id, assigned_to, reviewed_at)
  values ('Anon', 'Anon@Example.test', 'healing', 'Please pray for my mother.', true, 'closed', tests.uid('member_b'), tests.uid('prayer_team'), now())
  returning 1$$, 'anon submits a prayer request (insert ... returning 1, like supabase-js without .select())');
select tests.throws($$insert into public.prayer_requests (request, privacy_consent) values ('Read me back', true) returning id, request$$,
  'anon cannot read the prayer request back (RETURNING columns)', '42501');
select tests.throws($$insert into public.prayer_requests (request, privacy_consent) values ('No consent given', false)$$,
  'prayer request requires privacy consent', '23514');
select tests.throws($$insert into public.prayer_requests (request, privacy_consent) values ('x', true)$$,
  'prayer request text min length enforced', '23514');
select tests.throws(format($$insert into public.prayer_requests (request, privacy_consent) values (%L, true)$$, repeat('a', 5001)),
  'prayer request text max length enforced', '23514');
select tests.throws($$insert into public.prayer_requests (request, privacy_consent, email) values ('Valid text', true, 'not-an-email')$$,
  'prayer request email shape enforced', '23514');
select tests.throws($$update public.prayer_requests set status = 'closed'$$, 'anon cannot update prayer requests', '42501');
select tests.throws($$delete from public.prayer_requests$$, 'anon cannot delete prayer requests', '42501');

-- testimony
select tests.lives($$insert into public.testimonies (submitter_name, email, body, consent_to_publish, status, published_at, is_featured)
  values ('Anon Witness', 'w@example.test', 'God healed me and I want to share it.', true, 'approved', now(), true)$$,
  'anon submits a testimony (status/published_at/is_featured smuggled)');
select tests.throws($$insert into public.testimonies (submitter_name, body) values ('Short', 'too short')$$,
  'testimony body min length enforced', '23514');
select tests.throws($$insert into public.testimonies (submitter_name, body, image_path)
  values ('Img', 'A long enough testimony body here.', 'someone/photo.jpg')$$,
  'anon cannot attach an uploaded image path', '42501');
select tests.throws($$insert into public.testimonies (submitter_name, body, video_url)
  values ('Vid', 'A long enough testimony body here.', 'javascript:alert(1)')$$,
  'testimony video_url must be https', '23514');

-- contact
select tests.lives($$insert into public.contact_submissions (full_name, email, subject, message, status, staff_notes)
  values ('Visitor', 'visitor@example.test', 'Hello', 'I would like to know more.', 'resolved', null)$$,
  'anon submits a contact message');
select tests.lives($$insert into public.contact_submissions (full_name, email, message, staff_notes, handled_by)
  values ('Visitor Two', 'visitor@example.test', 'Hello there', 'I am staff', tests.uid('ministry_admin'))$$,
  'anon contact insert with smuggled staff fields is accepted but neutralised');

-- newsletter (direct insert + RPC)
-- direct inserts are refused outright (no 23505 "already subscribed" oracle); the RPC is the only way in
select tests.throws($$insert into public.newsletter_subscribers (email, full_name, status) values ('News@Example.test', 'News Reader', 'unsubscribed')$$,
  'anon cannot insert into newsletter_subscribers directly (use the RPC)', '42501');
select tests.lives($$select public.subscribe_newsletter('News@Example.test', 'News Reader')$$, 'anon subscribes to newsletter (RPC)');
select tests.lives($$select public.subscribe_newsletter('NEWS@example.test', 'Someone Else')$$, 'subscribe_newsletter RPC is idempotent for existing email');
select tests.lives($$select public.subscribe_newsletter('fresh@example.test')$$, 'subscribe_newsletter RPC for new email');
select tests.throws($$select public.subscribe_newsletter('bad email')$$, 'subscribe_newsletter validates email', '22023');

-- non-financial partnership offer
select tests.lives($$insert into public.partnership_offers (full_name, email, offer_type, message, status)
  values ('Helper', 'helper@example.test', 'volunteering', 'I can help with sound.', 'accepted')$$,
  'anon submits a non-financial partnership offer');

-- event registration
select tests.lives($$insert into public.event_registrations (event_id, full_name, email, attendees_count, status)
  values ('00000000-0000-4000-a000-000000000301', 'Visitor Reg', 'reg@example.test', 2, 'attended')$$,
  'anon registers for a published event');
select tests.eq(tests.affected($$insert into public.event_registrations (event_id, full_name, email)
  values ('00000000-0000-4000-a000-000000000301', 'Visitor Reg', 'REG@example.test')$$), 0::bigint,
  'duplicate active registration (same email, case-insensitive) is silently not stored (no 23505 attendance oracle)');
select tests.throws($$insert into public.event_registrations (event_id, full_name, email)
  values ('00000000-0000-4000-a000-000000000303', 'Visitor Reg', 'reg2@example.test')$$,
  'cannot register when the event has registration disabled', 'P0001');
select tests.throws($$insert into public.event_registrations (event_id, full_name, email)
  values ((select id from public.events where slug = 'draft-event'), 'Visitor Reg', 'reg3@example.test')$$,
  'cannot register for a draft event', 'P0001');
select tests.throws($$insert into public.event_registrations (event_id, full_name, email, attendees_count)
  values ('00000000-0000-4000-a000-000000000301', 'Visitor Reg', 'reg4@example.test', 50)$$,
  'attendees_count bounded', '23514');

-- writes anon must never make
select tests.throws($$insert into public.donations (amount_cents, provider) values (1000, 'payfast')$$, 'anon cannot insert donations', '42501');
select tests.throws($$insert into public.subscriptions (amount_cents, provider, frequency) values (1000, 'payfast', 'monthly')$$, 'anon cannot insert subscriptions', '42501');
select tests.throws($$insert into public.payment_events (provider, event_id) values ('payfast', 'x')$$, 'anon cannot insert payment_events', '42501');
select tests.throws($$insert into public.user_roles (user_id, role) values (tests.uid('member_a'), 'super_admin')$$, 'anon cannot insert user_roles', '42501');
select tests.throws($$insert into public.partners (full_name, email) values ('P', 'p@example.test')$$, 'anon cannot create partner records', '42501');
select tests.throws($$insert into public.videos (slug, title) values ('x', 'x')$$, 'anon cannot insert videos', '42501');
select tests.throws($$update public.site_content set value = '{}'$$, 'anon cannot update site content', '42501');
select tests.throws($$insert into public.email_outbox (template_key, recipient_email) values ('abc', 'a@b.co')$$, 'anon cannot write email_outbox', '42501');
select tests.throws($$select public.enqueue_email('abc', 'a@b.co')$$, 'anon cannot call enqueue_email', '42501');
select tests.throws($$select * from public.claim_email_batch(10)$$, 'anon cannot claim email batch', '42501');
select tests.throws($$select * from public.get_admin_overview()$$, 'anon cannot call get_admin_overview', '42501');
select tests.throws($$select * from public.get_finance_summary()$$, 'anon cannot call get_finance_summary', '42501');

reset role;

-- ---------------------------------------------------------------- verify what was stored (as owner)
select tests.ok((select status = 'pending' and user_id is null and assigned_to is null and reviewed_at is null and email = 'anon@example.test'
                 from public.prayer_requests where request = 'Please pray for my mother.'),
                'stored prayer request has forced safe values (pending, no user, no reviewer) and normalised email');
select tests.ok((select status = 'pending' and published_at is null and not is_featured and user_id is null
                 from public.testimonies where submitter_name = 'Anon Witness'), 'stored testimony forced to pending/unpublished/unfeatured');
select tests.ok(not exists (select 1 from public.public_testimonies where display_name like 'Anon Witness%'), 'anon testimony not public');
select tests.ok((select status = 'new' from public.contact_submissions where full_name = 'Visitor'), 'contact forced to status new');
select tests.ok((select staff_notes is null and handled_by is null from public.contact_submissions where full_name = 'Visitor Two'), 'contact staff_notes/handled_by forced to null');
select tests.ok((select status = 'pending' and confirmed_at is null and full_name = 'News Reader' from public.newsletter_subscribers where email = 'news@example.test'),
                'newsletter sign-up is unconfirmed (double opt-in), email lower-cased, existing name not overwritten by RPC');
select tests.ok((select status = 'new' from public.partnership_offers where full_name = 'Helper'), 'partnership offer forced to new');
select tests.ok((select status = 'registered' and user_id is null from public.event_registrations where email = 'reg@example.test'), 'registration forced to registered');

-- outbox entries
select tests.ok(exists (select 1 from public.email_outbox where template_key = 'prayer_request_received' and recipient_email = 'anon@example.test'), 'prayer confirmation email enqueued');
select tests.ok(exists (select 1 from public.email_outbox where template_key = 'testimony_received' and recipient_email = 'w@example.test'), 'testimony confirmation email enqueued');
select tests.eq((select count(*) from public.email_outbox where template_key = 'newsletter_confirm' and recipient_email = 'news@example.test'), 1::bigint, 'newsletter confirmation enqueued once (a repeat sign-up straight away does not resend)');
select tests.ok(exists (select 1 from public.email_outbox where template_key = 'newsletter_confirm' and recipient_email = 'fresh@example.test'), 'newsletter confirmation for RPC signup');
select tests.ok(not exists (select 1 from public.email_outbox where template_key = 'newsletter_welcome' and recipient_email in ('news@example.test', 'fresh@example.test')),
                'no welcome (or anything else) is sent to an unconfirmed address');
select tests.ok(exists (select 1 from public.email_outbox where template_key = 'event_registration_confirmation'
                        and recipient_email = 'reg@example.test' and payload ->> 'event_title' = '[Placeholder] Prayer meeting'), 'event registration email enqueued with event details');
select tests.ok(not exists (select 1 from public.email_outbox where template_key = 'prayer_request_received'
                            and payload::text like '%Please pray%'), 'prayer text is never copied into the email outbox');

-- unsubscribe by token (anon)
select set_config('tests.token', (select unsubscribe_token::text from public.newsletter_subscribers where email = 'fresh@example.test'), true);
select set_config('tests.confirm', (select payload ->> 'confirm_token' from public.email_outbox
                                     where template_key = 'newsletter_confirm' and recipient_email = 'fresh@example.test'), true);
select tests.logout();
set local role anon;
select tests.ok(not public.unsubscribe_newsletter(current_setting('tests.token')::uuid), 'nothing to unsubscribe while the address is unconfirmed');
select tests.eq(public.confirm_newsletter(current_setting('tests.confirm')), 'confirmed', 'anon confirms with the emailed token');
select tests.ok(public.unsubscribe_newsletter(current_setting('tests.token')::uuid), 'anon unsubscribes with token');
select tests.ok(not public.unsubscribe_newsletter(gen_random_uuid()), 'unknown token returns false');
reset role;
select tests.ok((select status = 'unsubscribed' and unsubscribed_at is not null from public.newsletter_subscribers where email = 'fresh@example.test'), 'unsubscribed state stored');

-- audit trail captured anonymous submissions without content
select tests.ok(exists (select 1 from public.audit_log where table_name = 'prayer_requests' and action = 'insert'
                        and actor_id is null and actor_role = 'anon' and summary is null), 'audit_log records anonymous prayer submission without content');

rollback;
