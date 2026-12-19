-- Storage policies (against the storage stub), schema-wide invariants (RLS on
-- every table, pinned search_path on SECURITY DEFINER functions), event
-- capacity/waitlist, video helpers, updated_at, audit summaries.
begin;

-- ---------------------------------------------------------------- schema invariants
select tests.eq((select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
                 where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity), 0::bigint,
                'RLS enabled on every table in public');
select tests.eq((select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'public' and p.prosecdef
                   and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) cfg where cfg like 'search_path=%')), 0::bigint,
                'every SECURITY DEFINER function pins search_path');
select tests.eq((select count(*) from information_schema.columns
                 where table_schema = 'public' and table_name = 'profiles' and column_name ilike '%role%'), 0::bigint,
                'roles are not stored on profiles');
select tests.eq((select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
                 where n.nspname = 'public' and c.relkind = 'v'
                   and has_table_privilege('anon', c.oid, 'select') and c.relname <> 'public_testimonies'), 0::bigint,
                'public_testimonies is the only view anon can read');
select tests.ok(not has_table_privilege('anon', 'public.donations', 'insert,update,delete')
            and not has_table_privilege('authenticated', 'public.donations', 'insert,update,delete')
            and not has_table_privilege('authenticated', 'public.subscriptions', 'insert,update,delete')
            and not has_table_privilege('authenticated', 'public.payment_events', 'insert,update,delete')
            and not has_table_privilege('authenticated', 'public.subscription_provider_tokens', 'select,insert,update,delete'),
                'no client write privileges exist on payment tables at all (defence in depth)');

-- ---------------------------------------------------------------- storage
select tests.eq((select count(*) from storage.buckets where id in ('public-media', 'avatars', 'testimony-images', 'member-resources')), 4::bigint, 'four buckets created');
select tests.ok((select not public from storage.buckets where id = 'testimony-images'), 'testimony-images bucket is private');

insert into public.testimonies (id, user_id, submitter_name, body, image_path, consent_to_publish, status) values
  ('f1000000-0000-4000-8000-000000000001', tests.uid('member_a'), 'Alice', 'Approved with image body.', tests.uid('member_a')::text || '/approved.jpg', true, 'approved'),
  ('f1000000-0000-4000-8000-000000000002', tests.uid('member_a'), 'Alice', 'Pending with image body.', tests.uid('member_a')::text || '/pending.jpg', true, 'pending');
insert into storage.objects (bucket_id, name) values
  ('testimony-images', tests.uid('member_a')::text || '/approved.jpg'),
  ('testimony-images', tests.uid('member_a')::text || '/pending.jpg'),
  ('member-resources', 'guides/members.pdf'),
  ('member-resources', 'guides/partners.pdf');
insert into public.member_resources (title, storage_path, audience, is_published, resource_type) values
  ('Members guide', 'guides/members.pdf', 'members', true, 'document'),
  ('Partners guide', 'guides/partners.pdf', 'partners', true, 'document');

select tests.logout();
set local role anon;
select tests.eq(tests.rows($$select * from storage.objects where bucket_id = 'testimony-images'$$), 1::bigint, 'anon sees only the image of a published testimony');
select tests.throws($$insert into storage.objects (bucket_id, name) values ('avatars', 'x/y.png')$$, 'anon cannot upload avatars', '42501');
select tests.throws($$insert into storage.objects (bucket_id, name) values ('public-media', 'x.png')$$, 'anon cannot upload public media', '42501');
select tests.eq(tests.rows($$select * from storage.objects where bucket_id = 'member-resources'$$), 0::bigint, 'anon cannot read member resource files');
reset role;

select tests.login('member_b');
set local role authenticated;
select tests.lives(format($$insert into storage.objects (bucket_id, name) values ('avatars', '%s/me.png')$$, tests.uid('member_b')), 'member uploads own avatar');
select tests.throws(format($$insert into storage.objects (bucket_id, name) values ('avatars', '%s/me.png')$$, tests.uid('member_a')), 'member cannot upload into another member''s avatar folder', '42501');
select tests.lives(format($$insert into storage.objects (bucket_id, name) values ('testimony-images', '%s/new.jpg')$$, tests.uid('member_b')), 'member uploads testimony image to own folder');
select tests.eq(tests.rows($$select * from storage.objects where bucket_id = 'testimony-images'$$), 2::bigint, 'member B sees own upload + public testimony image, not A''s pending one');
select tests.throws($$insert into storage.objects (bucket_id, name) values ('public-media', 'x.png')$$, 'member cannot upload public media', '42501');
select tests.eq(tests.rows($$select * from storage.objects where bucket_id = 'member-resources'$$), 1::bigint, 'member reads members-audience file only (not partners file)');
reset role;

select tests.login('prayer_team');
set local role authenticated;
select tests.ok(tests.rows($$select * from storage.objects where bucket_id = 'testimony-images'$$) >= 3, 'prayer team sees all testimony images');
select tests.throws($$insert into storage.objects (bucket_id, name) values ('public-media', 'x.png')$$, 'prayer team cannot upload public media', '42501');
reset role;

