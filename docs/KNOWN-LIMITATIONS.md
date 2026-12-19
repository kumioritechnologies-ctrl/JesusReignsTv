# Known limitations — Jesus Reigns TV

An honest list of what is not built, not verified, or waiting for a decision, as of the handover (18 December 2026). Each item
says why it matters and, where there is one, the way forward. Sources are the code and the other documents in `docs/`.

Contents: 1 Repository state at handover · 2 Payments · 3 Email · 4 Security and privacy · 5 Hosting and platform ·
6 Content and features · 7 Documentation drift

---

## 1. Repository state at handover

These were observed when this document was written, while other engineers were still adding end-to-end tests.

| Item | Detail | Fix |
|---|---|---|
| `npm run typecheck` and `npm run build` fail | One error: `src/lib/auth/roles.ts(1,31): Cannot find module '@/integrations/supabase/types'`. It comes from the new `e2e/admin-access.spec.ts`, which imports `src/lib/auth/roles.ts`; that file uses the `@/` alias, which `tsconfig.node.json` (the config that covers `e2e/`) does not define. `npm run build` runs `tsc -b` first, so **no production build can be made until this is fixed**. (The website code itself type-checks: `npx tsc -p tsconfig.app.json --noEmit` passes, and `vite build` alone succeeds.) | Add `"paths": { "@/*": ["./src/*"] }` to `tsconfig.node.json`, or change the test's import. |
| `npm run lint` fails | 3 errors: an unused variable in `e2e/giving-itn.spec.ts`, a useless assignment in `e2e/support/giving.ts`, and `react-hooks/refs` ("Cannot access refs during render") in `src/features/giving/components/PartnershipOfferForm.tsx`. | Fix each; the last one is in application code. |
| End-to-end suite only partly run for this handover | `e2e/smoke.spec.ts` passed 47/47 (desktop). The other spec files were being written and were not run here. | Run `npm run e2e` once they are finished. |
| Unit, database and function tests | All passing: 379 unit tests, 660 database assertions, 104 Deno tests; every function type-checks. | — |
| Git | The repository has no commits yet. Stray screenshots (`unsub-*.png`) sit in the root and are not ignored. | Remove them before the first commit. |
| `supabase/functions/.env` is not git-ignored | Only `dev/functions.env` and `.env.local` files are ignored. Production secrets put in `supabase/functions/.env` could be committed. | Keep production secrets outside the repository (DEPLOYMENT.md §7.2), or add the path to `.gitignore`. |
| Database test default data path | `supabase/tests/run.sh` defaults `PG_DATA` to a temporary path specific to the machine it was written on. | Set `PG_DATA` yourself (README). |
| Local stack only tested on Linux as root | `dev/` assumes root, `runuser` and Postgres 16 at `/usr/lib/postgresql/16/bin`. A fresh clone set-up was not re-run for this handover (the stack is shared and was already running). | — |

## 2. Payments

- **Live PayFast has never been exercised, and neither has the PayFast sandbox.** The integration was built from PayFast's
  documented protocol and tested end to end only against the local mock gateway (`dev-mock-gateway`), which implements the same
  rules as our code, so both could share a misunderstanding. docs/PAYMENTS.md §12 lists every assumption (signature encoding,
  subscription codes, recurring notifications, failed and cancelled notifications, the cancel API signature, PayFast's source
  IPs, retry timing, whether a notification can be re-validated days later). DEPLOYMENT.md §14 is the checklist to confirm them.
- **Refunds are recorded, not sent.** "Record a refund" only updates our records and emails the giver; the money must be
  refunded in the PayFast dashboard (or by bank transfer). PayFast's refund API was not implemented because its exact contract
  could not be checked.
- **The caller-IP setting behind Supabase's proxy is unconfirmed.** `payfast-itn` accepts notifications only from PayFast's
  addresses, and the checkout rate limit counts per IP. Which `x-forwarded-for` entry is the real caller on hosted Supabase
  was not inspected. If wrong, genuine notifications are rejected (stored as signed `rejected:source:` rows) until
  `CLIENT_IP_TRUSTED_HOPS` is set (DEPLOYMENT.md §14 step 6).
