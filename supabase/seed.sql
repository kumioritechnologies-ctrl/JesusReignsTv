-- =============================================================================
-- supabase/seed.sql — reference data + CLEARLY-LABELLED placeholder content.
--
-- * Idempotent: safe to run any number of times. Rows use fixed ids / natural
--   keys with ON CONFLICT DO NOTHING, so edits made by administrators are never
--   overwritten by a re-seed.
-- * Nothing here is a ministry fact. Every piece of ministry copy is marked
--   "[Placeholder]" and placeholder rows have is_placeholder = true where the
--   table supports it, so admins can find and replace them.
-- * Lines quoted verbatim from the build spec (hero headline / supporting text,
--   founder name and identity, partnership categories, video categories) are
--   not placeholders.
-- =============================================================================

-- ---------------------------------------------------------------- video categories (spec §4 + §5)
insert into public.video_categories (slug, name, sort_order, show_on_home) values
  ('prophetic-messages',  'Prophetic Messages',  10, true),
  ('teachings',           'Teachings',           20, true),
  ('sermons',             'Sermons',             30, false),
  ('ministry-broadcasts', 'Ministry Broadcasts', 40, true),
  ('conferences',         'Conferences',         50, false),
  ('events',              'Events',              60, true),
  ('testimonies',         'Testimonies',         70, true),
  ('special-messages',    'Special Messages',    80, true),
  ('special-programmes',  'Special Programmes',  90, false)
on conflict (slug) do nothing;

-- ---------------------------------------------------------------- partnership categories (spec §7, all 7)
insert into public.partnership_categories (slug, name, description, sort_order) values
  ('media-broadcast',        'Media & Broadcast Partner',        '[Placeholder] Description awaiting ministry confirmation.', 10),
  ('evangelism-outreach',    'Evangelism & Outreach Partner',    '[Placeholder] Description awaiting ministry confirmation.', 20),
  ('events-conference',      'Events & Conference Partner',      '[Placeholder] Description awaiting ministry confirmation.', 30),
  ('prayer',                 'Prayer Partner',                   '[Placeholder] Description awaiting ministry confirmation.', 40),
  ('community-humanitarian', 'Community & Humanitarian Partner', '[Placeholder] Description awaiting ministry confirmation.', 50),
  ('corporate-strategic',    'Corporate & Strategic Partner',    '[Placeholder] Description awaiting ministry confirmation.', 60),
  ('kingdom-advancement',    'Kingdom Advancement Partner',      '[Placeholder] Description awaiting ministry confirmation.', 70)
on conflict (slug) do nothing;

-- ---------------------------------------------------------------- projects (no budgets / impact figures — spec §7)
insert into public.projects (id, slug, name, summary, is_active, is_placeholder, sort_order) values
  ('00000000-0000-4000-a000-000000000101', 'general-ministry-support',
   '[Placeholder] General ministry support',
   '[Placeholder] Project description awaiting ministry confirmation.', true, true, 10),
  ('00000000-0000-4000-a000-000000000102', 'placeholder-ministry-project',
   '[Placeholder] Ministry project awaiting confirmation',
   '[Placeholder] Project description awaiting ministry confirmation.', false, true, 20)
on conflict do nothing;

-- ---------------------------------------------------------------- suggested giving amounts
-- [Placeholder] amounts — finance managers should confirm or replace them in the admin panel.
-- (frequency NULL = offered for every frequency; NULLs are distinct in the unique
-- constraint, so idempotency is enforced with NOT EXISTS.)
insert into public.giving_options (label, amount_cents, currency, frequency, sort_order, is_default)
select v.label, v.amount_cents, 'ZAR', null, v.sort_order, v.is_default
from (values ('R100', 10000, 10, false), ('R250', 25000, 20, true),
             ('R500', 50000, 30, false), ('R1 000', 100000, 40, false))
     as v(label, amount_cents, sort_order, is_default)
where not exists (
  select 1 from public.giving_options g
  where g.currency = 'ZAR' and g.frequency is null and g.amount_cents = v.amount_cents
);