select tests.login('media_manager');
set local role authenticated;
select tests.lives($$insert into storage.objects (bucket_id, name) values ('public-media', 'thumbs/a.png')$$, 'media manager uploads public media');
select tests.throws($$insert into storage.objects (bucket_id, name) values ('member-resources', 'x.pdf')$$, 'media manager cannot upload member resources', '42501');
reset role;

select tests.login('ministry_admin');
set local role authenticated;
select tests.lives($$insert into storage.objects (bucket_id, name) values ('member-resources', 'guides/new.pdf')$$, 'ministry admin uploads member resources');
reset role;

-- ---------------------------------------------------------------- event capacity / waitlist
insert into public.events (id, slug, title, status, starts_at, registration_enabled, capacity) values
  ('e1000000-0000-4000-8000-000000000001', 'small-event', 'Small event', 'published', now() + interval '2 days', true, 3),
  ('e1000000-0000-4000-8000-000000000002', 'past-event', 'Past event', 'published', now() - interval '2 days', true, null);
select tests.logout();
set local role anon;
insert into public.event_registrations (event_id, full_name, email, attendees_count) values ('e1000000-0000-4000-8000-000000000001', 'One Two', 'one@example.test', 2);
insert into public.event_registrations (event_id, full_name, email, attendees_count) values ('e1000000-0000-4000-8000-000000000001', 'Three Four', 'three@example.test', 2);
select tests.throws($$insert into public.event_registrations (event_id, full_name, email) values ('e1000000-0000-4000-8000-000000000002', 'Late Comer', 'late@example.test')$$,
                    'cannot register for a past event', 'P0001');
select tests.ok((select registered_attendees = 2 and waitlisted_attendees = 2 and capacity = 3
                 from public.get_event_registration_counts('e1000000-0000-4000-8000-000000000001')), 'over-capacity registration is waitlisted; public counts RPC');
reset role;
select tests.ok((select status = 'waitlisted' from public.event_registrations where email = 'three@example.test'), 'waitlisted status stored');
select tests.ok((select payload ->> 'registration_status' = 'waitlisted' from public.email_outbox
                 where template_key = 'event_registration_confirmation' and recipient_email = 'three@example.test'), 'confirmation email tells registrant they are waitlisted');

-- ---------------------------------------------------------------- video helpers
insert into public.videos (slug, title, youtube_url, is_published) values
  ('yt-url-video', 'URL video', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10', true),
  ('yt-short-video', 'Short URL video', 'https://youtu.be/abcdefghijk', false);
select tests.eq((select youtube_video_id from public.videos where slug = 'yt-url-video'), 'dQw4w9WgXcQ', 'youtube id derived from watch URL');
select tests.eq((select youtube_video_id from public.videos where slug = 'yt-short-video'), 'abcdefghijk', 'youtube id derived from youtu.be URL');
select tests.ok((select published_at is not null from public.videos where slug = 'yt-url-video'), 'publishing without a date publishes now');
select tests.throws($$insert into public.videos (slug, title, youtube_video_id) values ('bad-id', 'Bad', 'short')$$, 'invalid youtube id rejected', '23514');
select tests.throws($$insert into public.videos (slug, title) values ('Bad Slug!', 'Bad')$$, 'invalid slug rejected', '23514');
select tests.throws($$insert into public.videos (slug, title) values ('placeholder-teaching', 'Dup')$$, 'duplicate slug rejected', '23505');
select tests.eq(tests.rows($$select * from public.search_videos('URL video')$$), 1::bigint, 'search finds newly published video by title');

-- favourites only for visible videos
select tests.login('member_a');
set local role authenticated;
select tests.eq(tests.affected($$insert into public.video_favourites (video_id) select id from public.videos where slug = 'yt-short-video'$$), 0::bigint,
                'draft video is invisible, so it cannot be favourited');
reset role;

-- ---------------------------------------------------------------- updated_at + audit summary
alter table public.videos disable trigger videos_updated_at;
update public.videos set updated_at = now() - interval '1 day' where slug = 'yt-url-video';
alter table public.videos enable trigger videos_updated_at;
update public.videos set title = 'URL video (edited)' where slug = 'yt-url-video';
select tests.eq((select updated_at from public.videos where slug = 'yt-url-video'), now(), 'updated_at trigger refreshes on update');
select tests.ok(exists (select 1 from public.audit_log where table_name = 'videos' and action = 'update'
                        and summary = 'URL video (edited)' and 'title' = any (changed_columns)), 'audit_log records changed columns + display-safe summary');
select tests.ok(not exists (select 1 from public.audit_log where table_name in ('donations', 'prayer_requests') and summary is not null and summary not like 'JRTV-%'),
                'audit summaries never contain prayer text or money');

rollback;