- **Abandoned gifts are closed but not deleted.** A checkout nobody paid is marked cancelled ("Never paid") after 7 days by
  the reconcile job (docs/PAYMENTS.md §6.2); a late genuine PayFast notification still marks it paid. The rows keep the
  giver's name, email and phone: no retention job deletes them. The ministry has to agree a retention period first
  (docs/SECURITY.md). This only happens while the reconcile job is scheduled (DEPLOYMENT.md §9).
- **Payment notifications that need attention depend on the reconcile job too.** The screen (Payment notifications) always
  works; the alert email to finance staff is queued by the reconcile job, so nobody is emailed if that job is not scheduled.
  The first run after deployment emails finance about every old notification still open, 20 per run.
- **Only PayFast and only rand (ZAR).** Yoco, Peach Payments and PayPal are described in docs/PAYMENTS.md §9 but not built;
  international givers are charged in rand by PayFast.
- **Guest gifts are attached to an account only when the email address is confirmed, and only if "Confirm email" stays ON.**
  Gifts given without an account appear in My giving once an account with the same address confirms it (docs/PAYMENTS.md
  §13). If Supabase Auth's "Confirm email" were turned off, anyone could register another person's address and read their
  giving history, so it must stay on. When a guest who was listed as a partner twice (under different spellings of nothing
  but the same address) gets an account, the oldest partner row is kept for them; any duplicate guest partner rows stay
  as they are for finance to tidy.
- **The guest "stop my regular gift" link works for whoever holds the email.** Givers without an account get a signed link in
  their receipt (docs/PAYMENTS.md §4.1). Anyone who can read that mailbox, or is forwarded the receipt, can stop that one
  gift until the link expires (46 days for monthly gifts, 380 days for annual ones). They can see only the amount and
  cannot change anything else. No link is sent until `GUEST_LINK_SECRET` is set. Guests still cannot change the amount or
  card: they stop the gift and start a new one.
- **PayFast form under the production security policy** (CSP `form-action`) and the hosted checkout page were never opened
  from this environment.

## 3. Email

- **No real email provider was used.** Resend was tested only against its documented API with a fake; SMTP only against the
  local Mailpit. Send one of each email from staging and check SPF/DKIM/DMARC (docs/EMAILS.md §12).
- **Auth email subjects** are not set by the repository (the local stack cannot set them). DEPLOYMENT.md §5 gives the subjects
  to paste.
- **Ministry updates are basic.** `/admin/updates` sends a plain-text update to people who opted in (docs/EMAILS.md §4b).
  There is no formatting, image or attachment support, no drafts, no scheduling, no test send and no recall. Bounces and spam
  complaints from the provider are not fed back into the lists. It has only been sent to the local mail catcher, never
  through a real provider or to a large list: try a small audience first and check the provider's rate limits.
- **Existing newsletter subscribers were not asked to confirm.** Double opt-in applies to sign-ups from now on. Addresses
  that were already subscribed stay subscribed (`confirmed_at` is empty for them); whether to ask them to confirm again is a
  ministry decision.
- **Outbox retention needs a scheduled job and a decision.** Old sent and cancelled emails are deleted only once the daily
  maintenance call is scheduled (docs/EMAILS.md §7). The default of 90 days is a placeholder for the period the ministry
  states in its privacy policy (`EMAIL_RETENTION_DAYS`). Failed emails are kept until someone deals with them.
- **Event change emails follow each save.** Registrants are emailed when an event is cancelled, postponed, put back on, or
  its date, time or venue changes. Two separate edits send two emails, there is no "do not notify" option, and deleting an
  event (rather than cancelling it) emails nobody.
- **Acknowledgement emails are limited per sender and per form in the database** (docs/SECURITY.md "Abuse protection"), in
  addition to the email worker's per-recipient limits. Someone inventing a new address for every submission is bounded only by
  the whole-form hourly limit, so up to that many acknowledgement emails an hour can still go to addresses that did not ask.

