-- =============================================================================
-- site_content: move seeded rows the website never read onto the keys and fields it does read
-- (src/lib/content/registry.ts is the list of what the website reads).
--
-- The first seed wrote `contact.details`, `social.links` and `seo.defaults`, policy rows with a
-- `body` field, a hero `supporting_text` and role lists as JSON arrays. The website reads
-- `site.contact`, `site.social`, `site.seo`, the policy field `text`, the hero field `supporting`
-- and roles as one comma-separated string, so those seeded values were silently ignored.
--
-- SAFE BY CONSTRUCTION. This migration never replaces a value the website already shows:
--   * a key is renamed only when the key the website reads does not exist yet;
--   * a field is renamed only when the field the website reads is absent from that row;
--   * "[Placeholder] ..." text is not carried into a field the website would start showing
--     (contact details, the meta description, the legal pages keep their built-in defaults);
--   * rows staff saved from the admin screen already use the right keys and are left alone.
-- New installs get the right keys straight from supabase/seed.sql; this file is for databases
-- that were seeded before.
-- =============================================================================

-- A jsonb string worth carrying over: '' for null, non-strings and "[Placeholder] ..." text.
create function pg_temp.carry_text(v jsonb) returns text
language sql immutable as $$
  select case
    when jsonb_typeof(v) = 'string' and (v #>> '{}') !~* '^\s*\[placeholder\]' then btrim(v #>> '{}')
    else ''
  end
$$;

-- The same for link fields: only https:// links survive (the site_content trigger requires it).
create function pg_temp.carry_url(v jsonb) returns text
language sql immutable as $$
  select case
    when jsonb_typeof(v) = 'string' and public.is_valid_https_url(btrim(v #>> '{}')) then btrim(v #>> '{}')
    else ''
  end
$$;

-- ---------------------------------------------------------------- contact.details -> site.contact
update public.site_content c
   set key = 'site.contact',
       description = 'Contact details for the contact page and the footer (an empty field is hidden).',
       value = jsonb_build_object(
         'email',        pg_temp.carry_text(c.value -> 'email'),
         'phone',        pg_temp.carry_text(c.value -> 'phone'),
         'whatsapp',     pg_temp.carry_text(c.value -> 'whatsapp'),
         'address',      pg_temp.carry_text(c.value -> 'address'),
         'office_hours', pg_temp.carry_text(c.value -> 'office_hours'))
 where c.key = 'contact.details'
   and jsonb_typeof(c.value) = 'object'
   and not exists (select 1 from public.site_content t where t.key = 'site.contact');

-- ---------------------------------------------------------------- social.links -> site.social
update public.site_content c
   set key = 'site.social',
       description = 'Social media links for the header and footer (an empty field is hidden).',
       value = jsonb_build_object(
         'youtube',   pg_temp.carry_url(c.value -> 'youtube'),
         'facebook',  pg_temp.carry_url(c.value -> 'facebook'),
         'instagram', pg_temp.carry_url(c.value -> 'instagram'),
         'tiktok',    pg_temp.carry_url(c.value -> 'tiktok'),
         'x',         pg_temp.carry_url(c.value -> 'x'))
 where c.key = 'social.links'
   and jsonb_typeof(c.value) = 'object'
   and not exists (select 1 from public.site_content t where t.key = 'site.social');

-- ---------------------------------------------------------------- seo.defaults -> site.seo
update public.site_content c
   set key = 'site.seo',
       description = 'Default description and share image for search results and link previews (empty = built-in default).',
       value = jsonb_build_object(
         'description', pg_temp.carry_text(c.value -> 'default_description'),
         'image',       pg_temp.carry_url(c.value -> 'og_image_url'))
 where c.key = 'seo.defaults'
   and jsonb_typeof(c.value) = 'object'
   and not exists (select 1 from public.site_content t where t.key = 'site.seo');

-- ---------------------------------------------------------------- policies.*: body -> text
-- A real body becomes the page text. The seeded one-line "[Placeholder] ... awaiting legal review"
-- is dropped instead, so the page keeps showing the full draft template built into the website.
update public.site_content c
   set value = (c.value - 'body')
               || case when pg_temp.carry_text(c.value -> 'body') <> ''
                       then jsonb_build_object('text', pg_temp.carry_text(c.value -> 'body'))
                       else '{}'::jsonb end
 where c.key in ('policies.privacy', 'policies.terms', 'policies.donation')
   and jsonb_typeof(c.value) = 'object'
   and c.value ? 'body'
   and not c.value ? 'text';

-- ---------------------------------------------------------------- home.hero: supporting_text -> supporting
update public.site_content c
   set value = (c.value - 'supporting_text') || jsonb_build_object('supporting', c.value -> 'supporting_text')
 where c.key = 'home.hero'
   and jsonb_typeof(c.value) = 'object'
   and jsonb_typeof(c.value -> 'supporting_text') = 'string'
   and not c.value ? 'supporting';

-- ---------------------------------------------------------------- roles: JSON array -> "a, b, c"
update public.site_content c
   set value = jsonb_set(c.value, '{roles}', to_jsonb(coalesce((
         select string_agg(r.role, ', ' order by r.ord)
         from jsonb_array_elements_text(c.value -> 'roles') with ordinality as r(role, ord)), '')))
 where c.key in ('home.visionary', 'founder.biography')
   and jsonb_typeof(c.value) = 'object'
   and jsonb_typeof(c.value -> 'roles') = 'array';

-- ---------------------------------------------------------------- rows that carry supplied text are not placeholders
-- Only the flag changes, and only while the row's main text is real (not "[Placeholder] ...").
update public.site_content c
   set is_placeholder = false
 where c.is_placeholder
   and jsonb_typeof(c.value) = 'object'
   and (   (c.key = 'home.vision'       and pg_temp.carry_text(c.value -> 'body') <> '')
        or (c.key = 'home.visionary'    and pg_temp.carry_text(c.value -> 'short_bio') <> '')
        or (c.key = 'about.ministry'    and pg_temp.carry_text(c.value -> 'body') <> '')
        or (c.key = 'founder.biography' and pg_temp.carry_text(c.value -> 'story') <> ''));

drop function pg_temp.carry_text(jsonb);
drop function pg_temp.carry_url(jsonb);
