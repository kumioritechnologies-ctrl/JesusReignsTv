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
- **Abandoned gifts stay `pending` for ever.** A giver who leaves the PayFast page leaves a pending donation (and a pending
  subscription for monthly/annual gifts) with their name, email and phone. They are harmless and hidden from the default
  finance views, but no retention job deletes them. A daily clean-up is recommended once finance agrees a period
  (docs/SECURITY.md).
- **No screen for payment notifications that need attention.** Notifications whose processing failed are retried
  automatically for 7 days by the reconcile job; those that still fail (amount mismatch, unknown reference…) are visible only
  with SQL. The `admin-finance` action `reprocess_payment_events` can retry them, but there is no button. There is also no alert
  email to finance (no `payment_needs_attention` template).
- **Only PayFast and only rand (ZAR).** Yoco, Peach Payments and PayPal are described in docs/PAYMENTS.md §9 but not built;
  international givers are charged in rand by PayFast.
- **Guests manage recurring gifts by contacting the ministry.** Only givers with an account can cancel their own regular gift.
  No code was found that links gifts made without an account to an account created later with the same email, so such a
  member does not see their earlier guest gifts in My giving.
- **PayFast form under the production security policy** (CSP `form-action`) and the hosted checkout page were never opened
  from this environment.

## 3. Email

- **No real email provider was used.** Resend was tested only against its documented API with a fake; SMTP only against the
  local Mailpit. Send one of each email from staging and check SPF/DKIM/DMARC (docs/EMAILS.md §12).
- **Auth email subjects** are not set by the repository (the local stack cannot set them). DEPLOYMENT.md §5 gives the subjects
  to paste.
- **No newsletter or bulk sending.** Members' preferences (ministry, event, partner updates) and newsletter subscriptions are
  recorded, but nothing sends updates to them. A future bulk template must honour those preferences (docs/EMAILS.md §11).
- **Newsletter sign-up is single opt-in.** Anyone can subscribe any address (the person gets one welcome email with an
  unsubscribe link). Double opt-in is recommended for POPIA (South Africa's Protection of Personal Information Act) and needs a
  new template and page. A visitor without an account who unsubscribed has no self-service way back.
- **Cancelling or changing an event does not email registrants.** Staff export the list and contact them.
- **No outbox retention.** Sent emails stay in `email_outbox` with recipient addresses; a periodic delete is recommended once
  the retention period is decided.
- **Per-recipient email limits are enforced only by the email worker.** The forms that trigger acknowledgement emails are not
  rate-limited in the database, so a flood still creates rows (marked cancelled).

## 4. Security and privacy

- **Edge rate limits and bot protection are required in production and are not part of the code** (DEPLOYMENT.md §13).
  Without them one person can, for example, fill an event's capacity five places at a time with invented addresses.
- **No CAPTCHA in the website.** docs/SECURITY.md recommends Supabase Auth CAPTCHA, but the sign-up and sign-in forms do not
  send a CAPTCHA token, so enabling it would break them. It needs a widget on those forms first.
- **Guest event registrations count toward capacity before the guest's address is confirmed** (seat squatting is only
  partly mitigated; docs/SECURITY.md has the full fix).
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
- **No Realtime.** Nothing updates live: admin lists and the dashboard show what was there when they were loaded, and they do
  not refresh when you switch back to the browser tab. Reload the page (or reopen the screen after a minute: loaded data is reused for 60 seconds) to see new
  prayer requests, gifts, messages, etc. The payment return
  page is the exception: it checks the gift's status repeatedly until it is confirmed.
- **Scheduled jobs have never run on a timer.** The local stack has no pg_cron/pg_net; the email worker and reconcile job were
  run by hand. The SQL in DEPLOYMENT.md §9 has not been executed anywhere.
- **YouTube could not be reached from the build environment**, so video playback, thumbnails and the YouTube parts of the
  security policy were never seen working. Check once on staging.
- **Social link previews are the same for every page.** Crawlers do not run JavaScript, so a shared video or event link shows
  the site's default title, description and image (docs/SECURITY.md "Link previews").
- **The sitemap is a snapshot** made at build time; new videos and events appear after the next build.
- **Unknown addresses return the app with HTTP 200** (the page says "not found" and is not indexed) rather than a 404 status.
- **At 200 % text size the desktop header navigation overflows** at 1280 px wide (docs/SECURITY.md).
- **Storage features not available locally** (image transformations, resumable uploads, move/copy) are not used by the app, but
  storage behaviour on the hosted service was not tested.

## 6. Content and features

- **Placeholder content is live in the seed**: published placeholder videos (one featured, with no YouTube link), published
  placeholder events (two accepting registrations), placeholder announcements, `[Placeholder]` ministry text, an active
  placeholder project, placeholder suggested amounts, and placeholder bank details (hidden). DEPLOYMENT.md §16 is the list.
- **Legal pages are draft templates** for a South African ministry and must be reviewed by a legal adviser.
- **Announcements show only on the member dashboard.** The audience "Everyone" does not put an announcement on the public pages
  (the admin screen's description says "for the website and the member dashboard").
- **Seeded content rows the website does not read.** The seed creates `site_content` keys `contact.details`, `social.links` and
  `seo.defaults`, and policy rows with a `body` field, but the website reads `site.contact`, `site.social`, the policy field
  `text`, and its default SEO text from `src/lib/seoDefaults.ts`. Those seeded values are ignored (the website shows its own
  defaults until staff save the section in Website content). The seeded hero `supporting_text` is likewise ignored, and the
  seeded uppercase headline "THE GOSPEL TO THE NATIONS." is shown. Harmless, but confusing when reading the database.
- **The default meta description and social image are in code** (`src/lib/seoDefaults.ts`, `public/og-default.png`), not
  editable in admin.
- **Videos must be on YouTube**; there is no video upload. Testimony photos can only be attached by signed-in authors.
- **Staff cannot create accounts or invite people**; everyone signs up themselves and a super administrator grants roles.
- **Moderators cannot edit** what people wrote (prayer requests, testimonies, contact messages) — by design.

## 7. Documentation drift

- docs/SCHEMA.md §7 lists `site_content` keys as seeded (`contact.details`, `social.links`, `seo.defaults`) rather than the keys
  the website reads (see §6 above; `src/lib/content/registry.ts` is the real list).
- docs/SCHEMA.md §8–§9 suggest email keys and function names (`donation_confirmation`, `create-donation`, `payment-webhook`)
  from before payments were built; the real ones are in docs/PAYMENTS.md and docs/EMAILS.md (`donation_receipt`,
  `create-checkout`, `payfast-itn`).
- docs/SECURITY.md recommends enabling Supabase Auth CAPTCHA without noting that the website does not yet support it (§4).