## 4. Security and privacy

- **Edge rate limits per IP are still recommended and are not part of the code** (DEPLOYMENT.md §13). The database now limits
  each public form per sender, per event and as a whole (docs/SECURITY.md "Abuse protection"), which bounds a flood but does
  not make scripted requests cost anything. The whole-form limits can be used up by a determined sender, which stops visitors
  who are not signed in from using that form for up to an hour (members are not affected). The limits are starting values
  and can only be changed with SQL by a super administrator (`submission_limits`): there is no admin screen.
- **The CAPTCHA is built but off, and has never run against Cloudflare.** Sign-up, sign-in, password reset and the public
  forms support Cloudflare Turnstile once `VITE_TURNSTILE_SITE_KEY` is set (DEPLOYMENT.md §13). It needs a Cloudflare account,
  a secret key in Supabase Auth and in the `captcha-pass` function, and, for the public forms, the `require_captcha` switch
  in the database. Only a stand-in for Cloudflare's widget and verification service was tested; check it on staging before
  switching it on. Giving (`create-checkout`) is not behind the CAPTCHA.
- **Guest event registrations count toward capacity before the guest's address is confirmed.** Seat squatting is slowed, not
  closed: guests together can take at most half of an event's places (never fewer than 10) per hour, and one guest address
  can hold registrations for 3 upcoming events. Confirming guest places by email, with unconfirmed places expiring, is not
  built (docs/SECURITY.md has the design); it needs a working email provider and scheduler. Events of 10 places or fewer get
  no protection from the hourly rule.
- **react-router advisories are open.** 6.30.6 is affected by advisories fixed only in React Router 7; the one user-controlled
  redirect (`?next=` after sign-in) is guarded. Plan the v7 upgrade (docs/SECURITY.md).
- **Account deletion keeps prayer requests and testimonies** with the name and email typed on them (only the account link is
  removed), and an approved testimony stays public. The ministry should decide whether deletion should also anonymise or
  unpublish them.
- **Hosted Auth settings that could not be tested locally:** secure password change (reauthentication), leaked-password
  protection, minimum length 8 on the server (the local server uses 6; the website enforces 8).
- **`public/_headers` contains a wildcard Supabase origin** (`https://*.supabase.co`) that must be replaced with the project's
  own before deploy.
- **Security headers and the SPA fallback depend on the host** being configured as in DEPLOYMENT.md §11.

## 5. Hosting and platform

- **Migrations have only been applied as a database superuser** (locally `postgres` is a superuser; on hosted Supabase it is
  not). Nothing in them obviously needs a superuser, but triggers on `auth.users` and the storage policies must be checked after
  the first `supabase db push` (DEPLOYMENT.md §4.3).
- **Nothing has been deployed** to hosted Supabase or a web host; the Supabase CLI deploy commands in DEPLOYMENT.md were not run.
- **Only the legacy JWT anon/service_role keys are supported and tested.** The newer publishable/secret keys were not tried.
- **No Realtime.** Nothing is pushed live. Instead the admin panel re-reads its data when you return to the browser tab, and
  about once a minute for the dashboard figures, prayer requests, testimonies, contact messages, event registrations and
  gifts while the tab is open and visible. A new item can therefore take up to a minute to appear. The public and member
  pages do not do this (loaded data is reused for 60 seconds). The payment return page checks the gift's status
  repeatedly until it is confirmed.
- **Scheduled jobs have never run on a timer.** The local stack has no pg_cron/pg_net; the email worker and reconcile job were
  run by hand. The SQL in DEPLOYMENT.md §9 has not been executed anywhere.
- **YouTube could not be reached from the build environment**, so video playback, thumbnails and the YouTube parts of the
  security policy were never seen working. Check once on staging.
- **Social link previews are the same for every page.** Crawlers do not run JavaScript, so a shared video or event link shows
  the site's default title, description and image (docs/SECURITY.md "Link previews").
