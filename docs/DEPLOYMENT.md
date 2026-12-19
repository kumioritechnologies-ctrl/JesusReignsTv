# Going live — Jesus Reigns TV (`docs/DEPLOYMENT.md`)

This is the step-by-step guide to putting the platform on the internet. It is written for whoever does the deployment (a
developer or a technically confident volunteer), and explains each step so the ministry's owner can follow what is being done.

Read it once from top to bottom before starting. Steps marked **(ministry)** need information or a decision from the ministry.

> **What has and has not been tested.** Everything in this repository was built and tested against a *local copy* of Supabase
> (see `dev/README.md`) and a *mock* PayFast. Nothing has yet been run against a hosted Supabase project, live or sandbox PayFast,
> a real email provider, or a production web host. The checks in each step below are how you confirm that it works there.
> Dashboard menu names in this guide are as Supabase and PayFast labelled them when this was written; they move from time to time.

**Contents**
1. What you are putting live
2. Accounts and tools you need
3. Create the hosted Supabase project
4. Apply the database (migrations and seed)
5. Supabase Auth settings
6. Storage buckets
7. Secrets and settings: what goes where
8. Deploy the edge functions
9. Schedule the email worker and the payment reconcile job
10. Create the first super administrator
11. Host the website (static site)
12. Domain, links and the sitemap
13. Protection in front of the site (rate limits, bots)
14. PayFast go-live checklist
15. Backups and monitoring
16. Content the ministry must replace before launch
17. Launch-day checklist

---

## 1. What you are putting live

```
Visitors' browsers ──▶ the website (static files: HTML, JS, CSS)  ← any static host (Netlify, Cloudflare Pages, …)
        │
        └──▶ Supabase project (https://<ref>.supabase.co)
               ├─ Auth           sign-up, sign-in, confirmation and reset emails
               ├─ Database       Postgres + row-level security (all the data)
               ├─ Storage        uploaded images and member files
               └─ Edge functions payments, email sending, privileged admin actions
                      ├──▶ PayFast        (card payments; PayFast calls payfast-itn back)
                      └──▶ Resend / SMTP  (transactional email)
Supabase pg_cron ──every minute──▶ process-email-outbox      ──every 5 min──▶ payfast-itn/reconcile
```

`<ref>` in this guide means your Supabase project reference (the random id in its URL). `<site>` means the public website
address, for example `https://www.example.org` (no trailing slash).

## 2. Accounts and tools you need

**Accounts (ministry)**
- **Supabase** (database, auth, storage, functions). A paid plan is strongly recommended for a site that takes donations:
  check what your plan includes for backups, leaked-password protection and inactivity pausing (§5, §15).
- **A static web host** that can set response headers and a single-page-app fallback (Netlify and Cloudflare Pages read the
  `_headers` file already in this repository).
- **An email-sending provider** for the ministry's own domain: Resend is what the code recommends (`EMAIL_PROVIDER=resend`);
  any SMTP relay on port 465 also works. You will add its DNS records (SPF, DKIM, and a DMARC policy) to the domain.
- **PayFast** merchant account, and a PayFast **sandbox** account for testing.
- **The domain name**, with access to its DNS settings.

**Tools on the deploying computer**
- The Supabase CLI (`supabase`), logged in: `supabase login`. (It is not used by the local stack and was not available where
  this guide was written, so the CLI commands below are standard Supabase commands that have not been run against this project.)
- Node.js 22 and npm, to build the website (or let the host build it).
- `openssl` (or any password generator) for the scheduler secret.

## 3. Create the hosted Supabase project

1. In the Supabase dashboard create a new project. Choose the region closest to most users (for a South African audience, the
   nearest available region). Save the **database password** in the ministry's password manager.
2. Note these values from **Project Settings → API** (or **API Keys**):
   - Project URL: `https://<ref>.supabase.co`
   - the **anon** (public) key
   - the **service_role** key (secret; never put it in the website)

   This app was written and tested with the **legacy JWT-based anon and service_role keys** (the local stack supports only
   those). If the dashboard offers newer "publishable/secret" keys, use the legacy anon key for the website unless you have
   tested the new key with anonymous checkout and payment-status (both functions require a valid JWT, see §8).
3. Link this repository to the project:
   ```bash
   supabase link --project-ref <ref>
   ```

Consider creating a second, separate project as **staging** and doing this whole guide there first. Everything below works the
same way.

## 4. Apply the database (migrations and seed)

### 4.1 Migrations

`supabase/migrations/` holds 14 files that create every table, row-level security rule, trigger, database function and the
storage buckets. Apply them in order with:

```bash
supabase db push
```

`supabase/config.toml` in this repository only contains edge-function settings; set Auth and other project settings in the
dashboard as described below (do not rely on `supabase config push`, which has not been tried with this file).

### 4.2 Seed data

`supabase db push` does not load `supabase/seed.sql` by itself. Load it once, either by pasting the file into the dashboard's
**SQL Editor** and running it, or with `supabase db push --include-seed`. It is **idempotent**: running it again never
overwrites edits staff have made (the database tests run it twice to prove this).

What the seed contains — reference data plus clearly marked placeholders, no ministry facts:

| Seeded | Detail |
|---|---|
| 9 video categories | Prophetic Messages, Teachings, Sermons, Ministry Broadcasts, Conferences, Events, Testimonies, Special Messages, Special Programmes (6 shown on the homepage) |
| 7 partnership categories | names from the brief; descriptions are `[Placeholder]` |
| 2 projects | `[Placeholder] General ministry support` (active) and an inactive placeholder project; no funding goals |
| 4 suggested amounts | R100, R250 (pre-selected), R500, R1 000 — placeholders for finance to confirm |
| site content rows | homepage hero headline and supporting text (from the brief), and `[Placeholder]` text for vision, visionary, membership, partnership, about, founder biography, contact, policies, SEO; bank details with `enabled = false` |
| 4 placeholder videos | **published**, one **featured**, with **no YouTube link** (they show "coming soon") |
| 3 placeholder events | published, dated 14, 35 and 70 days after the seed runs, two taking registrations |
| 2 placeholder announcements | one public, one for members, both published |
| 1 placeholder member resource | unpublished |

Every placeholder row has `is_placeholder = true` where the table supports it and text starting with `[Placeholder]`.
**Section 16 lists what must be replaced or unpublished before launch.**

### 4.3 What to check on the hosted project

The migrations have only ever been applied locally, where the `postgres` role is a **superuser**. On hosted Supabase it is not.
The migrations do nothing that obviously needs a superuser (no event triggers, no `alter … owner`, no `create extension`), but
these parts touch Supabase-managed schemas and must be confirmed after `supabase db push`:

- triggers on `auth.users` (they create the member profile and enqueue the welcome email),
- SECURITY DEFINER functions that read `auth.users` (to know whether an email address is verified),
- `insert into storage.buckets` and policies on `storage.objects`.

Run this in the SQL Editor. Every line should show the expected value:

```sql
-- 14 migrations recorded
select count(*) as migrations from supabase_migrations.schema_migrations;
-- the two auth triggers exist (expect 2 rows)
select tgname from pg_trigger where tgrelid = 'auth.users'::regclass and not tgisinternal;
-- the four buckets exist (expect avatars, member-resources, public-media, testimony-images)
select id, public, file_size_limit from storage.buckets order by id;
-- the storage policies exist (expect 15 rows whose names start with "jrtv")
select policyname from pg_policies where schemaname = 'storage' and policyname like 'jrtv%';
-- row-level security is on for every public table (expect zero rows)
select tablename from pg_tables where schemaname = 'public' and not rowsecurity;
```

Then do a real sign-up on the deployed site (after §11) and confirm a row appears in `public.profiles` for the new user.

The Supabase **Security Advisor** will report `public_testimonies` as a "security definer view". That is intended
(docs/SCHEMA.md §4.4): it is how the public reads approved testimonies without touching the private table.

The database test suite (`supabase/tests/run.sh`) cannot be run against the hosted project; it needs its own throwaway server.

## 5. Supabase Auth settings

All in the dashboard under **Authentication**.

| Setting | Value | Why |
|---|---|---|
| Email provider | enabled; **Confirm email ON** | Owning an email address is decided by its confirmation; with this off, anyone could sign up with someone else's address and take over their event registration or newsletter subscription (docs/SECURITY.md). |
| **Site URL** | `<site>` (e.g. `https://www.example.org`, no trailing slash) | The email templates build their links from it (`{{ .SiteURL }}/auth/confirm?...`). If it is wrong, every confirmation and reset link is wrong. |
| **Redirect URLs** (allow-list) | `<site>/**` (add the staging site too if it shares the project) | The app asks Auth to send people back to `/auth/confirm`, `/reset-password` and `/invitation` on the site. |
| **Minimum password length** | **8** | The website asks for at least 8 characters on sign-up, reset and change; set the server to the same so both agree. If you also add character requirements, the website will show the server's error message rather than explaining the rule in advance. |
| **Secure password change** | ON | Requires a recent sign-in to change a password. The change-password form already signs the member in again with their current password before changing it, so it should work with this on. (Not testable locally: confirm once on staging.) |
| **Secure email change** | ON (the default) | Matches the local setup: both old and new addresses confirm an email change. |
| **Leaked password protection** ("prevent use of leaked passwords") | ON, if your plan offers it | Rejects passwords known from data breaches. The website has only a small built-in list of common passwords. |
| **SMTP settings** | a custom SMTP provider (e.g. the same provider as the app's email, using the ministry's domain) | The built-in Supabase mailer is for testing only and sends very few emails per hour. After switching, review **Rate limits** for emails. |
| CAPTCHA | leave **OFF** until §13 is done | The website sends a CAPTCHA token only when it was built with `VITE_TURNSTILE_SITE_KEY`. Turning Auth CAPTCHA on before that makes every sign-up and sign-in fail. §13 has the order. |
| Phone, anonymous sign-ins, social logins | off | Not used by the app. |

### Email templates

Under **Authentication → Emails / Templates**, paste the HTML of each file and set the subject. The subjects below are each
template's own `<title>`; the local stack cannot set subjects, so these have not been seen in a real inbox yet.

| Dashboard template | File | Subject |
|---|---|---|
| Confirm signup | `supabase/templates/confirmation.html` | Confirm your email |
| Reset password | `supabase/templates/recovery.html` | Reset your password |
| Magic link | `supabase/templates/magic_link.html` | Your sign-in link |
| Change email address | `supabase/templates/email_change.html` | Confirm your new email address |
| Invite user | `supabase/templates/invite.html` | You have been invited to Jesus Reigns TV |

The "Invite user" email is sent when a super administrator invites someone from **Staff roles** (ADMIN-GUIDE.md §20). Its
button opens `<site>/invitation?flow=invite&type=invite&token_hash=...`, where the person chooses their own password. The
template must be pasted in: with Supabase's built-in invite template the link still works (it returns to `<site>/invitation`
through the Auth server), but the email is unbranded. The local stack was not restarted to load this template, so the branded
invite email has not been seen in an inbox; send one invitation on staging and check it. After saving, sign up with a test address and check the email's look and that its button
opens `<site>/auth/confirm?...` and confirms the account.