-- ---------------------------------------------------------------- site content
-- Keys are the contract the frontend reads (docs/SCHEMA.md §7). Values are jsonb.
insert into public.site_content (key, value, description, is_placeholder) values
  ('home.hero', jsonb_build_object(
      'headline', 'THE GOSPEL TO THE NATIONS.',
      'supporting_text', 'Proclaiming Jesus Christ. Advancing the Kingdom. Reaching the world.',
      'background_image_url', null,
      'background_video_url', null,
      'primary_cta',   jsonb_build_object('label', 'Watch Latest Message',    'href', '/watch'),
      'secondary_cta', jsonb_build_object('label', 'Join the Ministry',       'href', '/join'),
      'tertiary_cta',  jsonb_build_object('label', 'Partner With the Vision', 'href', '/partner')),
   'Homepage hero section (headline and supporting text from the build brief).', false),
  ('home.vision', jsonb_build_object(
      'title', 'The Vision',
      'body', E'To take the Gospel of Jesus Christ to the nations, declaring that Jesus Christ reigns as King.',
      'image_url', null),
   'Homepage "The vision" section.', true),
  ('home.visionary', jsonb_build_object(
      'title', 'Meet the Visionary',
      'name', 'Yamkela Joseph',
      'roles', jsonb_build_array('Father', 'Husband', 'Visionary Pioneer', 'Apostle', 'Prophet'),
      'short_bio', E'Yamkela Joseph is a South African preacher and prophet who leads Jesus Reigns TV, a ministry taking the Gospel of Jesus Christ to the nations.',
      'portrait_url', null),
   'Homepage "Meet the visionary" section.', true),
  ('home.membership', jsonb_build_object(
      'title', 'Join the Ministry',
      'body', '[Placeholder] Membership community description awaiting confirmation.'),
   'Homepage "Join the ministry" section.', true),
  ('home.partnership', jsonb_build_object(
      'title', 'Partner With the Vision',
      'body', '[Placeholder] Partnership introduction awaiting confirmation.'),
   'Homepage "Partner with the vision" section.', true),
  ('about.ministry', jsonb_build_object(
      'title', 'About the Ministry',
      'body', E'Jesus Reigns TV is a Christian network and ministry set up to take the Gospel of Jesus Christ to the nations, with one message at its centre: Jesus Christ reigns as King.\n\nLeading a generation on fire for Christ.',
      'image_url', null),
   'About page.', true),
  ('founder.biography', jsonb_build_object(
      'name', 'Yamkela Joseph',
      'roles', jsonb_build_array('Father', 'Husband', 'Visionary Pioneer', 'Apostle', 'Prophet'),
      'story', E'Yamkela Joseph is a South African preacher and prophet, and the leader of Jesus Reigns TV (JRTV). The ministry’s call is “Leading a generation on fire for Christ”.\n\nHe has said that he does not charge for one-on-one prayer, because a gift that was received freely should be given freely.\n\nHe is also an author, and has written on generational cycles and curses.',
      'calling', '[Placeholder] Calling awaiting confirmation.',
      'ministry_journey', E'Jesus Reigns TV has published messages on YouTube since July 2012. The channel carries prophetic messages for South Africa and other nations, teaching series, testimonies from viewers and regular live prayer broadcasts.\n\nAlongside Jesus Reigns TV, he ministers through Yamkela Joseph Ministries, which hosts the JRTV Podcast.',
      'vision', '[Placeholder] Vision awaiting confirmation.',
      'mandate', '[Placeholder] Mandate awaiting confirmation.',
      'portrait_url', null),
   'Founder / Visionary page.', true),
  ('partnership.page', jsonb_build_object(
      'title', 'PARTNER WITH THE VISION',
      'intro', '[Placeholder] How partnerships extend the Gospel, support ministry operations, media outreach and ministry initiatives — awaiting confirmation.',
      'non_financial_intro', '[Placeholder] Non-financial partnership (volunteering, professional services, equipment, sponsorship, other support) — awaiting confirmation.'),
   'Partnership page copy.', true),
  ('giving.eft_details', jsonb_build_object(
      'enabled', false,
      'bank_name', '[Placeholder]',
      'account_name', '[Placeholder]',
      'account_number', '[Placeholder]',
      'branch_code', '[Placeholder]',
      'reference_hint', '[Placeholder]'),
   'EFT / bank transfer details (hidden while enabled = false).', true),
  ('contact.details', jsonb_build_object(
      'email', null, 'phone', null,
      'address', '[Placeholder] Address awaiting confirmation.',
      'office_hours', '[Placeholder]'),
   'Contact page details.', true),
  ('social.links', jsonb_build_object(
      'youtube', 'https://www.youtube.com/@JesusReignsTv', 'facebook', null, 'instagram', null, 'x', null, 'tiktok', null),
   'Header / footer social media links (null = hidden).', true),
  ('policies.privacy', jsonb_build_object('title', 'Privacy Policy',
      'body', '[Placeholder] Privacy policy awaiting legal review.', 'version', null),
   'Privacy policy page. Put the current version string in "version"; it is stored on profiles at sign-up.', true),
  ('policies.terms', jsonb_build_object('title', 'Terms and Conditions',
      'body', '[Placeholder] Terms and conditions awaiting legal review.', 'version', null),
   'Terms and conditions page.', true),
  ('policies.donation', jsonb_build_object('title', 'Donation Policy',
      'body', '[Placeholder] Donation and refund policy awaiting confirmation.', 'version', null),
   'Donation policy page.', true),
  ('seo.defaults', jsonb_build_object(
      'site_name', 'Jesus Reigns TV',
      'title_template', '%s | Jesus Reigns TV',
      'default_description', '[Placeholder] Default meta description awaiting confirmation.',
      'og_image_url', null),
   'Default SEO metadata.', true)
