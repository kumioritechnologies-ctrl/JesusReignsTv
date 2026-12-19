-- =============================================================================
-- 20261218100400_prayer_testimonies.sql
-- Prayer requests (never public), staff prayer notes, testimonies (public only
-- once approved AND consented, through the display-safe view public_testimonies).
-- =============================================================================

-- ---------------------------------------------------------------- prayer requests
create table public.prayer_requests (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid default auth.uid() references auth.users (id) on delete set null,
  name                  text check (char_length(name) <= 150),           -- optional
  email                 text check (email is null or public.is_valid_email(email)),  -- optional
  category              public.prayer_category not null default 'other',
  request               text not null check (char_length(btrim(request)) between 3 and 5000),
  follow_up_permitted   boolean not null default false,
  -- "submit privately": only pastoral leadership (ministry_admin/super_admin) sees it,
  -- not the wider prayer team.
  is_confidential       boolean not null default false,
  privacy_consent       boolean not null default false check (privacy_consent),
  status                public.prayer_status not null default 'pending',
  assigned_to           uuid references auth.users (id) on delete set null,
  reviewed_by           uuid references auth.users (id) on delete set null,
  reviewed_at           timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create index prayer_requests_status_created_idx on public.prayer_requests (status, created_at desc);
create index prayer_requests_user_idx on public.prayer_requests (user_id);
create index prayer_requests_assigned_idx on public.prayer_requests (assigned_to) where assigned_to is not null;

-- Internal staff notes, kept out of prayer_requests so the submitter never sees them.
create table public.prayer_request_notes (
  id                 uuid primary key default gen_random_uuid(),
  prayer_request_id  uuid not null references public.prayer_requests (id) on delete cascade,
  author_id          uuid default auth.uid() references auth.users (id) on delete set null,
  note               text not null check (char_length(btrim(note)) between 1 and 5000),
  created_at         timestamptz not null default now()
);
create index prayer_request_notes_request_idx on public.prayer_request_notes (prayer_request_id, created_at);

alter table public.prayer_requests enable row level security;
alter table public.prayer_request_notes enable row level security;

-- Staff visibility of a single prayer request (prayer team, minus confidential ones).
create or replace function public.can_view_prayer_request(_is_confidential boolean)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select case when _is_confidential then public.can_view_confidential_prayer()
              else public.can_manage_prayer() end
$$;

-- Anyone may submit. Insert WITHOUT reading back (anon has no SELECT).
create policy "prayer_requests: anyone submits"
  on public.prayer_requests for insert
  to anon, authenticated
  with check (
    status = 'pending'
    and user_id is not distinct from (select auth.uid())
    and assigned_to is null and reviewed_by is null and reviewed_at is null
  );

create policy "prayer_requests: submitter or prayer staff read"
  on public.prayer_requests for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or public.can_view_prayer_request(is_confidential)
  );

create policy "prayer_requests: prayer staff update"
  on public.prayer_requests for update
  to authenticated
  using (public.can_view_prayer_request(is_confidential))
  with check (public.can_view_prayer_request(is_confidential));

-- The submitter may withdraw (delete) their own request; leadership may delete any.
create policy "prayer_requests: submitter or leadership delete"
  on public.prayer_requests for delete
  to authenticated
  using (user_id = (select auth.uid()) or (select public.can_view_confidential_prayer()));

create policy "prayer_request_notes: prayer staff read"
  on public.prayer_request_notes for select to authenticated
  using (exists (
    select 1 from public.prayer_requests pr
    where pr.id = prayer_request_id and public.can_view_prayer_request(pr.is_confidential)
  ));

create policy "prayer_request_notes: prayer staff add"
  on public.prayer_request_notes for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and exists (
      select 1 from public.prayer_requests pr
      where pr.id = prayer_request_id and public.can_view_prayer_request(pr.is_confidential)
    )
  );

create policy "prayer_request_notes: author or leadership delete"
  on public.prayer_request_notes for delete to authenticated
  using (
    (author_id = (select auth.uid()) and (select public.can_manage_prayer()))
    or (select public.can_view_confidential_prayer())
  );

create or replace function public.tg_prayer_requests_protect()
returns trigger
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
begin
  new.email := nullif(lower(btrim(new.email)), '');
  new.name := nullif(btrim(new.name), '');

  if tg_op = 'INSERT' then
    if public.is_client_role() then
      -- whatever the client sent, a new request starts in the safe state
      new.user_id := auth.uid();
      new.status := 'pending';
      new.assigned_to := null;
      new.reviewed_by := null;
      new.reviewed_at := null;
      new.created_at := now();
    end if;
    return new;
  end if;

  -- UPDATE (only prayer staff reach this, per RLS): submitter content is immutable
  if public.is_client_role() then
    new.id := old.id;
    new.user_id := old.user_id;
    new.name := old.name;
    new.email := old.email;
    new.category := old.category;
    new.request := old.request;
    new.follow_up_permitted := old.follow_up_permitted;
    new.privacy_consent := old.privacy_consent;
    new.created_at := old.created_at;
    -- only leadership may change confidentiality
    if new.is_confidential is distinct from old.is_confidential
       and not public.can_view_confidential_prayer() then
      new.is_confidential := old.is_confidential;
    end if;
  end if;
  if new.status is distinct from old.status then
    new.reviewed_by := coalesce(auth.uid(), new.reviewed_by);
    new.reviewed_at := now();
  end if;
  return new;
