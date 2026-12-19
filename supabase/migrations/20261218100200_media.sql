-- =============================================================================
-- 20261218100200_media.sql
-- Media centre: video categories, videos (YouTube-backed), member favourites,
-- full-text search RPC and related-videos RPC.
-- =============================================================================

create table public.video_categories (
  id            uuid primary key default gen_random_uuid(),
  slug          text not null unique check (public.is_valid_slug(slug)),
  name          text not null check (char_length(name) between 1 and 100),
  description   text check (char_length(description) <= 2000),
  sort_order    integer not null default 0,
  show_on_home  boolean not null default false,   -- part of the homepage "Watch and grow" strip
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index video_categories_sort_idx on public.video_categories (sort_order, name);

create table public.videos (
  id                uuid primary key default gen_random_uuid(),
  slug              text not null unique check (public.is_valid_slug(slug)),
  title             text not null check (char_length(title) between 1 and 200),
  summary           text check (char_length(summary) <= 500),
  description       text check (char_length(description) <= 20000),
  -- 11-char YouTube id. NULL = placeholder / not yet available (UI shows "coming soon").
  youtube_video_id  text check (youtube_video_id ~ '^[A-Za-z0-9_-]{11}$'),
  youtube_url       text check (youtube_url is null or public.is_valid_https_url(youtube_url)),
  thumbnail_url     text check (thumbnail_url is null or public.is_valid_https_url(thumbnail_url)),
  category_id       uuid references public.video_categories (id) on delete set null,
  speaker           text check (char_length(speaker) <= 150),
  duration_seconds  integer check (duration_seconds >= 0),
  recorded_on       date,
  is_published      boolean not null default false,
  published_at      timestamptz,            -- public once is_published AND published_at <= now()
  is_featured       boolean not null default false,
  is_placeholder    boolean not null default false,  -- seed/demo content awaiting real media
  created_by        uuid references auth.users (id) on delete set null,
  search            tsvector generated always as (
                      setweight(to_tsvector('english'::regconfig, coalesce(title, '')), 'A') ||
                      setweight(to_tsvector('english'::regconfig, coalesce(speaker, '')), 'B') ||
                      setweight(to_tsvector('english'::regconfig, coalesce(summary, '')), 'B') ||
                      setweight(to_tsvector('english'::regconfig, coalesce(description, '')), 'C')
                    ) stored,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint videos_published_requires_date check (not is_published or published_at is not null)
);
create index videos_category_published_idx on public.videos (category_id, published_at desc) where is_published;
create index videos_published_idx on public.videos (published_at desc) where is_published;
create index videos_featured_idx on public.videos (published_at desc) where is_featured and is_published;
create index videos_search_idx on public.videos using gin (search);

create table public.video_favourites (
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  video_id    uuid not null references public.videos (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (user_id, video_id)
);
create index video_favourites_video_idx on public.video_favourites (video_id);
create index video_favourites_user_created_idx on public.video_favourites (user_id, created_at desc);

alter table public.video_categories enable row level security;
alter table public.videos enable row level security;
alter table public.video_favourites enable row level security;

-- ---------------------------------------------------------------- policies
create policy "video_categories: public read active"
  on public.video_categories for select
  to anon, authenticated
  using (is_active or (select public.can_manage_media()));

create policy "video_categories: media managers write"
  on public.video_categories for all
  to authenticated
  using ((select public.can_manage_media()))
  with check ((select public.can_manage_media()));

create policy "videos: public read published"
  on public.videos for select
  to anon, authenticated
  using ((is_published and published_at <= now()) or (select public.can_manage_media()));

create policy "videos: media managers insert"
  on public.videos for insert
  to authenticated
  with check ((select public.can_manage_media()));

create policy "videos: media managers update"
  on public.videos for update
  to authenticated
  using ((select public.can_manage_media()))
  with check ((select public.can_manage_media()));

create policy "videos: media managers delete"
  on public.videos for delete
  to authenticated
  using ((select public.can_manage_media()));

create policy "video_favourites: read own"
  on public.video_favourites for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy "video_favourites: add own (visible videos only)"
  on public.video_favourites for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.videos v where v.id = video_id)  -- evaluated under videos RLS
  );