## 6. Storage buckets

The migration `20261218100800_storage.sql` creates the buckets and their access rules; nothing needs to be created by hand.
Check them with the SQL in §4.3.

| Bucket | Public? | Size limit | Used for |
|---|---|---|---|
| `public-media` | yes | 10 MB, images | site images uploaded in Website content, video thumbnails, event posters |
| `avatars` | yes | 2 MB, images | member profile photos (each member writes only their own folder) |
| `testimony-images` | no | 5 MB, images | photos attached to testimonies; readable by the author, prayer moderators, and anyone once the testimony is published |
| `member-resources` | no | 50 MB | member downloads; only the chosen audience can download |

Also check the project-wide upload size limit (Storage settings) is at least 50 MB, or member resources larger than it will fail.

## 7. Secrets and settings: what goes where

There are two separate places, and they must never be mixed:

1. **Website build variables** (`VITE_…`). These are copied *into* the public JavaScript. Anyone can read them. Only public
   values may go here.
2. **Edge-function secrets.** These stay on Supabase's servers. Set them with the CLI or **Edge Functions → Secrets**.

### 7.1 Website build variables (set on the web host, or in the build environment)

| Variable | Value | Notes |
|---|---|---|
| `VITE_SUPABASE_URL` | `https://<ref>.supabase.co` | required; the build fails loudly without it |
| `VITE_SUPABASE_ANON_KEY` | the anon (public) key | required |
| `VITE_TURNSTILE_SITE_KEY` | the Turnstile **site** key | optional. Leave it unset and there is no CAPTCHA anywhere. Set it only as part of §13: with it set and the `captcha-pass` function not deployed, visitors who are not signed in cannot send the public forms |
| `VITE_SITE_URL` | `<site>` | used for email-link return addresses and to make the social preview image URL absolute; build without it and link previews on Facebook/WhatsApp may have no image |

