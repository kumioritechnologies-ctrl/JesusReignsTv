-- =============================================================================
-- 20261218100800_storage.sql
-- Storage buckets + storage.objects policies. Wrapped in a DO block that is a
-- no-op when the storage schema is not installed (plain Postgres test clusters,
-- local stacks without the storage service). Idempotent.
--
-- Buckets
--   public-media      public   site imagery, video thumbnails, event posters, founder portrait
--                              write: content / media / events managers
--   avatars           public   member avatars; write: own folder  <uid>/...
--   testimony-images  private  testimony photos; write: own folder <uid>/...;
--                              read: owner, prayer moderators, and ANYONE for images
--                              attached to a published testimony (use createSignedUrl)
--   member-resources  private  member downloads; read: whoever can see the matching
--                              member_resources row (audience-aware); write: content managers
-- =============================================================================

-- Helper used by the testimony-images read policy (lives in public so it exists
-- regardless of storage; harmless without it).
create or replace function public.is_public_testimony_image(object_name text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.testimonies t
    where t.image_path = object_name
      and t.status = 'approved' and t.consent_to_publish
      and t.published_at is not null and t.published_at <= now()
  )
$$;
grant execute on function public.is_public_testimony_image(text) to anon, authenticated, service_role;

do $storage$
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise notice 'storage schema not present - skipping bucket and storage policy setup';
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
    ('public-media',     'public-media',     true,  10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif', 'image/svg+xml']),
    ('avatars',          'avatars',          true,   2097152, array['image/jpeg', 'image/png', 'image/webp']),
    ('testimony-images', 'testimony-images', false,  5242880, array['image/jpeg', 'image/png', 'image/webp']),
    ('member-resources', 'member-resources', false, 52428800, null)
  on conflict (id) do update
    set public = excluded.public,
        file_size_limit = excluded.file_size_limit,
        allowed_mime_types = excluded.allowed_mime_types;

  -- ---------------------------------------------------------------- public-media
  execute 'drop policy if exists "jrtv public-media read" on storage.objects';
  execute $p$create policy "jrtv public-media read" on storage.objects
    for select to anon, authenticated using (bucket_id = 'public-media')$p$;

  execute 'drop policy if exists "jrtv public-media staff insert" on storage.objects';
  execute $p$create policy "jrtv public-media staff insert" on storage.objects
    for insert to authenticated with check (
      bucket_id = 'public-media'
      and (public.can_manage_content() or public.can_manage_media() or public.can_manage_events()))$p$;

  execute 'drop policy if exists "jrtv public-media staff update" on storage.objects';
  execute $p$create policy "jrtv public-media staff update" on storage.objects
    for update to authenticated using (
      bucket_id = 'public-media'
      and (public.can_manage_content() or public.can_manage_media() or public.can_manage_events()))$p$;

  execute 'drop policy if exists "jrtv public-media staff delete" on storage.objects';
  execute $p$create policy "jrtv public-media staff delete" on storage.objects
    for delete to authenticated using (
      bucket_id = 'public-media'
      and (public.can_manage_content() or public.can_manage_media() or public.can_manage_events()))$p$;

  -- ---------------------------------------------------------------- avatars
  execute 'drop policy if exists "jrtv avatars read" on storage.objects';
  execute $p$create policy "jrtv avatars read" on storage.objects
    for select to anon, authenticated using (bucket_id = 'avatars')$p$;

  execute 'drop policy if exists "jrtv avatars own insert" on storage.objects';
  execute $p$create policy "jrtv avatars own insert" on storage.objects
    for insert to authenticated with check (
      bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;

  execute 'drop policy if exists "jrtv avatars own update" on storage.objects';
  execute $p$create policy "jrtv avatars own update" on storage.objects
    for update to authenticated using (
      bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;

  execute 'drop policy if exists "jrtv avatars own delete" on storage.objects';
  execute $p$create policy "jrtv avatars own delete" on storage.objects
    for delete to authenticated using (
      bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;

  -- ---------------------------------------------------------------- testimony-images
  execute 'drop policy if exists "jrtv testimony-images read" on storage.objects';
  execute $p$create policy "jrtv testimony-images read" on storage.objects
    for select to anon, authenticated using (
      bucket_id = 'testimony-images'
      and (
        (storage.foldername(name))[1] = (select auth.uid())::text
        or public.can_manage_prayer()
        or public.is_public_testimony_image(name)
      ))$p$;

  execute 'drop policy if exists "jrtv testimony-images own insert" on storage.objects';
  execute $p$create policy "jrtv testimony-images own insert" on storage.objects
    for insert to authenticated with check (
      bucket_id = 'testimony-images' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;

  execute 'drop policy if exists "jrtv testimony-images own or moderator delete" on storage.objects';
  execute $p$create policy "jrtv testimony-images own or moderator delete" on storage.objects
    for delete to authenticated using (
      bucket_id = 'testimony-images'
      and ((storage.foldername(name))[1] = (select auth.uid())::text or public.can_manage_prayer()))$p$;

  -- ---------------------------------------------------------------- member-resources
  execute 'drop policy if exists "jrtv member-resources read" on storage.objects';
  execute $p$create policy "jrtv member-resources read" on storage.objects
    for select to authenticated using (
      bucket_id = 'member-resources'
      and (public.can_manage_content()
           or exists (select 1 from public.member_resources r where r.storage_path = objects.name)))$p$;

  execute 'drop policy if exists "jrtv member-resources staff insert" on storage.objects';
  execute $p$create policy "jrtv member-resources staff insert" on storage.objects
    for insert to authenticated with check (bucket_id = 'member-resources' and public.can_manage_content())$p$;

  execute 'drop policy if exists "jrtv member-resources staff update" on storage.objects';
  execute $p$create policy "jrtv member-resources staff update" on storage.objects
    for update to authenticated using (bucket_id = 'member-resources' and public.can_manage_content())$p$;

  execute 'drop policy if exists "jrtv member-resources staff delete" on storage.objects';
  execute $p$create policy "jrtv member-resources staff delete" on storage.objects
    for delete to authenticated using (bucket_id = 'member-resources' and public.can_manage_content())$p$;
end
$storage$;