- **The sitemap is a snapshot made at build time unless the proxy line is added.** The `sitemap` edge function serves a live
  one, but the web host must be told to pass `/sitemap.xml` to it (DEPLOYMENT.md §12; the line needs the hosted project's
  address, so it is not in the repository). The function has only run on the local stack.
- **Unknown addresses return the app with HTTP 200** (the page says "not found" and is not indexed) rather than a 404 status.
- **Storage features not available locally** (image transformations, resumable uploads, move/copy) are not used by the app, but
  storage behaviour on the hosted service was not tested.

## 6. Content and features

- **Placeholder content is live in the seed**: published placeholder videos (one featured, with no YouTube link), published
  placeholder events (two accepting registrations), placeholder announcements, `[Placeholder]` ministry text, an active
  placeholder project, placeholder suggested amounts, and placeholder bank details (hidden). DEPLOYMENT.md §16 is the list.
- **Legal pages are draft templates** for a South African ministry and must be reviewed by a legal adviser.
- **Public announcements are on the home page only**, three at most, and a dismissed one is remembered per browser, not per
  person. The seed still contains a published `[Placeholder]` announcement for "Everyone"; the home page hides announcements
  marked `[Placeholder]`, but it should be deleted or rewritten before launch (DEPLOYMENT.md §16).
- **Older databases keep some old content rows.** The seed now writes the keys and fields the website reads. A database
  seeded earlier is brought in line by migration `20261220120001_site_content_keys.sql`, which never overwrites a section
  staff have saved: where both the old and the new key exist the old row (`contact.details`, `social.links`,
  `seo.defaults`) is left in place, unused. The hero headline saved by the old seed in capitals ("THE GOSPEL TO THE
  NATIONS.") is also left as it is; new installs get "The Gospel to the nations.". Edit it under Website content → Hero.
- **`home.vision`, `home.visionary`, `about.ministry` and the founder biography are no longer flagged as placeholders**,
  as asked, but the founder biography's **calling**, **vision** and **mandate** fields still hold "[Placeholder] … awaiting
  confirmation." and the founder page shows them. Nothing was invented for them: the ministry must supply that text
  (Website content → Founder biography).
- **The default description and share image are editable (Website content → Search and sharing), but link-preview crawlers
  see a change only after the next website build**: they do not run JavaScript, so the build copies the saved values into
  `index.html`. A build that cannot reach Supabase keeps the code defaults and prints a warning.
- **Videos must be on YouTube**; there is no video upload. Testimony photos can only be attached by signed-in authors.
- **Staff invitations: what is not there.** A super administrator can invite staff by email, but there is no "cancel
  invitation" button (remove the role instead; the unused link then only makes a member account), an invitation cannot be
  sent to an address that already has an account, and only super administrators can invite. A role chosen with an
  invitation is in the database from the moment it is sent (unusable until the person accepts, and removed if they accept
  more than 7 days after the last send); granting it only at acceptance instead is a design decision left open. The
  7 days is fixed in the database function, not a setting. The branded invite email
  (`supabase/templates/invite.html`) has not been seen in an inbox: the local Auth server was not restarted to load it, so
  local tests used the built-in invite email and, separately, a link built in the template's shape. Paste the template into
  the hosted dashboard and send one test invitation (DEPLOYMENT.md §5).
- **CI runs typecheck, lint and unit tests only** (`.github/workflows/ci.yml`). Database, edge-function and end-to-end tests
  need the local stack and are run by hand.
- **Moderators cannot edit** what people wrote (prayer requests, testimonies, contact messages) — by design.

## 7. Documentation drift

- docs/SCHEMA.md §8–§9 suggest email keys and function names (`donation_confirmation`, `create-donation`, `payment-webhook`)
  from before payments were built; the real ones are in docs/PAYMENTS.md and docs/EMAILS.md (`donation_receipt`,
  `create-checkout`, `payfast-itn`).
- docs/SECURITY.md's first sections predate the CAPTCHA and the database flood limits; its last section ("Abuse protection")
  is current. The CSP printed in the middle of that file lacks the two Cloudflare entries now in `public/_headers`.