create policy "video_favourites: remove own"
  on public.video_favourites for delete
  to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------- triggers
create or replace function public.tg_videos_defaults()
returns trigger
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(new.created_by, auth.uid());
  else
    new.created_by := old.created_by;
  end if;
  -- publishing without a date publishes now
  if new.is_published and new.published_at is null then
    new.published_at := now();
  end if;
  -- derive the YouTube id from a pasted URL when the id was not supplied
  if new.youtube_video_id is null and new.youtube_url is not null then
    new.youtube_video_id := substring(new.youtube_url from '(?:youtu\.be/|v=|/embed/|/shorts/|/live/)([A-Za-z0-9_-]{11})');
  end if;
  return new;
end
$$;

create trigger videos_defaults
  before insert or update on public.videos
  for each row execute function public.tg_videos_defaults();

create trigger videos_updated_at
  before update on public.videos
  for each row execute function public.tg_set_updated_at();
create trigger video_categories_updated_at
  before update on public.video_categories
  for each row execute function public.tg_set_updated_at();

create trigger videos_audit
  after insert or update or delete on public.videos
  for each row execute function public.tg_audit('media', 'title');
create trigger video_categories_audit
  after insert or update or delete on public.video_categories
  for each row execute function public.tg_audit('media', 'name');

-- ---------------------------------------------------------------- RPCs
-- Public search. SECURITY INVOKER (RLS applies) and additionally restricted to
-- published videos so staff see the same results as visitors.
-- Returns SETOF videos, so PostgREST embedding works:
--   supabase.rpc('search_videos', { q, category_slug, result_limit, result_offset }, { count: 'exact' })
--           .select('*, category:video_categories(slug,name)')
create or replace function public.search_videos(
  q              text default null,
  category_slug  text default null,
  result_limit   integer default 24,
  result_offset  integer default 0
)
returns setof public.videos
language sql stable
set search_path = ''
as $$
  with params as (
    select nullif(btrim(search_videos.q), '') as term,
           nullif(btrim(search_videos.category_slug), '') as cat
  ), query as (
    select p.term, p.cat,
           case when p.term is null then null else websearch_to_tsquery('english'::regconfig, p.term) end as tsq,
           case when p.term is null then null
                else '%' || replace(replace(replace(p.term, '\', '\\'), '%', '\%'), '_', '\_') || '%' end as pattern
    from params p
  )
  select v.*
  from public.videos v
  cross join query qq
  left join public.video_categories c on c.id = v.category_id
  where v.is_published
    and v.published_at <= now()
    and (qq.cat is null or c.slug = qq.cat)
    and (qq.term is null or v.search @@ qq.tsq or v.title ilike qq.pattern or v.speaker ilike qq.pattern)
  order by
    case when qq.term is null then 0 else ts_rank(v.search, qq.tsq) end desc,
    v.published_at desc,
    v.id
  limit least(greatest(coalesce(search_videos.result_limit, 24), 1), 100)
  offset greatest(coalesce(search_videos.result_offset, 0), 0)
$$;

-- Related videos: same category first, then most recent.
create or replace function public.get_related_videos(target_video_id uuid, result_limit integer default 6)
returns setof public.videos
language sql stable
set search_path = ''
as $$
  select v.*
  from public.videos v
  left join public.videos t on t.id = get_related_videos.target_video_id
  where v.is_published
    and v.published_at <= now()
    and v.id <> get_related_videos.target_video_id
  order by (v.category_id is not distinct from t.category_id and t.category_id is not null) desc,
           v.published_at desc
  limit least(greatest(coalesce(get_related_videos.result_limit, 6), 1), 50)
$$;

-- ---------------------------------------------------------------- privileges
revoke all on public.video_categories, public.videos, public.video_favourites from anon, authenticated;
grant select on public.video_categories, public.videos to anon;
grant select, insert, update, delete on public.video_categories, public.videos to authenticated;
grant select, insert, delete on public.video_favourites to authenticated;
grant all on public.video_categories, public.videos, public.video_favourites to service_role;

revoke execute on function public.tg_videos_defaults() from public, anon, authenticated;
grant execute on function public.search_videos(text, text, integer, integer) to anon, authenticated, service_role;
grant execute on function public.get_related_videos(uuid, integer) to anon, authenticated, service_role;