Build on the host or in CI with these set as environment variables. If you build on a developer's machine, note that Vite also
reads `.env.local` (the local stack's URL and key) in production builds; environment variables set on the command line, or a
`.env.production.local` file, take precedence over it.

### 7.2 Edge-function secrets

Keep the production values in a file **outside the repository** (for example `~/jrtv-prod-functions.env`) and upload them:

```bash
supabase secrets set --env-file ~/jrtv-prod-functions.env
supabase secrets list          # shows names, not values
```

Do not put production values in `supabase/functions/.env`: unlike `dev/functions.env`, that path is **not** ignored by git,
so it could be committed, and the local stack would also start using it.

`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are provided to every function by Supabase
automatically; do not set them.

| Secret | Required | Value / notes |
|---|---|---|
| `SITE_URL` | yes | `<site>`. Used for links in emails, PayFast return/cancel pages, and as the only origin allowed to call the functions from a browser (CORS). |
| `ALLOWED_ORIGINS` | no | Comma-separated list of browser origins allowed to call the functions, if more than one (e.g. staging). When set it replaces `SITE_URL` for this check. If the site answers on both `www.` and the bare domain, redirect one to the other at the host instead. |
| `GUEST_LINK_SECRET` | for guest links | At least 32 random characters (`openssl rand -hex 32`), different from `CRON_SECRET`. Signs the "stop my regular gift" link for givers without an account (PAYMENTS.md §4.1). Without it no link is sent. Changing it cancels every link already sent. |
| `ABANDONED_GIFT_DAYS` | no (7) | Days before an unpaid checkout is closed as abandoned (PAYMENTS.md §6.2). |
| `CRON_SECRET` | yes | At least 32 random characters (`openssl rand -hex 32`). The scheduler sends it; the same value goes into the database Vault in §9. |
| `EMAIL_PROVIDER` | yes | `resend` (recommended) or `smtp`. |
| `EMAIL_FROM` | yes | e.g. `Jesus Reigns TV <no-reply@mail.example.org>`, on a domain verified with the provider (SPF + DKIM; add DMARC). |
| `EMAIL_REPLY_TO` | recommended | A monitored ministry inbox. Several emails tell people to reply. |
| `RESEND_API_KEY` | with Resend | An API key restricted to sending. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_TLS`, `SMTP_USER`, `SMTP_PASS` | with SMTP | Hosted edge functions cannot use ports 25 or 587: use port **465** with `SMTP_TLS=implicit`. |
| `EMAIL_MESSAGE_ID_DOMAIN`, `EMAIL_BATCH_SIZE`, `EMAIL_TIME_BUDGET_MS`, `EMAIL_SEND_TIMEOUT_MS`, `EMAIL_CONCURRENCY`, `RESEND_API_URL` | no | Tuning; defaults in docs/EMAILS.md §5. |
| `PAYMENT_PROVIDER` | no | `payfast` (the only one implemented). |
| `PAYFAST_MODE` | yes | `sandbox` while testing, then `live`. **Never `mock`** in production. |
| `PAYFAST_MERCHANT_ID`, `PAYFAST_MERCHANT_KEY` | yes | From the PayFast dashboard (sandbox and live values differ). |
| `PAYFAST_PASSPHRASE` | yes | Must equal the passphrase set in the PayFast dashboard (Settings → Developer settings). |
| `PAYMENTS_SITE_URL` | no | Overrides `SITE_URL` for payment return/cancel links only. |
| `PAYFAST_NOTIFY_URL` | no | Defaults to `https://<ref>.supabase.co/functions/v1/payfast-itn`. Only set it if you use a custom API domain. |
| `PAYFAST_PROCESS_URL`, `PAYFAST_VALIDATE_URL`, `PAYFAST_API_URL` | no | Override PayFast endpoints; normally derived from `PAYFAST_MODE`. |
| `PAYFAST_ALLOWED_SOURCE_IPS` | no | Extra IPs accepted as PayFast notification sources. |
| `PAYFAST_SKIP_SOURCE_CHECK` | no | `true` disables the PayFast source-IP check (stop-gap only; §14). |
| `PAYFAST_VALIDATE_TIMEOUT_MS`, `PAYFAST_ITN_DEADLINE_MS` | no | Defaults 5000 / 8000. |
| `CLIENT_IP_HEADER`, `CLIENT_IP_TRUSTED_HOPS` | must be confirmed | How the functions find the caller's real IP address (§14 step 6). |
| `GIVING_MIN_CENTS`, `GIVING_MAX_CENTS` | no | Defaults R10 and R500 000. If changed, change `src/features/giving/money.ts` to match. |
| `TURNSTILE_SECRET_KEY` | with the CAPTCHA | The Turnstile **secret** key (Cloudflare dashboard). Used only by `captcha-pass` (§13). The same value is also pasted into Supabase Auth's CAPTCHA settings. |
| `CHECKOUT_LIMIT_PER_IP`, `CHECKOUT_LIMIT_PER_EMAIL`, `CHECKOUT_LIMIT_WINDOW_SECONDS` | no | Checkout rate limit; defaults 10 per IP / 5 per email per 10 minutes. |

**Must never reach the website** (never in a `VITE_` variable, never in `public/`, never in the repository): the service_role
key, the database password, `JWT_SECRET`, `CRON_SECRET`, every `PAYFAST_*` credential (merchant key, passphrase), `RESEND_API_KEY`,
`SMTP_PASS`, `TURNSTILE_SECRET_KEY` (the Turnstile *site* key is public and does go in a `VITE_` variable).

## 8. Deploy the edge functions

Deploy **each function by name**. Running `supabase functions deploy` without a name deploys every folder, including
`dev-mock-gateway`.

| Function | Login check (`verify_jwt`) | Called by | Purpose |
|---|---|---|---|
| `create-checkout` | on (default) | the Give page, visitors and members | starts a gift and returns the signed PayFast form |
| `payment-status` | on | the "thank you" return page | reads a gift's status by its reference |
| `manage-subscription` | on | a member, from My giving | cancels the member's own recurring gift at PayFast |
| `admin-finance` | on | finance staff | records bank transfers and refunds, approves/declines refund requests, cancels recurring gifts, retries failed notifications and marks them handled |
| `guest-subscription` | on | a giver without an account, from the link in their receipt email | shows and stops that one regular gift; needs the secret `GUEST_LINK_SECRET` |
| `admin-delete-member` | on | ministry / super administrators | deletes an account whose owner asked for deletion |
| `admin-invite-staff` | on | super administrators, from Staff roles | invites a person by email (Auth admin API with the service role key), optionally granting a staff role; the caller's super administrator role is checked inside the function; needs `SITE_URL` |
| `captcha-pass` | on | the public forms, only when the CAPTCHA is switched on (§13) | checks a Turnstile token with Cloudflare and records a one-time pass for that submission; needs `TURNSTILE_SECRET_KEY` |
| `sitemap` | **off** | search engines, through the web host's `/sitemap.xml` proxy (§12) | returns the live sitemap from published videos and events; reads public data only, with the anon key |
| `payfast-itn` | **off** | PayFast's servers, and the scheduler (`/reconcile`) | payment notifications; authenticated by signature, source IP, merchant id and a check back with PayFast |
| `process-email-outbox` | **off** | the scheduler; mail apps' one-click unsubscribe | sends queued emails; authenticated by `CRON_SECRET` |
| `dev-mock-gateway` | — | — | **Never deploy.** A fake PayFast for local development. It refuses to run unless `PAYFAST_MODE=mock` and the Supabase URL is local, but it must still not be on the server. |

"On" means Supabase rejects a request that does not carry a valid Supabase token (the anon key counts, so anonymous visitors
can still give). `supabase/config.toml` already sets `verify_jwt = false` for the two webhook functions and `sitemap`; pass the flag explicitly
as well so it cannot be missed:

```bash
supabase functions deploy create-checkout
supabase functions deploy payment-status
supabase functions deploy manage-subscription
supabase functions deploy guest-subscription
supabase functions deploy admin-finance
supabase functions deploy admin-delete-member
supabase functions deploy admin-invite-staff
supabase functions deploy captcha-pass
supabase functions deploy sitemap --no-verify-jwt
supabase functions deploy payfast-itn --no-verify-jwt
supabase functions deploy process-email-outbox --no-verify-jwt
```

Deploy `process-email-outbox` before anything that queues a new kind of email (docs/EMAILS.md §9). Set the secrets (§7.2)
first: the functions read them at start-up.

**Check the deployment** (replace `<ref>`):

```bash
# login check OFF: the function itself answers (expect 401 with {"error":"Not authorised.","code":"unauthorised"})
curl -s -X POST https://<ref>.supabase.co/functions/v1/process-email-outbox
# with the secret (expect {"ok":true,"summary":{...}})
curl -s -X POST -H "x-cron-secret: <CRON_SECRET>" https://<ref>.supabase.co/functions/v1/process-email-outbox
# login check ON: Supabase itself refuses a request with no token (expect 401)
curl -s -o /dev/null -w "%{http_code}\n" -X POST https://<ref>.supabase.co/functions/v1/payment-status
# the mock must not exist (expect 404)
curl -s -o /dev/null -w "%{http_code}\n" https://<ref>.supabase.co/functions/v1/dev-mock-gateway
```

## 9. Schedule the email worker and the payment reconcile job

Nothing sends email directly: actions put a row in the `email_outbox` table, and the `process-email-outbox` function sends what
is waiting. Supabase's **pg_cron** (runs SQL on a timetable) and **pg_net** (lets SQL make web requests) call it every minute.
A second job calls `payfast-itn/reconcile` every 5 minutes to retry payment notifications that failed for a temporary reason,
close checkouts nobody paid after 7 days, and email finance staff about notifications that need attention (PAYMENTS.md §6.1–6.3).

Run this **once in the SQL Editor**. Do not put it in a migration: it contains the project URL and refers to a secret.

```sql
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Store the project URL and the scheduler secret in Vault (encrypted), not in the job definition.
select vault.create_secret('https://<ref>.supabase.co', 'project_url');
select vault.create_secret('<exactly the same value as the CRON_SECRET function secret>', 'email_cron_secret');

-- Send queued emails every minute.
select cron.schedule('process-email-outbox', '* * * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/process-email-outbox',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'email_cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 150000);
$$);

-- Retry payment notifications whose processing failed temporarily, every 5 minutes.
select cron.schedule('payments-reconcile', '*/5 * * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/payfast-itn/reconcile',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'email_cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000);
$$);
```

Check after a few minutes:

```sql
select jobname, status, start_time from cron.job_run_details d join cron.job j using (jobid)
 order by start_time desc limit 10;
select status_code, left(content::text, 200) from net._http_response order by created desc limit 5;
-- expect 200 and {"ok":true,...}
```

To stop a job: `select cron.unschedule('process-email-outbox');`. If you change `CRON_SECRET`, update the Vault secret too
(`vault.update_secret`), or every run will get 401.

**Retention jobs (ministry decision, POPIA minimisation).**
- sent and cancelled outbox rows (they contain email addresses) and newsletter sign-ups that were never confirmed are
  deleted by `POST /functions/v1/process-email-outbox/maintenance`. **Schedule it once a day** with the SQL in docs/EMAILS.md
  §7 ("maintenance once a day"); until then nothing is deleted. Set the function secrets `EMAIL_RETENTION_DAYS` (default 90)
  and `NEWSLETTER_PENDING_DAYS` (default 30) to the periods the privacy policy states;
- delete abandoned `pending` donations and subscriptions after a period finance agrees (they keep the donor's name, email and
  phone). docs/SECURITY.md "Retention of abandoned checkouts" describes the conditions; test the delete on staging first.

## 10. Create the first super administrator

Nobody has a role yet, and only a super administrator can grant roles, so the first one is created in the database:

1. The person signs up on the live website (`<site>/join`) and confirms their email.
2. In the SQL Editor:
   ```sql
   insert into public.user_roles (user_id, role)
   select id, 'super_admin' from auth.users where email = '<their email address>';
   ```
3. They sign in; an **Admin** link appears in the site header and `<site>/admin` opens the dashboard.
4. From then on, grant every other role in **Admin → Staff roles** (ADMIN-GUIDE.md). Create at least **two** super
   administrators so the ministry is not locked out if one person leaves (the database refuses to remove the last one).

## 11. Host the website (static site)

The website is a set of static files. Build it:

```bash
npm ci
npm run sitemap     # see §12; needs SITE_URL and the Supabase URL/key in the environment
npm run build       # type-check, then build into dist/
```

Host settings, whichever host you use:

1. **Publish directory:** `dist`. **Build command:** `npm run sitemap && npm run build`, with the §7.1 variables plus
   `SITE_URL` set.
2. **Single-page-app fallback:** every path that is not a real file must return `/index.html` with status 200, otherwise
   opening a link such as `<site>/events/some-event` directly shows the host's 404 page.
   - Netlify: `public/_redirects` contains `/*  /index.html  200`. Rules are matched top to bottom, so any other rule
     (such as the sitemap proxy in §12) goes **above** that line.
   - Cloudflare Pages: serves `index.html` for unknown paths automatically when there is no `404.html` (there is none).
   - Vercel: a `vercel.json` rewrite of `/(.*)` to `/index.html`. nginx: `try_files $uri /index.html;`.
3. **Security headers on every response.** `public/_headers` holds them for Netlify and Cloudflare Pages and is copied into
   `dist/`. Before deploying, edit its `connect-src` and replace `https://*.supabase.co wss://*.supabase.co` with your own
   `https://<ref>.supabase.co wss://<ref>.supabase.co`. On other hosts set exactly these headers (docs/SECURITY.md):
   ```
   Content-Security-Policy: default-src 'self'; script-src 'self' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' https: data: blob:; media-src 'self' https: blob:; font-src 'self' data:; connect-src 'self' https://<ref>.supabase.co wss://<ref>.supabase.co; frame-src https://www.youtube-nocookie.com https://www.youtube.com https://challenges.cloudflare.com; frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self' https://www.payfast.co.za https://sandbox.payfast.co.za; manifest-src 'self'; worker-src 'self' blob:; upgrade-insecure-requests
   X-Frame-Options: DENY
   Strict-Transport-Security: max-age=31536000; includeSubDomains
   X-Content-Type-Options: nosniff
   Referrer-Policy: strict-origin-when-cross-origin
   Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()
   Cross-Origin-Opener-Policy: same-origin-allow-popups
   ```
   - `form-action` must keep `https://www.payfast.co.za` (the Give page posts a form there). Remove
     `https://sandbox.payfast.co.za` once live payments work.
   - Only keep `includeSubDomains` if every subdomain of the domain serves HTTPS.
4. **Caching:** `/assets/*` may be cached for a year (the `_headers` file sets this; file names change on every build).
   `index.html` must **not** be cached long (`Cache-Control: no-cache`), or visitors keep loading an old version after a deploy.
   Keep the previous deploy's `/assets/*` files available for a day if the host allows.
5. Source maps are not produced (`vite.config.ts`), so the admin and finance source is not published.

After deploying, check: `curl -sI <site>/admin` shows the headers above; open the site with the browser console open and look
for "Content Security Policy" errors; sign in; play a video (YouTube could not be tested where this was built); start a gift
and confirm the browser reaches the PayFast page.

## 12. Domain, links and the sitemap

1. Point the domain's DNS at the web host and turn on HTTPS there. Choose `www.` or the bare domain and redirect the other to
   it.
2. Make every setting agree on that one address `<site>`: `VITE_SITE_URL` (build), `SITE_URL` (function secret), Auth
   **Site URL** and **Redirect URLs** (§5), and the CSP's Supabase origin (§11). The email-sending domain (`EMAIL_FROM`) can be a
   subdomain such as `mail.example.org`.
3. **Sitemap.** `npm run sitemap` reads every published (non-placeholder) video and event with the public anon key and writes
   `public/sitemap.xml`, and writes `Sitemap: <site>/sitemap.xml` into `public/robots.txt`:
   ```bash
   SITE_URL=<site> VITE_SUPABASE_URL=https://<ref>.supabase.co VITE_SUPABASE_ANON_KEY=<anon key> npm run sitemap
   ```
   (Add `-- --dry-run` to print without writing.) It must run **before** `npm run build` so both files are in `dist/`, and it
   stops without writing anything if a request fails. The sitemap is a snapshot: new videos and events appear in it only after
   the next build, so rebuild regularly (for example a nightly deploy hook on the host).
   **Live sitemap (optional, recommended).** The `sitemap` edge function (§8) builds the same file on request from the
   videos and events published at that moment, so nothing waits for a rebuild. Search engines must fetch it from the
   site's own address, so let the web host pass `/sitemap.xml` on to the function. On Netlify add this line to
   `public/_redirects`, **above** the `/*  /index.html  200` line, with your project reference:
   ```
   /sitemap.xml  https://<ref>.supabase.co/functions/v1/sitemap  200!
   ```
   (`200` makes it a proxy rather than a redirect, and `!` makes it win over the `sitemap.xml` file from the build.) The
   line is not in the repository because it needs the hosted project's address. The function answers with
   `Cache-Control: public, max-age=3600`, so a new video shows within about an hour; it needs the `SITE_URL` secret. Keep
   `npm run sitemap` in the build command: without the proxy line, or on a host with no proxying, the build-time file is
   what is served, and `robots.txt` is still written by that script. Check after deploying:
   `curl -s <site>/sitemap.xml | head` should list `<site>/watch/...` addresses, and
   `curl -s https://<ref>.supabase.co/functions/v1/sitemap | head` should work with no token.
4. Submit `<site>/sitemap.xml` in Google Search Console once the site is live. `robots.txt` already keeps `/member`, `/admin`,
   `/auth`, `/invitation`, `/give/return`, `/newsletter/unsubscribe` and `/newsletter/confirm` out of search engines.

## 13. Protection in front of the site (rate limits, bots)

These are required by the security audit (docs/SECURITY.md) and cannot be done in the code:

- **Rate-limit the anonymous write endpoints** per IP at a proxy in front of Supabase (for example Cloudflare in front of a
  custom API domain), starting with: `POST /rest/v1/event_registrations` 5 per 10 minutes and 20 per day;
  `POST /rest/v1/rpc/subscribe_newsletter`, `/rest/v1/prayer_requests`, `/rest/v1/testimonies`, `/rest/v1/contact_submissions`,
  `/rest/v1/partnership_offers` 5 per 10 minutes each; `POST /functions/v1/create-checkout` 10 per 10 minutes;
  `POST /functions/v1/payfast-itn` 60 per minute. Supabase does not rate-limit `verify_jwt = false` functions.
- **Flood limits in the database are already on** (per sender, per event and per form; docs/SECURITY.md "Abuse protection").
  They need no set-up. To change a number, a super administrator runs, for example,
  `update public.submission_limits set per_sender_max = 8 where form = 'prayer_request';` in the SQL editor.
- **Bot protection (CAPTCHA), optional and off by default.** The website supports Cloudflare Turnstile on sign-up, sign-in,
  password reset and the public forms. Switching it on needs a Cloudflare account and was **never tested against
  Cloudflare**, so do it on staging first, in this order:
  1. Cloudflare dashboard → Turnstile → add a widget for the site's domain(s). Note the site key and the secret key.
  2. `supabase secrets set TURNSTILE_SECRET_KEY=<secret key>` and `supabase functions deploy captcha-pass`.
  3. Build and deploy the website with `VITE_TURNSTILE_SITE_KEY=<site key>` (§7.1). The security check now appears on
     the forms. Send the contact form signed out: it must succeed. (If it says the security check is not available,
     step 2 is wrong: read the `captcha-pass` function log.)
  4. Supabase dashboard → Authentication → Attack Protection → enable CAPTCHA protection, provider Turnstile, paste the
     secret key. Sign up, sign in and request a password reset once each. From this moment the auth forms cannot work
     without the site key in the build.
  5. Make the public forms require the check: in the SQL editor, as the project owner,
     `update public.submission_limits set require_captcha = true;` (or one `form` at a time). Send each public form
     signed out once. A direct API call without a pass must now answer 403 with `"details":"captcha_required"`.
  To switch it off again, undo the steps in reverse order (5, then 4, then rebuild without the site key).
  `public/_headers` already allows Turnstile's script and frame (`https://challenges.cloudflare.com`).

If the API is put behind a custom domain or proxy, update `connect-src` in the CSP, `PAYFAST_NOTIFY_URL`, and re-check the
caller-IP setting (§14 step 6).

## 14. PayFast go-live checklist

The PayFast code has only ever been run against the local mock gateway, which follows the same rules as the code, so the two
could share a misunderstanding. Do every step on **sandbox** first (`PAYFAST_MODE=sandbox` with the sandbox merchant id, key
and passphrase), then repeat the key ones on live.

1. **Passphrase.** Set a passphrase in the PayFast dashboard (Settings → Developer settings) and the identical value in
   `PAYFAST_PASSPHRASE`. Every signature depends on it; a mismatch makes PayFast reject the checkout and makes our function
   reject every notification (unsigned rejections are only logged, not stored: look in the `payfast-itn` logs).
2. **Notification (ITN) URL.** The checkout sends `notify_url = https://<ref>.supabase.co/functions/v1/payfast-itn` with every
   payment; nothing needs configuring in PayFast for it. Confirm `payfast-itn` was deployed with `--no-verify-jwt` (§8).
3. **Once-off payment.** Give R10 on the site with a sandbox card. Expect: the PayFast page opens; after paying, the return
   page says "Thank you. Your gift has been received." once the notification is processed (it shows "Confirming your gift" until then); Admin → Donations shows it **Paid** with a receipt number `JRTV-<year>-…`; a receipt
   email arrives. In SQL: `select event_id, processed_at, processing_error from payment_events order by received_at desc limit 5;`
   shows the event processed with no error.
4. **Subscription.** Start a monthly gift. Expect the recurring gift **Active** in Admin → Recurring giving and a
   "partnership is confirmed" email. Confirm PayFast's codes match the code's assumptions (monthly = frequency 3, annual = 6,
   cycles 0 = until cancelled) and that later charges arrive with the same `m_payment_id` and a new `pf_payment_id`.
5. **Cancellation.** Cancel that gift from the member's **My giving** page (and once from Admin → Recurring giving). Expect it
   **Cancelled** on the site, cancelled in the PayFast dashboard, and a cancellation email. If PayFast's API rejects the
   request, the site shows a gateway error and the cancellation stays "requested" (finance can retry).
6. **Caller IP check behind Supabase's proxy.** `payfast-itn` only accepts notifications from PayFast's own servers. It reads
   the caller's IP from the right-most `x-forwarded-for` entry, skipping `CLIENT_IP_TRUSTED_HOPS` entries (default 0), or
   from `CLIENT_IP_HEADER` if set. The hosted proxy chain has never been inspected, so:
   - After the sandbox payment, if it did not become paid, run
     `select event_id, processing_error, received_at from payment_events where event_id like 'rejected:source:%' order by received_at desc;`
     A row there means the source check is reading the wrong IP.
   - To find the right setting, temporarily deploy a tiny function that returns its request's `x-forwarded-for` header, call
     it from a computer whose public IP you know, count how many entries sit to the right of that IP, set
     `CLIENT_IP_TRUSTED_HOPS` to that number, then delete the temporary function.
   - Stop-gap only: `PAYFAST_SKIP_SOURCE_CHECK=true` (the signature check and the check back with PayFast still apply).
   The same setting decides which IP the checkout rate limit counts.
7. **A failed payment** (if the sandbox offers a declining card) shows "Your payment was not completed" on the return page and
   **Failed** in Donations (choose "All, including unpaid" in the Status filter to see it).
8. **Refund.** Refunds are **made in the PayFast dashboard** (the code does not call PayFast's refund API) and then **recorded**
   in Admin → Donations → Record a refund, which emails the donor. Practise this once.
9. **Go live:** set `PAYFAST_MODE=live` and the live merchant id, key and passphrase (`supabase secrets set …`); the functions
   pick up the change on their next start (redeploying is the sure way). Remove the sandbox host from the CSP `form-action`.
   Make one small real gift, check it arrives as paid, and refund it through steps 8.
10. Make sure the **reconcile** job (§9) is scheduled, and know where to look for notifications that need attention (§15).

## 15. Backups and monitoring

**Backups**
- Check in **Database → Backups** what your Supabase plan includes (how many daily backups, and whether point-in-time recovery
  is available). For a site holding donation records, daily backups at minimum are recommended.
- Also keep an independent copy, for example a weekly `supabase db dump -f backup-$(date +%F).sql` (schema) and
  `supabase db dump --data-only -f data-$(date +%F).sql`, stored encrypted outside Supabase. These contain personal and prayer
  data: treat them as confidential.
- Storage files (images, member resources) are not inside a database dump; keep the originals.
- Try a restore into a staging project once.

**What to watch** (weekly at least, daily after launch). In the SQL Editor:

```sql
-- Email queue health: 'failed' should be rare; 'pending' should drain within minutes
select status, template_key, count(*) from email_outbox group by 1, 2 order by 1, 2;
select created_at, template_key, attempts, last_error from email_outbox where status = 'failed' order by updated_at desc limit 20;

-- Payment notifications that need a person (there is no admin screen for these yet)
select id, event_id, processing_error, received_at from payment_events
 where processed_at is null and event_id not like 'rejected:%' order by received_at desc;

-- Scheduler runs
select jobname, status, return_message, start_time from cron.job_run_details d join cron.job j using (jobid)
 order by start_time desc limit 20;
```

- A payment notification stuck with a temporary error is retried for 7 days by the reconcile job. A finance user (or the SQL
  above) can retry one from **Payment notifications** in the admin panel (`/admin/payment-events`), where notifications that
  need a person are listed; finance staff are also emailed about them (docs/PAYMENTS.md §6.3).
- Function logs: **Edge Functions → (function) → Logs**. The email worker logs one JSON line per email (ids, not addresses);
  `payfast-itn` logs rejected notifications.
- Admin → Recurring giving shows **Payment problems (past due)** and **Cancellations waiting**.
- Set up uptime monitoring of `<site>` with any monitoring service, and keep Supabase's billing and usage email alerts on.
- If the plan pauses inactive projects, make sure this one cannot be paused.

## 16. Content the ministry must replace before launch (ministry)

Everything below currently shows placeholder text or nothing. Staff can do all of it in the admin panel (ADMIN-GUIDE.md)
except where code is mentioned.

**Identity**
- [ ] **Logo**: Website content → Ministry information → Logo (SVG or transparent PNG for dark backgrounds). Until then the site
      shows a text wordmark.
- [ ] Favicons and the default social-preview image in `public/` (`favicon.*`, `icon-*.png`, `apple-touch-icon.png`,
      `og-default.png`) were rendered from the text wordmark by `src/features/site/brand/render-brand-assets.mjs`; replace them
      with the real logo if wanted (code: replace the files or adapt that script, then rebuild).
- [ ] Default meta description for search engines: `src/lib/seoDefaults.ts` (code).

**Words**
- [ ] Homepage: The vision, Meet the visionary (short biography and portrait), Join the ministry, Partner with the vision.
- [ ] About: Introduction; Vision, mandate and work.
- [ ] **Founder biography**: story, calling, ministry journey, vision, mandate, portrait. Only the name and roles given in the
      brief are filled in.
- [ ] Partnership category descriptions and projects (Giving settings); decide whether to keep `[Placeholder] General ministry
      support` (it is active and selectable).
- [ ] Suggested giving amounts: confirm or change R100 / R250 / R500 / R1 000.

**Contact details**
- [ ] Website content → Contact details: email, phone, WhatsApp, address, office hours (empty until filled in).
- [ ] Social media links. The ministry's YouTube channel is https://www.youtube.com/@JesusReignsTv: enter it under Social media
      links → YouTube channel once confirmed (it was deliberately left empty because it had not been confirmed when built).

**Bank details**
- [ ] Giving settings → Bank details: bank, account name, account number, branch code, reference to use; then tick "Show these
      bank details on the Give page". Hidden until then.

**Policies needing legal review**
- [ ] Privacy policy, Terms and conditions, Donation policy (Website content → Legal). The built-in text is a **draft template
      for a South African ministry** with `[Placeholder]` items (legal name, registration number, Information Officer, service
      providers, retention periods…). A qualified legal adviser must review it. Then fill in "Date adopted": until that field
      is filled the page shows a "Draft for the ministry's legal review" notice. Change "Version" whenever a policy changes.
- [ ] Decide retention periods (email outbox, abandoned checkouts, deleted accounts' prayer requests and testimonies) and state
      them in the privacy policy (§9, KNOWN-LIMITATIONS.md).

**Videos, events, announcements**
- [ ] Add real ministry videos: Media library → Add a video → paste the YouTube link (from the channel above).
- [ ] **Unpublish or delete the four `[Placeholder]` videos** (they are published and one is featured, showing "coming soon").
- [ ] Delete or replace the three `[Placeholder]` events (two accept registrations) and the two `[Placeholder]`
      announcements; the `[Placeholder]` member resource is unpublished.
- [ ] Optionally a homepage hero background image or video (Website content → Hero).

## 17. Launch-day checklist

- [ ] Staging run-through of this whole guide done, including §14 on PayFast sandbox.
- [ ] §4.3 checks pass on production; seed loaded once.
- [ ] Auth settings (§5) and templates set; a real sign-up, confirmation, password reset and email change tested.
- [ ] All function secrets set (§7.2) with `PAYFAST_MODE=live`; functions deployed by name; mock not deployed (§8 checks).
- [ ] Both scheduled jobs running and returning 200 (§9).
- [ ] At least two super administrators; staff roles granted.
- [ ] Website built with the production `VITE_*` values; SPA fallback, security headers (own Supabase origin) and caching
      checked (§11).
- [ ] Domain, `SITE_URL`, Auth Site URL and redirect list all agree; sitemap generated and submitted (§12).
- [ ] Edge rate limits in place (§13).
- [ ] One small live gift received, receipted and refunded (§14).
- [ ] Backups confirmed and monitoring in place (§15).
- [ ] All placeholder content replaced or unpublished; policies reviewed and adopted (§16).
- [ ] Sending domain verified: SPF, DKIM and DMARC pass on a real receipt email (Gmail "Show original").
