-- =============================================================================
-- 20261218100500_community_content.sql
-- Newsletter subscribers, contact submissions, announcements, member resources,
-- and admin-editable site content (key -> jsonb).
-- =============================================================================

-- ---------------------------------------------------------------- newsletter
create table public.newsletter_subscribers (
  id                 uuid primary key default gen_random_uuid(),
  email              text not null check (public.is_valid_email(email)),
  full_name          text check (char_length(full_name) <= 150),
  user_id            uuid default auth.uid() references auth.users (id) on delete set null,
  status             public.newsletter_status not null default 'subscribed',
  source             text not null default 'website' check (source ~ '^[a-z0-9_-]{1,50}$'),
  consent_at         timestamptz not null default now(),
  unsubscribe_token  uuid not null default gen_random_uuid() unique,
  unsubscribed_at    timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
-- emails are stored lower-cased (trigger), so a plain unique index is case-insensitive
create unique index newsletter_subscribers_email_key on public.newsletter_subscribers (email);
create index newsletter_subscribers_status_idx on public.newsletter_subscribers (status, created_at desc);

alter table public.newsletter_subscribers enable row level security;

create policy "newsletter_subscribers: anyone subscribes"
  on public.newsletter_subscribers for insert
  to anon, authenticated
  with check (status = 'subscribed' and user_id is not distinct from (select auth.uid()));

create policy "newsletter_subscribers: member managers read"
  on public.newsletter_subscribers for select to authenticated
  using ((select public.can_manage_members()));
create policy "newsletter_subscribers: member managers update"
  on public.newsletter_subscribers for update to authenticated
  using ((select public.can_manage_members()))
  with check ((select public.can_manage_members()));
create policy "newsletter_subscribers: member managers delete"
  on public.newsletter_subscribers for delete to authenticated
  using ((select public.can_manage_members()));

create or replace function public.tg_newsletter_protect()
returns trigger
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
begin
  new.email := lower(btrim(new.email));
  new.full_name := nullif(btrim(new.full_name), '');
  if tg_op = 'INSERT' and public.is_client_role() and not public.can_manage_members() then
    new.user_id := auth.uid();
    new.status := 'subscribed';
    new.consent_at := now();
    new.unsubscribe_token := gen_random_uuid();
    new.unsubscribed_at := null;
    new.created_at := now();
  end if;
  if tg_op = 'UPDATE' then
    new.unsubscribe_token := old.unsubscribe_token;
    if new.status = 'unsubscribed' and old.status <> 'unsubscribed' then
      new.unsubscribed_at := now();
    elsif new.status = 'subscribed' and old.status <> 'subscribed' then
      new.unsubscribed_at := null;
      new.consent_at := now();
    end if;
  end if;
  return new;
end
$$;

create trigger newsletter_protect
  before insert or update on public.newsletter_subscribers
  for each row execute function public.tg_newsletter_protect();

create or replace function public.tg_newsletter_notify()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if new.status = 'subscribed' and (tg_op = 'INSERT' or old.status <> 'subscribed') then
    perform public.enqueue_email(
      'newsletter_welcome', new.email, new.full_name,
      jsonb_build_object('unsubscribe_token', new.unsubscribe_token),
      'newsletter_subscribers', new.id
    );
  end if;
  return null;
end
$$;

create trigger newsletter_notify
  after insert or update of status on public.newsletter_subscribers
  for each row execute function public.tg_newsletter_notify();

create trigger newsletter_updated_at
  before update on public.newsletter_subscribers
  for each row execute function public.tg_set_updated_at();
create trigger newsletter_audit
  after insert or update or delete on public.newsletter_subscribers
  for each row execute function public.tg_audit('newsletter');

-- Preferred signup path: idempotent, never reveals whether an address is already
-- on the list, re-subscribes a previously unsubscribed address.
create or replace function public.subscribe_newsletter(email text, full_name text default null, source text default 'website')
returns void
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  _email text := lower(btrim(subscribe_newsletter.email));
begin
  if not public.is_valid_email(_email) then
    raise exception 'Please enter a valid email address' using errcode = '22023';
  end if;
  insert into public.newsletter_subscribers (email, full_name, user_id, source)
  values (_email, left(nullif(btrim(subscribe_newsletter.full_name), ''), 150), auth.uid(),
          coalesce(nullif(subscribe_newsletter.source, ''), 'website'))
  on conflict (email) do update
     set status = 'subscribed',
         full_name = coalesce(public.newsletter_subscribers.full_name, excluded.full_name),
         user_id = coalesce(public.newsletter_subscribers.user_id, excluded.user_id);
end
$$;

-- Used by the unsubscribe link in emails (works for anonymous visitors).
create or replace function public.unsubscribe_newsletter(token uuid)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  update public.newsletter_subscribers
     set status = 'unsubscribed'
   where unsubscribe_token = unsubscribe_newsletter.token and status = 'subscribed';
  return found;
end
$$;

-- ---------------------------------------------------------------- contact
create table public.contact_submissions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid default auth.uid() references auth.users (id) on delete set null,
  full_name    text not null check (char_length(btrim(full_name)) between 1 and 150),
  email        text not null check (public.is_valid_email(email)),
  phone        text check (phone is null or public.is_valid_phone(phone)),
  subject      text check (char_length(subject) <= 200),
  message      text not null check (char_length(btrim(message)) between 5 and 5000),
  status       public.contact_status not null default 'new',
  handled_by   uuid references auth.users (id) on delete set null,
  handled_at   timestamptz,
  staff_notes  text check (char_length(staff_notes) <= 5000),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index contact_submissions_status_idx on public.contact_submissions (status, created_at desc);

alter table public.contact_submissions enable row level security;

create policy "contact_submissions: anyone submits"
  on public.contact_submissions for insert
  to anon, authenticated
  with check (status = 'new' and user_id is not distinct from (select auth.uid())
              and handled_by is null and staff_notes is null);

create policy "contact_submissions: member managers read"
  on public.contact_submissions for select to authenticated
  using ((select public.can_manage_members()));
create policy "contact_submissions: member managers update"
  on public.contact_submissions for update to authenticated
  using ((select public.can_manage_members()))
  with check ((select public.can_manage_members()));
create policy "contact_submissions: member managers delete"
  on public.contact_submissions for delete to authenticated
  using ((select public.can_manage_members()));

create or replace function public.tg_contact_protect()
returns trigger
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
begin
  new.email := lower(btrim(new.email));
  if tg_op = 'INSERT' then
    if public.is_client_role() then
      new.user_id := auth.uid();
      new.status := 'new';
      new.handled_by := null;
      new.handled_at := null;
      new.staff_notes := null;
      new.created_at := now();
    end if;
    return new;
  end if;
  if public.is_client_role() then
    new.user_id := old.user_id;
    new.full_name := old.full_name;
    new.email := old.email;
    new.phone := old.phone;
    new.subject := old.subject;
    new.message := old.message;
    new.created_at := old.created_at;
  end if;
  if new.status is distinct from old.status then
    new.handled_by := coalesce(auth.uid(), new.handled_by);
    new.handled_at := now();
  end if;
  return new;
end
$$;

create trigger contact_protect
  before insert or update on public.contact_submissions
  for each row execute function public.tg_contact_protect();
create trigger contact_updated_at
  before update on public.contact_submissions
  for each row execute function public.tg_set_updated_at();
create trigger contact_audit
  after insert or update or delete on public.contact_submissions
  for each row execute function public.tg_audit('contact', 'subject');

-- ---------------------------------------------------------------- announcements
create table public.announcements (
  id            uuid primary key default gen_random_uuid(),
  title         text not null check (char_length(title) between 1 and 200),
  body          text check (char_length(body) <= 20000),
  audience      public.content_audience not null default 'members',
  is_published  boolean not null default false,
  published_at  timestamptz,
  expires_at    timestamptz,
  is_pinned     boolean not null default false,
  created_by    uuid references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint announcements_published_requires_date check (not is_published or published_at is not null)
);
create index announcements_feed_idx on public.announcements (audience, published_at desc) where is_published;

-- ---------------------------------------------------------------- member resources
create table public.member_resources (
  id             uuid primary key default gen_random_uuid(),
  title          text not null check (char_length(title) between 1 and 200),
  description    text check (char_length(description) <= 5000),
  resource_type  public.resource_type not null default 'link',
  url            text check (url is null or public.is_valid_https_url(url)),
  storage_path   text check (char_length(storage_path) <= 500),  -- path in the 'member-resources' bucket
  audience       public.content_audience not null default 'members',
  is_published   boolean not null default false,
  sort_order     integer not null default 0,
  created_by     uuid references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint member_resources_has_target check (url is not null or storage_path is not null)
);
create index member_resources_published_idx on public.member_resources (sort_order, created_at desc) where is_published;

-- ---------------------------------------------------------------- site content
create table public.site_content (
  key             text primary key check (key ~ '^[a-z0-9][a-z0-9_.-]{1,99}$'),
  value           jsonb not null default '{}'::jsonb,
  description     text check (char_length(description) <= 500),  -- admin help text
  is_placeholder  boolean not null default false,  -- true until the ministry supplies real copy
  updated_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

alter table public.announcements enable row level security;
alter table public.member_resources enable row level security;
alter table public.site_content enable row level security;

-- ---------------------------------------------------------------- partner helper
-- (partners table is created in the giving migration; the function body is
-- resolved at call time, so it is safe to define here with plpgsql.)
create or replace function public.is_active_partner()
returns boolean
language plpgsql stable security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if auth.uid() is null or to_regclass('public.partners') is null then
    return false;
  end if;
  return exists (select 1 from public.partners p where p.user_id = auth.uid() and p.status = 'active');
end
$$;

create or replace function public.can_see_audience(_audience public.content_audience)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select case _audience
    when 'public' then true
    when 'members' then auth.uid() is not null
    when 'partners' then public.is_active_partner() or public.is_staff()
    else false
  end
$$;

create policy "announcements: audience read published"
  on public.announcements for select
  to anon, authenticated
  using (
    (is_published and published_at <= now() and (expires_at is null or expires_at > now())
     and public.can_see_audience(audience))
    or (select public.can_manage_content())
  );
create policy "announcements: content managers write"
  on public.announcements for all to authenticated
  using ((select public.can_manage_content()))
  with check ((select public.can_manage_content()));

create policy "member_resources: audience read published"
  on public.member_resources for select
  to anon, authenticated
  using ((is_published and public.can_see_audience(audience)) or (select public.can_manage_content()));
create policy "member_resources: content managers write"
  on public.member_resources for all to authenticated
  using ((select public.can_manage_content()))
  with check ((select public.can_manage_content()));

create policy "site_content: public read"
  on public.site_content for select
  to anon, authenticated
  using (true);
create policy "site_content: content managers write"
  on public.site_content for all to authenticated
  using ((select public.can_manage_content()))
  with check ((select public.can_manage_content()));

create or replace function public.tg_content_authorship()
returns trigger
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
declare
  _row jsonb := to_jsonb(new);
begin
  -- shared by announcements / member_resources (created_by) and site_content (updated_by)
  if _row ? 'created_by' then
    if tg_op = 'INSERT' then
      new := jsonb_populate_record(new, jsonb_build_object('created_by', coalesce(_row ->> 'created_by', auth.uid()::text)));
    else
      new := jsonb_populate_record(new, jsonb_build_object('created_by', to_jsonb(old) ->> 'created_by'));
    end if;
  end if;
  if _row ? 'updated_by' and auth.uid() is not null then
    new := jsonb_populate_record(new, jsonb_build_object('updated_by', auth.uid()));
  end if;
  if _row ? 'is_published' and (_row ->> 'is_published')::boolean and _row ->> 'published_at' is null then
    new := jsonb_populate_record(new, jsonb_build_object('published_at', now()));
  end if;
  return new;
end
$$;

create trigger announcements_authorship before insert or update on public.announcements
  for each row execute function public.tg_content_authorship();
create trigger member_resources_authorship before insert or update on public.member_resources
  for each row execute function public.tg_content_authorship();
create trigger site_content_authorship before insert or update on public.site_content
  for each row execute function public.tg_content_authorship();

create trigger announcements_updated_at before update on public.announcements
  for each row execute function public.tg_set_updated_at();
create trigger member_resources_updated_at before update on public.member_resources
  for each row execute function public.tg_set_updated_at();
create trigger site_content_updated_at before update on public.site_content
  for each row execute function public.tg_set_updated_at();

create trigger announcements_audit after insert or update or delete on public.announcements
  for each row execute function public.tg_audit('content', 'title');
create trigger member_resources_audit after insert or update or delete on public.member_resources
  for each row execute function public.tg_audit('content', 'title');
create trigger site_content_audit after insert or update or delete on public.site_content
  for each row execute function public.tg_audit('content', 'key');

-- ---------------------------------------------------------------- privileges
revoke all on public.newsletter_subscribers, public.contact_submissions, public.announcements,
              public.member_resources, public.site_content from anon, authenticated;
grant insert on public.newsletter_subscribers, public.contact_submissions to anon;
grant select on public.announcements, public.member_resources, public.site_content to anon;
grant select, insert, update, delete on public.newsletter_subscribers, public.contact_submissions,
      public.announcements, public.member_resources, public.site_content to authenticated;
grant all on public.newsletter_subscribers, public.contact_submissions, public.announcements,
      public.member_resources, public.site_content to service_role;

revoke execute on function public.tg_newsletter_protect() from public, anon, authenticated;
revoke execute on function public.tg_newsletter_notify() from public, anon, authenticated;
revoke execute on function public.tg_contact_protect() from public, anon, authenticated;
revoke execute on function public.tg_content_authorship() from public, anon, authenticated;
grant execute on function public.subscribe_newsletter(text, text, text) to anon, authenticated, service_role;
grant execute on function public.unsubscribe_newsletter(uuid) to anon, authenticated, service_role;