on conflict (key) do nothing;

-- ---------------------------------------------------------------- placeholder videos
-- youtube_video_id is NULL on purpose: these are not real ministry messages.
-- The UI shows a "video coming soon" state when youtube_video_id is null.
insert into public.videos (id, slug, title, summary, description, category_id,
                           is_published, published_at, is_featured, is_placeholder)
select v.id::uuid, v.slug, v.title, v.summary, v.description,
       (select c.id from public.video_categories c where c.slug = v.category_slug),
       true, now() - v.age, v.featured, true
from (values
  ('00000000-0000-4000-a000-000000000201', 'placeholder-latest-message',
   '[Placeholder] Latest ministry message', '[Placeholder] Replace with a real YouTube message in the admin panel.',
   '[Placeholder] Message description awaiting confirmation.', 'prophetic-messages', interval '1 day', true),
  ('00000000-0000-4000-a000-000000000202', 'placeholder-teaching',
   '[Placeholder] Teaching', '[Placeholder] Replace with a real YouTube teaching.',
   '[Placeholder] Teaching description awaiting confirmation.', 'teachings', interval '8 days', false),
  ('00000000-0000-4000-a000-000000000203', 'placeholder-broadcast',
   '[Placeholder] Ministry broadcast', '[Placeholder] Replace with a real YouTube broadcast.',
   '[Placeholder] Broadcast description awaiting confirmation.', 'ministry-broadcasts', interval '15 days', false),
  ('00000000-0000-4000-a000-000000000204', 'placeholder-special-message',
   '[Placeholder] Special message', '[Placeholder] Replace with a real YouTube message.',
   '[Placeholder] Special message description awaiting confirmation.', 'special-messages', interval '22 days', false)
) as v(id, slug, title, summary, description, category_slug, age, featured)
on conflict do nothing;

-- ---------------------------------------------------------------- placeholder events (future, relative to seed time)
insert into public.events (id, slug, title, event_type, status, summary, description, starts_at, ends_at,
                           venue_name, city, country, registration_enabled, is_placeholder)
values
  ('00000000-0000-4000-a000-000000000301', 'placeholder-prayer-meeting',
   '[Placeholder] Prayer meeting', 'prayer_meeting', 'published',
   '[Placeholder] Event details awaiting confirmation.', '[Placeholder] Event description awaiting confirmation.',
   date_trunc('day', now()) + interval '14 days 16 hours',
   date_trunc('day', now()) + interval '14 days 18 hours',
   '[Placeholder] Venue', '[Placeholder] City', '[Placeholder] Country', true, true),
  ('00000000-0000-4000-a000-000000000302', 'placeholder-revival-service',
   '[Placeholder] Revival service', 'revival', 'published',
   '[Placeholder] Event details awaiting confirmation.', '[Placeholder] Event description awaiting confirmation.',
   date_trunc('day', now()) + interval '35 days 7 hours',
   date_trunc('day', now()) + interval '35 days 11 hours',
   '[Placeholder] Venue', '[Placeholder] City', '[Placeholder] Country', true, true),
  ('00000000-0000-4000-a000-000000000303', 'placeholder-conference',
   '[Placeholder] Ministry conference', 'conference', 'published',
   '[Placeholder] Event details awaiting confirmation.', '[Placeholder] Event description awaiting confirmation.',
   date_trunc('day', now()) + interval '70 days 7 hours',
   date_trunc('day', now()) + interval '72 days 15 hours',
   '[Placeholder] Venue', '[Placeholder] City', '[Placeholder] Country', false, true)
on conflict do nothing;

-- ---------------------------------------------------------------- placeholder announcements
insert into public.announcements (id, title, body, audience, is_published, published_at) values
  ('00000000-0000-4000-a000-000000000401', '[Placeholder] Welcome to Jesus Reigns TV',
   '[Placeholder] Public announcement awaiting confirmation.', 'public', true, now()),
  ('00000000-0000-4000-a000-000000000402', '[Placeholder] Member announcement',
   '[Placeholder] Member announcement awaiting confirmation.', 'members', true, now())
on conflict do nothing;

-- ---------------------------------------------------------------- placeholder member resource (unpublished)
insert into public.member_resources (id, title, description, resource_type, url, audience, is_published) values
  ('00000000-0000-4000-a000-000000000501', '[Placeholder] Member resource',
   '[Placeholder] Replace with a real member resource, then publish.', 'link',
   'https://example.com/placeholder-resource', 'members', false)
on conflict do nothing;
