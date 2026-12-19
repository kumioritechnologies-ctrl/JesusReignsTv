-- Regression tests for the 2026-12-18 application-security audit findings that needed the database
-- (migration 20261219100000_security_audit_app_fixes.sql, docs/SECURITY.md).
begin;

-- =============================================================== 1. sec-app-checkout-no-rate-limit
select tests.logout();
set local role anon;
select tests.throws($$select public.take_checkout_slot(array['ip:x'], array[1], 600)$$, 'anon cannot call take_checkout_slot', '42501');
select tests.throws('select * from public.checkout_attempts', 'anon cannot read checkout_attempts', '42501');
reset role;
select tests.login('finance_manager');
set local role authenticated;
select tests.throws($$select public.take_checkout_slot(array['ip:x'], array[1], 600)$$, 'staff cannot call take_checkout_slot', '42501');
select tests.throws('select * from public.checkout_attempts', 'staff cannot read checkout_attempts', '42501');
reset role;

select tests.as_service();
set local role service_role;
-- limit 3 per IP, 2 per email
select tests.ok(public.take_checkout_slot(array['ip:audit-1', 'email:audit-a'], array[3, 2], 600), 'first checkout allowed');
select tests.ok(public.take_checkout_slot(array['ip:audit-1', 'email:audit-a'], array[3, 2], 600), 'second checkout allowed');
select tests.ok(not public.take_checkout_slot(array['ip:audit-1', 'email:audit-a'], array[3, 2], 600),
                'third checkout with the same email refused (email limit 2)');
select tests.ok(public.take_checkout_slot(array['ip:audit-1', 'email:audit-b'], array[3, 2], 600),
                'a refused attempt is not counted: the IP still has a slot for another email');
select tests.ok(not public.take_checkout_slot(array['ip:audit-1', 'email:audit-c'], array[3, 2], 600),
                'fourth checkout from the same IP refused (IP limit 3), even with a fresh email');
select tests.ok(public.take_checkout_slot(array['ip:audit-2', 'email:audit-c'], array[3, 2], 600),
                'another IP is unaffected');
select tests.eq((select count(*) from public.checkout_attempts where bucket = 'ip:audit-1'), 3::bigint,
                'only allowed attempts are recorded');
-- attempts outside the window do not count
reset role;
update public.checkout_attempts set attempted_at = now() - interval '11 minutes' where bucket = 'ip:audit-1';
set local role service_role;
select tests.ok(public.take_checkout_slot(array['ip:audit-1'], array[3], 600), 'the window slides');
-- rows older than a day are purged on the next call
reset role; -- (service_role has no INSERT privilege on the ledger; seed the old row as the owner)
insert into public.checkout_attempts (bucket, attempted_at) values ('ip:audit-old', now() - interval '2 days');
set local role service_role;
select public.take_checkout_slot(array['ip:audit-3'], array[3], 600);
select tests.eq((select count(*) from public.checkout_attempts where bucket = 'ip:audit-old'), 0::bigint, 'day-old rows are purged');
select tests.throws($$select public.take_checkout_slot(array['ip:a', 'ip:b'], array[1], 600)$$, 'one limit per bucket', '22023');
select tests.throws($$select public.take_checkout_slot(array['ip:a'], array[0], 600)$$, 'limit must be positive', '22023');
select tests.throws($$select public.take_checkout_slot(array['ip:a'], array[1], 0)$$, 'window must be positive', '22023');
select tests.throws($$insert into public.checkout_attempts (bucket) values ('ip:forged')$$, 'service_role cannot forge attempts directly', '42501');
reset role;

-- =============================================================== 2. sec-app-site-content-url-unvalidated
select tests.login('ministry_admin');
set local role authenticated;
select tests.throws($$insert into public.site_content (key, value) values ('site.social', '{"facebook":"javascript:alert(document.domain)"}')
                      on conflict (key) do update set value = excluded.value$$,
                    'a javascript: social link is refused (the audit reproduction)', '23514');
select tests.throws($$insert into public.site_content (key, value) values ('site.social', '{"facebook":"http://facebook.com/x"}')
                      on conflict (key) do update set value = excluded.value$$,
                    'a plain http social link is refused', '23514');
select tests.throws($$insert into public.site_content (key, value) values ('home.hero', '{"video_url":"javascript:alert(1)"}')
                      on conflict (key) do update set value = excluded.value$$,
                    'hero video_url must be https', '23514');
select tests.throws($$insert into public.site_content (key, value) values ('site.brand', '{"logo":"data:image/svg+xml,<svg onload=alert(1)>"}')
                      on conflict (key) do update set value = excluded.value$$,
                    'an image field must be https', '23514');
select tests.throws($$insert into public.site_content (key, value) values ('audit.cta', '{"primary_cta":{"href":"java\tscript:alert(1)","label":"Go"}}')
                      on conflict (key) do update set value = excluded.value$$,
                    'a script URL nested anywhere in the value is refused, even with a tab inside the scheme', '23514');
select tests.throws($$insert into public.site_content (key, value) values ('audit.list', '["x", " VBScript:msgbox(1)"]')
                      on conflict (key) do update set value = excluded.value$$,
                    'a script URL inside an array is refused', '23514');
select tests.lives($$insert into public.site_content (key, value)
                     values ('site.social', '{"facebook":"https://facebook.com/jrtv","instagram":"","tiktok":null}')
                     on conflict (key) do update set value = excluded.value$$,
                   'https links, empty strings and nulls are accepted');
select tests.lives($$insert into public.site_content (key, value)
                     values ('audit.cta', '{"primary_cta":{"href":"/watch","label":"Watch"},"body":"Text mentioning javascript: is fine"}')
                     on conflict (key) do update set value = excluded.value$$,
                   'relative CTA links and prose that merely mentions a scheme are accepted');
select tests.throws($$update public.site_content set value = value || '{"x":"https://x.com/a","youtube":"javascript:1"}' where key = 'site.social'$$,
                    'UPDATE is validated too', '23514');
reset role;
select tests.eq((select count(*) from public.site_content where public.is_script_url(value::text) or exists (
                   select 1 from jsonb_path_query(value, 'lax $.** ? (@.type() == "string")') s where public.is_script_url(s #>> '{}'))),
                0::bigint, 'no stored site_content (seed included) holds a script URL');

rollback;
