-- =============================================================================
-- 20261219100000_security_audit_app_fixes.sql
-- Database part of the application-security audit of 2026-12-18 (see docs/SECURITY.md):
--   1. sec-app-checkout-no-rate-limit         checkout_attempts + take_checkout_slot(): create-checkout
--                                              refuses (429) once a caller IP or donor email has started
--                                              too many checkouts in the window
--   2. sec-app-site-content-url-unvalidated   site_content URL/image fields must be https:// URLs and no
--                                              string anywhere in a value may be a script-capable URL
-- =============================================================================

-- =============================================================================
-- 1. Checkout rate limiting
-- =============================================================================
-- One row per allowed checkout per bucket. Buckets are opaque strings chosen by create-checkout:
-- 'ip:<sha256 of the caller IP>' and 'email:<sha256 of the lower-cased donor email>'. No personal data is stored
-- in clear. Rows older than a day are purged by take_checkout_slot itself.
create table public.checkout_attempts (
  id            bigint generated always as identity primary key,
  bucket        text not null check (char_length(bucket) between 1 and 200),
  attempted_at  timestamptz not null default now()
);
create index checkout_attempts_bucket_time_idx on public.checkout_attempts (bucket, attempted_at);
create index checkout_attempts_time_idx on public.checkout_attempts (attempted_at);

alter table public.checkout_attempts enable row level security;
-- No policies: only the SECURITY DEFINER function below (and service_role for operations) touch it.
revoke all on public.checkout_attempts from public, anon, authenticated, service_role;
grant select, delete on public.checkout_attempts to service_role;

-- Atomically: if every bucket has had fewer than its limit of attempts in the last p_window_seconds, record one
-- attempt in each and return true; otherwise record nothing and return false. Concurrent calls for the same bucket
-- are serialised with transaction-scoped advisory locks (taken in a fixed order, so they cannot deadlock).
create or replace function public.take_checkout_slot(p_buckets text[], p_limits integer[], p_window_seconds integer)
returns boolean
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  _i integer;
  _n integer := coalesce(array_length(p_buckets, 1), 0);
  _since timestamptz;
  _bucket text;
begin
  if _n = 0 or _n > 5 or coalesce(array_length(p_limits, 1), 0) <> _n then
    raise exception 'take_checkout_slot: 1-5 buckets with one limit each' using errcode = '22023';
  end if;
  if p_window_seconds is null or p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'take_checkout_slot: window must be 1-86400 seconds' using errcode = '22023';
  end if;
  for _i in 1.._n loop
    if p_buckets[_i] is null or char_length(p_buckets[_i]) not between 1 and 200 or p_limits[_i] is null or p_limits[_i] < 1 then
      raise exception 'take_checkout_slot: invalid bucket or limit' using errcode = '22023';
    end if;
  end loop;

  for _bucket in select distinct b from unnest(p_buckets) b order by 1 loop
    perform pg_advisory_xact_lock(hashtextextended('checkout_attempts:' || _bucket, 0));
  end loop;

  _since := now() - make_interval(secs => p_window_seconds);
  for _i in 1.._n loop
    if (select count(*) from public.checkout_attempts a
        where a.bucket = p_buckets[_i] and a.attempted_at > _since) >= p_limits[_i] then
      return false;
    end if;
  end loop;

  insert into public.checkout_attempts (bucket) select distinct b from unnest(p_buckets) b;
  delete from public.checkout_attempts where attempted_at < now() - interval '1 day';
  return true;
end
$$;
revoke execute on function public.take_checkout_slot(text[], integer[], integer) from public, anon, authenticated;
grant execute on function public.take_checkout_slot(text[], integer[], integer) to service_role;

comment on table public.checkout_attempts is
  'create-checkout rate-limit ledger (hashed IP / email buckets). Written only by take_checkout_slot(). docs/PAYMENTS.md §2.';

-- =============================================================================
-- 2. site_content: no script URLs, https-only URL fields
-- =============================================================================
-- True if s would be treated as a script-capable URL by a browser. Browsers ignore ASCII whitespace and control
-- characters inside the scheme ("java\tscript:"), so those are removed before the check.
create or replace function public.is_script_url(s text)
returns boolean
language sql immutable parallel safe
set search_path = ''
as $$
  select s is not null
     and lower(regexp_replace(s, '[[:cntrl:][:space:]]', '', 'g')) ~ '^(javascript|vbscript|data|file|blob):'
$$;

-- Validates site_content.value:
--   * a top-level field named `image`, `logo` or ending in `_url`, and every field of `site.social`, must be JSON
--     null, an empty string or an https:// URL (public.is_valid_https_url), matching the registry's `url` / `image`
--     field types (src/lib/content/registry.ts) and the `_url` column rule in docs/SCHEMA.md §1;
--   * no string anywhere in the value (CTA hrefs included) may be a javascript:/vbscript:/data:/file:/blob: URL.
create or replace function public.tg_site_content_validate_urls()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  _field text;
  _v jsonb;
begin
  if jsonb_typeof(new.value) = 'object' then
    for _field, _v in select e.key, e.value from jsonb_each(new.value) e loop
      if _field in ('image', 'logo') or _field like '%\_url' escape '\' or new.key = 'site.social' then
        if not (jsonb_typeof(_v) = 'null'
                or (jsonb_typeof(_v) = 'string' and (_v #>> '{}' = '' or public.is_valid_https_url(_v #>> '{}')))) then
          raise exception 'site_content %.% must be an https:// link', new.key, _field
            using errcode = '23514', hint = 'Use a full https:// address, or leave the field empty.';
        end if;
      end if;
    end loop;
  end if;
  if exists (select 1 from jsonb_path_query(new.value, 'lax $.** ? (@.type() == "string")') s
             where public.is_script_url(s #>> '{}')) then
    raise exception 'site_content % contains a script or data link', new.key
      using errcode = '23514', hint = 'Links must start with https:// (or / for pages on this site).';
  end if;
  return new;
end
$$;

create trigger site_content_validate_urls
  before insert or update of value on public.site_content
  for each row execute function public.tg_site_content_validate_urls();