end
$$;

create trigger prayer_requests_protect
  before insert or update on public.prayer_requests
  for each row execute function public.tg_prayer_requests_protect();

create or replace function public.tg_prayer_request_notes_protect()
returns trigger
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
begin
  if public.is_client_role() then
    new.author_id := auth.uid();
    new.created_at := now();
  end if;
  return new;
end
$$;

create trigger prayer_request_notes_protect
  before insert on public.prayer_request_notes
  for each row execute function public.tg_prayer_request_notes_protect();

-- Confirmation email (to the given email, else the signed-in member's email).
create or replace function public.tg_prayer_requests_notify()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  _email text := new.email;
  _name text := new.name;
begin
  if _email is null and new.user_id is not null then
    select p.email, coalesce(_name, p.first_name) into _email, _name
      from public.profiles p where p.id = new.user_id;
  end if;
  if _email is not null then
    perform public.enqueue_email(
      'prayer_request_received', _email, _name,
      jsonb_build_object('prayer_request_id', new.id, 'category', new.category,
                         'follow_up_permitted', new.follow_up_permitted),
      'prayer_requests', new.id, 'prayer_request:' || new.id::text
    );
  end if;
  return null;
end
$$;

create trigger prayer_requests_notify
  after insert on public.prayer_requests
  for each row execute function public.tg_prayer_requests_notify();

create trigger prayer_requests_updated_at
  before update on public.prayer_requests
  for each row execute function public.tg_set_updated_at();

create trigger prayer_requests_audit
  after insert or update or delete on public.prayer_requests
  for each row execute function public.tg_audit('prayer');
create trigger prayer_request_notes_audit
  after insert or delete on public.prayer_request_notes
  for each row execute function public.tg_audit('prayer');

-- ---------------------------------------------------------------- testimonies
create table public.testimonies (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid default auth.uid() references auth.users (id) on delete set null,
  submitter_name      text not null check (char_length(btrim(submitter_name)) between 1 and 150),
  email               text check (email is null or public.is_valid_email(email)),
  title               text check (char_length(title) <= 200),
  body                text not null check (char_length(btrim(body)) between 20 and 10000),
  -- storage path inside the private 'testimony-images' bucket (uploaded by signed-in members)
  image_path          text check (char_length(image_path) <= 500),
  video_url           text check (video_url is null or public.is_valid_https_url(video_url)),
  consent_to_publish  boolean not null default false,
  name_display        public.name_display_preference not null default 'first_name_only',
  status              public.testimony_status not null default 'pending',
  review_note         text check (char_length(review_note) <= 2000),  -- visible to the submitter
  reviewed_by         uuid references auth.users (id) on delete set null,
  reviewed_at         timestamptz,
  published_at        timestamptz,
  is_featured         boolean not null default false,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  -- a testimony can never be approved without the author's consent
  constraint testimonies_approval_requires_consent check (status <> 'approved' or consent_to_publish)
);
create index testimonies_status_created_idx on public.testimonies (status, created_at desc);
create index testimonies_public_idx on public.testimonies (published_at desc)
  where status = 'approved' and consent_to_publish;
create index testimonies_user_idx on public.testimonies (user_id);

alter table public.testimonies enable row level security;

create policy "testimonies: anyone submits"
  on public.testimonies for insert
  to anon, authenticated
  with check (
    status = 'pending'
    and user_id is not distinct from (select auth.uid())
    and reviewed_by is null and reviewed_at is null and published_at is null
    and not is_featured
    -- anonymous visitors cannot attach uploaded images (uploads require sign-in)
    and (image_path is null or (select auth.uid()) is not null)
  );

-- No anon SELECT on the table: the public reads public_testimonies (below).
create policy "testimonies: submitter or moderators read"
  on public.testimonies for select
  to authenticated
  using (user_id = (select auth.uid()) or (select public.can_manage_prayer()));

create policy "testimonies: submitter edits while pending, moderators always"
  on public.testimonies for update
  to authenticated
  using ((user_id = (select auth.uid()) and status = 'pending') or (select public.can_manage_prayer()))
  with check ((user_id = (select auth.uid()) and status = 'pending') or (select public.can_manage_prayer()));

create policy "testimonies: submitter or moderators delete"
  on public.testimonies for delete
  to authenticated
  using (user_id = (select auth.uid()) or (select public.can_manage_prayer()));

create or replace function public.tg_testimonies_protect()
returns trigger
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
declare
  _moderator boolean := (not public.is_client_role()) or public.can_manage_prayer();
begin
  new.email := nullif(lower(btrim(new.email)), '');
  new.submitter_name := btrim(new.submitter_name);

  if tg_op = 'INSERT' then
    if public.is_client_role() then
      new.user_id := auth.uid();
      new.status := 'pending';
      new.review_note := null;
      new.reviewed_by := null;
      new.reviewed_at := null;
      new.published_at := null;
      new.is_featured := false;
      new.created_at := now();
    end if;
    -- an uploaded image must live in the submitter's own folder: <uid>/<file>
    if new.image_path is not null and public.is_client_role()
       and split_part(new.image_path, '/', 1) <> coalesce(auth.uid()::text, '') then
      raise exception 'image_path must be inside your own upload folder' using errcode = '42501';
    end if;
    -- rows created already approved (service_role imports / admin tooling) are published now
    if new.status = 'approved' and new.published_at is null then
      new.published_at := now();
    end if;
    return new;
  end if;

  -- UPDATE
  if not _moderator then
    -- submitter editing a pending testimony: moderation fields frozen
    new.id := old.id;
    new.user_id := old.user_id;
    new.status := old.status;
    new.review_note := old.review_note;
    new.reviewed_by := old.reviewed_by;
    new.reviewed_at := old.reviewed_at;
    new.published_at := old.published_at;
    new.is_featured := old.is_featured;
    new.created_at := old.created_at;
    if new.image_path is distinct from old.image_path and new.image_path is not null
       and split_part(new.image_path, '/', 1) <> coalesce(auth.uid()::text, '') then
      raise exception 'image_path must be inside your own upload folder' using errcode = '42501';
    end if;
  elsif public.is_client_role() then
    -- moderators may not rewrite the author's words or consent choices
    new.user_id := old.user_id;
    new.submitter_name := old.submitter_name;
    new.email := old.email;
    new.body := old.body;
    new.consent_to_publish := old.consent_to_publish;
    new.name_display := old.name_display;
    new.created_at := old.created_at;
  end if;

  if new.status is distinct from old.status then
    new.reviewed_by := coalesce(auth.uid(), new.reviewed_by);
    new.reviewed_at := now();
    if new.status = 'approved' and new.published_at is null then
      new.published_at := now();
    end if;
  end if;
  return new;
end
$$;

create trigger testimonies_protect
  before insert or update on public.testimonies
  for each row execute function public.tg_testimonies_protect();

create or replace function public.tg_testimonies_notify()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  _email text := new.email;
begin
  if _email is null and new.user_id is not null then
    select p.email into _email from public.profiles p where p.id = new.user_id;
  end if;
  if _email is not null then
    perform public.enqueue_email(
      'testimony_received', _email, new.submitter_name,
      jsonb_build_object('testimony_id', new.id, 'title', new.title,
                         'consent_to_publish', new.consent_to_publish),
      'testimonies', new.id, 'testimony:' || new.id::text
    );
  end if;
  return null;
end
$$;

create trigger testimonies_notify
  after insert on public.testimonies
  for each row execute function public.tg_testimonies_notify();

create trigger testimonies_updated_at
  before update on public.testimonies
  for each row execute function public.tg_set_updated_at();

create trigger testimonies_audit
  after insert or update or delete on public.testimonies
  for each row execute function public.tg_audit('testimonies', 'title');

-- Display-safe public view. Deliberately NOT security_invoker: it runs as its
-- owner so visitors can read approved+consented testimonies without any access
-- to the base table (email, user_id, review fields stay hidden). The author's
-- name is rendered according to their name_display preference.
create view public.public_testimonies
with (security_barrier = true)
as
select
  t.id,
  case t.name_display
    when 'anonymous' then 'Anonymous'
    when 'first_name_only' then split_part(t.submitter_name, ' ', 1)
    else t.submitter_name
  end as display_name,
  t.title,
  t.body,
  t.image_path,
  t.video_url,
  t.is_featured,
  t.published_at
from public.testimonies t
where t.status = 'approved'
  and t.consent_to_publish
  and t.published_at is not null
  and t.published_at <= now();

-- ---------------------------------------------------------------- privileges
revoke all on public.prayer_requests, public.prayer_request_notes, public.testimonies, public.public_testimonies
  from anon, authenticated;
grant insert on public.prayer_requests, public.testimonies to anon;
grant select, insert, update, delete on public.prayer_requests, public.testimonies to authenticated;
grant select, insert, delete on public.prayer_request_notes to authenticated;
grant select on public.public_testimonies to anon, authenticated;
grant all on public.prayer_requests, public.prayer_request_notes, public.testimonies to service_role;
grant select on public.public_testimonies to service_role;

revoke execute on function public.tg_prayer_requests_protect() from public, anon, authenticated;
revoke execute on function public.tg_prayer_request_notes_protect() from public, anon, authenticated;
revoke execute on function public.tg_prayer_requests_notify() from public, anon, authenticated;
revoke execute on function public.tg_testimonies_protect() from public, anon, authenticated;
revoke execute on function public.tg_testimonies_notify() from public, anon, authenticated;
