# Security notes and production configuration — Jesus Reigns TV

This file records security decisions that live outside the code, and the production settings that code cannot enforce.
Append to it; do not rewrite earlier sections.

---

## Data-security audit, 2026-12-18 — fixes and remaining production work

Code fixes are in `supabase/migrations/20261219090000_security_audit_data_fixes.sql`,
`supabase/functions/_shared/payments/{stored,process}.ts` and the event registration form. Regression tests:
`supabase/tests/sql/06_audit_fixes.sql`, `supabase/functions/_shared/payments/payfast.test.ts`
("stored secrets: …"), `src/features/community/lib/misc.test.ts` (`maxAttendees`).

| Finding | Status | What changed |
|---|---|---|
| `sec-data-payment-events-token-leak` (major) | Fixed in code | `token` and `signature` are moved out of `payment_events.payload` into the service-role-only `payment_event_secrets` by a trigger, for existing rows too. Re-processing merges them back. |
| `sec-data-testimony-image-repoint` (major) | Fixed in code | Moderators can clear but not set or change `image_path` / `video_url`. A testimony image is public only if it is in the author's own folder; `public_testimonies` hides any other path. |
| `sec-data-newsletter-resubscribe-forged-consent` (major) | Fixed in code; follow-up below | `subscribe_newsletter` changes an existing address only for its signed-in, verified owner. No client, staff included, can flip `unsubscribed` back to `subscribed` or edit `consent_at`. |
| `sec-data-event-registration-squatting` (major) | Partly fixed in code; production work below | The verified owner of an address replaces a registration someone else made with it. Duplicates by anyone else are silently ignored (no `23505` oracle). Guests can book at most 5 places. Unverified guest registrations still count toward capacity: see below. |
| `sec-data-newsletter-enumeration` (minor) | Fixed in code | No client INSERT into `newsletter_subscribers` except member managers; the RPC is the only way in. |
| `sec-data-finance-forge-processed-refund` (minor) | Fixed in code | Finance inserts cannot be `processed`; reviewer, `processed_at` and `provider_refund_id` are server-set on insert and update; `requested_by` is the donor or the caller. |

### Required in production (cannot be done in the database)

1. **Rate-limit the anonymous write endpoints at the edge** (Cloudflare / the hosting proxy in front of
   `https://<project>.supabase.co`, or a Supabase API gateway rule). Per client IP, suggested starting limits:
   - `POST /rest/v1/event_registrations`: 5 per 10 minutes, 20 per day.
   - `POST /rest/v1/rpc/subscribe_newsletter`: 5 per 10 minutes.
   - `POST /rest/v1/prayer_requests`, `/rest/v1/testimonies`, `/rest/v1/contact_submissions`,
     `/rest/v1/partnership_offers`: 5 per 10 minutes each.
   - `POST /functions/v1/create-checkout`: 10 per 10 minutes.
   Answer `429` above the limit. Without this, one visitor can still fill an event's capacity five places at a time
   with invented addresses, and can probe registrations by watching `get_event_registration_counts` (a duplicate
   registration does not change the count, a new one does — though the probe itself registers the address and
   emails its owner).
2. **Bot protection on the public forms.** The forms have a honeypot only. Enable Supabase Auth CAPTCHA
   (Turnstile or hCaptcha) for sign-up/sign-in, and put the same challenge in front of the anonymous form endpoints
   above (for example a Cloudflare WAF managed challenge on those paths), so scripted squatting is not free.
3. **Supabase Auth: keep "Confirm email" ON** (Dashboard → Authentication → Providers → Email). Owning an address
   is decided by `auth.users.email_confirmed_at` (`public.current_user_verified_email()`); with confirmations off,
   anyone could sign up as someone else's address, then take over that person's event registration or re-subscribe
   them to the newsletter.
4. **Never expose `payment_event_secrets` or `subscription_provider_tokens`** through any new view, RPC or export.
   Both have RLS on with no policies; keep it that way. If the finance admin ever needs the raw notification, build it
   in an edge function that drops `SECRET_PAYLOAD_KEYS` (`_shared/payments/stored.ts`).

### Recommended follow-ups (product decisions)

- **Newsletter double opt-in (POPIA): done** (`20261220110001_newsletter_double_opt_in.sql`). A new address is stored as
  `pending` and receives only a confirmation email; `confirm_newsletter(token)` subscribes it and stamps `consent_at` and
  `confirmed_at`. The token is 244 random bits (64 hex characters), stored only as a SHA-256 hash in `newsletter_confirmations` (no client
  access), expires after 48 hours and works once; at most one link is issued per address per 10 minutes and the worker sends
  at most 3 confirmation emails per address per day. An unsubscribed address comes back the same way: the form emails a new
  link and the row stays `unsubscribed` until its owner uses it, so a stranger still cannot override an opt-out. A link
  issued before the person last unsubscribed no longer confirms (`20261220110005`). No client,
  staff included, can set `subscribed` directly. Remaining decision: people subscribed before this change were not asked to
  re-confirm.
- **Event registration confirmation for guests.** The complete fix for seat squatting is to hold guest registrations
  as unconfirmed (not counted toward capacity) until the emailed link is clicked, and expire unconfirmed ones. That
  needs a new status, a confirmation route and a scheduled expiry job. Until then, edge rate limits (above) and
  event staff (who can cancel registrations in the admin) are the mitigation.
- **Account deletion** keeps the name and email on prayer requests and testimonies with `user_id` set to null, and an
  approved testimony stays public. Its image stops being public (it is no longer in the author's folder by the rule
  above). Decide whether deletion should also anonymise or unpublish these.

---

## Application-security audit, 2026-12-18 — fixes and remaining production work

Code fixes: `supabase/migrations/20261219100000_security_audit_app_fixes.sql`, `supabase/functions/_shared/{client-ip,dispatch}.ts`,
`supabase/functions/_shared/payments/{process,payfast,provider,rate-limit}.ts`, `supabase/functions/{payfast-itn,create-checkout,admin-finance}/index.ts`,
`src/lib/content/useContent.ts`, `src/lib/auth/paths.ts`, `vite.config.ts`, `public/_headers`. Regression tests:
`supabase/tests/sql/07_audit_app_fixes.sql`, `supabase/functions/_shared/{client-ip,dispatch}.test.ts`,
`supabase/functions/_shared/payments/{reject,rate-limit}.test.ts`, `src/lib/content/useContent.test.ts`,
`src/lib/auth/guards.test.ts`, `src/test/securityConfig.test.ts`.

| Finding | Status | What changed |
|---|---|---|
| `sec-app-itn-unauth-write-flood` (major) | Fixed in code | `payfast-itn` stores nothing for a notification whose signature did not verify (only a `console.warn` summary: stage, reason, IP, size, field count, SHA-256). Signed rejections are stored once per distinct body (`rejected:<stage>:<sha256>`). docs/PAYMENTS.md §6. |
| `sec-app-no-security-headers` (major) | Config added; must be wired up at the host | `public/_headers` (Netlify / Cloudflare Pages format, copied into `dist/`). See "Hosting security headers" below. |
| `sec-app-checkout-no-rate-limit` (major) | Fixed in code; edge limits and bot check still required | `create-checkout` answers `429 rate_limited` above 10 checkouts per IP / 5 per donor email per 10 minutes (`take_checkout_slot`). docs/PAYMENTS.md §2. |
| `sec-app-itn-xff-spoofable` (minor) | Fixed in code; hop count must be confirmed on the hosted project | The caller IP is the right-most `x-forwarded-for` entry (minus `CLIENT_IP_TRUSTED_HOPS`) or `CLIENT_IP_HEADER`. See "Client IP" below. |
| `sec-app-admin-finance-proto-dispatch` (minor) | Fixed in code | Actions are looked up with `Object.hasOwn` (`ownHandler`); `toString`, `constructor`, `__proto__` … answer `400 Unknown action.` |
| `sec-app-prod-sourcemaps` (minor) | Fixed in code | `build.sourcemap: false`. |
| `sec-app-site-content-url-unvalidated` (minor) | Fixed in code | Trigger `site_content_validate_urls` (https-only URL/image fields, no script URLs anywhere) and `mergeContent` ignores non-`https:` URL/image values in the browser. |
| `sec-app-deps-react-router` (minor) | Not fixed (dependency upgrade); mitigated | See "react-router advisories" below. `safeNextPath` now also rejects control characters. |

### Hosting security headers (required before launch)

The site is a static SPA; the headers must come from the host. `public/_headers` holds the policy for Netlify and
Cloudflare Pages. On any other host (Vercel `vercel.json` `headers`, nginx `add_header … always`, S3+CloudFront response
headers policy, Firebase `firebase.json` `headers`) set **exactly the same headers on every path**:

```
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data: blob:; media-src 'self' https: blob:; font-src 'self' data:; connect-src 'self' https://<ref>.supabase.co wss://<ref>.supabase.co; frame-src https://www.youtube-nocookie.com https://www.youtube.com; frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self' https://www.payfast.co.za https://sandbox.payfast.co.za; manifest-src 'self'; worker-src 'self' blob:; upgrade-insecure-requests
X-Frame-Options: DENY
Strict-Transport-Security: max-age=31536000; includeSubDomains
X-Content-Type-Options: nosniff
Referrer-Policy: strict-origin-when-cross-origin
Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()
Cross-Origin-Opener-Policy: same-origin-allow-popups
```

1. Replace `https://*.supabase.co wss://*.supabase.co` in `public/_headers` with the project's own origin
   (`https://<ref>.supabase.co wss://<ref>.supabase.co`, or the custom API domain) before deploying.
2. `form-action` must keep `https://www.payfast.co.za` (checkout POSTs a form there). Drop the sandbox host in
   production once live payments are confirmed.
3. `style-src 'unsafe-inline'` is needed for the printable receipts (an inline `<style>` in `ReceiptView` and in the
   finance receipt blob). Scripts stay `'self'` only.
4. Only add `includeSubDomains`/`preload` to HSTS if every subdomain of the site's domain serves HTTPS.
5. Verified locally (2026-12-18): the production build served with these headers (Supabase origin swapped for the
   local gateway) rendered `/`, `/watch`, `/give`, `/partner`, `/events`, `/testimonies`, `/prayer`, `/login`, `/admin`,
   `/admin/finance` and `/member/giving` in Chromium with no CSP violation except local `http://` storage images
   (allowed by `img-src https:` in production), and a cross-origin page framing `/admin` was blocked by
   `frame-ancestors 'none'`. YouTube playback and the PayFast form post could not be exercised from the sandbox:
   check both once on the staging host.
6. After deploying, check with `curl -sI https://<site>/admin` and a browser console that there are no CSP reports.

### Source maps

`vite.config.ts` now builds with `sourcemap: false`. If an error tracker is adopted, switch to `'hidden'`, upload the
maps from CI to the tracker, and delete `dist/**/*.map` before the deploy step so they are never public.

### Client IP (required configuration before go-live)

`payfast-itn` (PayFast source check) and `create-checkout` (rate limit) take the caller IP from
`supabase/functions/_shared/client-ip.ts`:

- `CLIENT_IP_HEADER` set (e.g. `cf-connecting-ip`): that header only. Use it only if the platform guarantees to
  overwrite it on every request (a client can send any header that the platform does not overwrite).
- Otherwise the **right-most** `x-forwarded-for` entry after skipping `CLIENT_IP_TRUSTED_HOPS` (default 0). Each proxy
  appends the peer it received the request from, so the left-most entry is client-controlled and is never used.

The hosted Supabase proxy chain could not be inspected from the audit sandbox. Before go-live: send a test request
from a known IP to a function that logs `x-forwarded-for` (temporarily), see where that IP appears counting from the
right, and set `CLIENT_IP_TRUSTED_HOPS` to the number of entries to its right. If the hop count is wrong the source
check fails closed (genuine ITNs answered `400` and stored as signed `rejected:source:…` rows, which finance can see;
PayFast resends), and rate limits would count a proxy address instead of the caller. As a stop-gap
`PAYFAST_SKIP_SOURCE_CHECK=true` keeps payments safe (the signature and validate postback still apply).

### Rate limits and bot protection (still required)

- The edge limits in the previous section remain required, including `POST /functions/v1/create-checkout`
  (10 per 10 minutes per IP) and add `POST /functions/v1/payfast-itn`: **60 per minute per IP**, which is far above
  PayFast's real traffic. Supabase does not rate-limit `verify_jwt = false` functions.
- The in-function checkout limit (10 per IP / 5 per email per 10 minutes) bounds one address; a botnet with many IPs
  and invented emails is not bounded by it. Put a bot challenge (Cloudflare Turnstile) in front of anonymous
  checkouts if abuse appears; that needs a front-end widget and a server-side token check in `create-checkout`.
- **Retention of abandoned checkouts (recommended job, POPIA minimisation):** checkouts nobody paid are closed by
  the reconcile job after 7 days (`status = 'cancelled'`, `abandoned_at` set; docs/PAYMENTS.md §6.2) but still keep
  the donor's name, email and phone. Schedule (pg_cron, run once in the SQL editor) a daily job that deletes
  donations with `status = 'cancelled'`, `abandoned_at < now() - interval '30 days'`, `provider_payment_id is null`
  and no `payment_events` row, and subscriptions with `status = 'cancelled'`, `abandoned_at` set, `started_at is null`
  and no remaining donation. Confirm the retention period with finance first, and check that
  the `donations_lifecycle` trigger allows the delete.
- `rejected:%` rows in `payment_events` are now only signed ones, one per distinct body. Old `rejected:<uuid>` rows
  from before this change can be deleted once finance no longer needs them.

### react-router advisories (open)

`npm audit --omit=dev` reports react-router 6.0.0 – 7.18.2 (high): GHSA-wrjc-x8rr-h8h6 (backslash open redirect in
`<Link>`/`useNavigate`), GHSA-7m2v-44vx-v55w (tab character in `redirect()`), GHSA-x8j4-g9rr-8j87 (ReDoS in
`matchPath`), GHSA-337j-9hxr-rhxg (SSR only; this app is client-rendered). 6.30.6 is the latest 6.x and is affected; the
only fix is 7.18.8+, a major upgrade (React Router 7 / `react-router-dom` → `react-router`), which was not done during
the audit because it touches every route and other engineers were running e2e tests against the dev server.
Mitigations in place: the only user-controlled navigation target, `?next=` after login, goes through `safeNextPath`,
which rejects absolute URLs, `//`, backslashes and (now) every control character; the app does not use `redirect()`
loaders. **Action:** plan the v7 upgrade (enable the v6 `future` flags first, then switch packages) and re-run
`npm audit --omit=dev`.

### Audit leftovers for the user to decide

The application audit left two `audit_log` rows (ids 1244 insert, 1245 delete) on `site_content` key `site.social` from
a test write that was deleted at once. They record a real (reverted) change; delete them only if the activity feed
should not show it.

## UX / accessibility / performance audit, 2026-12-18 — production configuration

Code fixes for findings `ux-a11y-perf-01` … `-13` are in the app (see the tests named after each finding). The items
below cannot be finished in code and must be configured on the production host.

### Link previews for individual pages (ux-a11y-perf-04)

- The served `index.html` now carries default `<title>`, `description`, `og:*` and `twitter:*` tags (written at build
  time from `src/lib/seoDefaults.ts` by `vite.config.ts`), so every shared URL gets a title card and the default image.
- **Build with `VITE_SITE_URL` set** (e.g. `VITE_SITE_URL=https://jesusreigns.tv npm run build`). Without it `og:image`
  is the relative `/og-default.png`, which Facebook, WhatsApp, X and LinkedIn do not resolve reliably.
- **Still open: per-page previews.** Crawlers do not run JavaScript, so `/watch/:slug` and `/events/:slug` (and every
  other page) are shared with the *site default* title, description and image, not the page's own. To fix, pick one:
  1. a host function (Netlify Edge Function / Cloudflare Pages Function) on `/watch/*` and `/events/*` that reads the
     row through the Supabase REST API with the anon key (`videos?slug=eq.<slug>&is_published=is.true`, `events?slug=eq.<slug>&status=neq.draft`),
     and rewrites `<title>`, `description`, `og:title`, `og:description`, `og:image`, `og:url`, `og:type` (and the
     JSON-LD) in `index.html` before returning it, escaping every value; keep the response `Cache-Control` short
     (≤ 5 minutes) so edits show up; or
  2. prerender the public routes at build time (the sitemap script already lists them) and redeploy on content change.
  Keep the existing `data-rh="true"` on injected tags so react-helmet-async replaces them after hydration.

### Deploys and stale chunks (ux-a11y-perf-02)

The app now recovers from a missing lazy chunk (one automatic reload, then a branded "Reload page" panel). Make the
host help it:
- Serve `index.html` (every SPA fallback path) with `Cache-Control: no-cache` so a reload always gets the new chunk
  names. `public/_headers` sets long-lived caching only for `/assets/*`; confirm the host's default for HTML is not a
  long `max-age` (Netlify and Cloudflare Pages revalidate HTML by default; S3/CloudFront and nginx often do not).
- Keep the previous deploy's `/assets/*` files available for a day or so (atomic deploys on Netlify/Cloudflare do this
  for cached CDNs only; on a plain bucket, upload new assets without deleting old ones and prune later).
- Unknown paths return the SPA with HTTP 200 (pages render `noindex`). If the host supports it, return 404 for paths
  outside the route table.

### Vendor caching (ux-a11y-perf-12)

`vite.config.ts` now emits `vendor-react`, `vendor-supabase` and `vendor-query` chunks. They are content-hashed and
covered by the existing `/assets/*  Cache-Control: public, max-age=31536000, immutable` rule; nothing else is needed.

### Text size at 200 % in the desktop header (ux-a11y-perf-11, fixed)

Page content reflows at 320 px and at 200 % text size. The header used to overflow when the root font size was doubled
at 1280 px, because it chose between the menu button and the full navigation on a pixel breakpoint alone. `SiteHeader.tsx`
now also measures whether the logo, the links and the buttons fit in the row (on resize, on font load and when the text
size changes) and shows the menu button whenever they do not, at any width. `e2e/admin-platform.spec.ts` checks 1280 px
at 200 % (visitor) and 150 % (signed-in staff).

## Payments operations (guest links, guest gifts, payment notifications)

- **Guest "stop my regular gift" link** (docs/PAYMENTS.md §4.1). The token is an HMAC-SHA256 over a fixed purpose, the
  subscription id and an expiry, keyed with the edge-function secret `GUEST_LINK_SECRET` (never in the frontend). It is
  verified in `guest-subscription` with a constant-time comparison before anything is read; every failure before that is
  the same `404`. The function is POST-only, answers with amount, currency, frequency and status only, refuses gifts
  that belong to an account, and can do exactly one thing: stop that gift. The token travels in the URL fragment and is
  removed from the address bar on load. Residual risk: possession of the email is the credential. Add the function to
  the edge rate limits: `POST /functions/v1/guest-subscription`, 20 per minute per IP.
- **Guest gifts → account** (`link_guest_gifts`). SECURITY DEFINER, fixed empty `search_path`, executable by
  `service_role` only, and run by triggers on `auth.users`. It reads the address and `email_confirmed_at` from
  `auth.users` itself and does nothing for an unconfirmed or anonymous user, so it cannot be pointed at an address the
  account has not proved it owns. It depends on Supabase Auth "Confirm email" being ON (and on any future social
  login only reporting verified addresses). A failure inside it is logged as a warning and never blocks sign-up.
- **Payment notifications screen.** `payment_events` stays read-only for finance roles through RLS and unwritable for
  every client. Retry and "mark as handled" go through `admin-finance` (role checked on every call); the handled
  columns record who and when. The alert email carries event ids and the technical reason only, never giver details.

## Email and community additions (2026-12-20 migrations)

- **Ministry updates (bulk email).** Only `super_admin` and `ministry_admin` can count recipients or send
  (`can_send_updates()` is checked inside `count_ministry_update_recipients` and `send_ministry_update`, both
  `SECURITY DEFINER` with an empty `search_path`; the admin route guard is only a convenience). `ministry_updates` has RLS
  with read access for those two roles and no client writes; every send is written to `audit_log` with the sender. The
  address list is never returned to a browser (`ministry_update_recipients` is `service_role` only). The sender must confirm
  the exact recipient count: the server refuses if it changed. Subject and body are plain text; the subject cannot contain
  control characters (no header injection) and the body is HTML-escaped by the shared email layout.
- **Unsubscribe tokens for members and partners** live in `email_list_tokens` (RLS on, no client access).
  `unsubscribe_email_list(token, list)` is callable by anyone holding the token and can only switch a preference **off**.
- **Event change notices.** `event_change_notices` is readable by event staff only and written only by the trigger.
  Registrant emails are queued inside the database, so they cannot be skipped or forged from the client.
- **Retention.** `purge_email_outbox` and `purge_unconfirmed_newsletter` are `service_role` only, enforce minimum periods,
  and are reached through `POST /process-email-outbox/maintenance`, which requires the cron secret.

## Admin and platform additions (2026-12-20 migrations)

- **Staff invitations.** Only the `admin-invite-staff` edge function can invite: it checks the caller's `super_admin` role
  in the database on every call, uses the Auth admin API with the service role key (never in the browser), and records the
  invitation through `record_staff_invitation` (SECURITY DEFINER, fixed `search_path`, executable by `service_role` only),
  which checks the role again, grants the optional staff role with `granted_by` set, and writes the audit entry with the real
  inviter. `staff_invitations` has RLS on: super administrators can read it, nobody can write it from the browser.
- **No takeover through an invitation.** An address that already has a confirmed account is refused (grant the role on the
  Staff roles screen instead). An address someone registered but never confirmed is also refused, so an invitation cannot
  confirm an account whose password another person chose. No password is ever set or sent by staff: the invited person
  chooses it on `/invitation` after opening the single-use link, and agrees to the privacy policy there.
- **A role granted with an invitation exists before the person accepts**, but cannot be used until they open the link (the
  account has no password and is unconfirmed). Removing the role under Current staff takes the access back; the pending
  invitation link then only creates an ordinary member account.
- **That role lapses after 7 days** (migration `20261220120002`). The emailed link expires quickly, but the address can be
  confirmed much later by other means (a password-reset email, for example). When an invited address is confirmed more than
  7 days after the invitation was last sent, the trigger `tg_staff_invitation_accepted` removes every role on the account
  before the confirmation completes, closes the invitation without a role and writes an audit entry; if the role cannot be
  removed the confirmation fails instead. "Send again" renews the 7 days. The 7 is in that function and, for the label on
  the Staff roles screen only, in `INVITATION_VALID_DAYS` (`src/features/admin/core/invitations.ts`).
- **Invitations need "Confirm email" on.** With it off, a sign-up using an invited address would be signed straight in to
  the invited account, role included. `admin-invite-staff` reads the Auth service's public settings on every call and
  refuses (`confirm_email_off`) when sign-ups are confirmed without an email. Keep "Confirm email" on (DEPLOYMENT.md §5).
- **Public announcements.** The home page reads `announcements` with the anon key. RLS returns a visitor only rows with
  audience `public` that are published and inside their window; member and partner announcements never leave the database
  for a visitor (asserted in `supabase/tests/sql/10_admin_platform.sql` and `e2e/admin-platform.spec.ts`).
- **Sitemap function.** `verify_jwt` is off because crawlers carry no token. It reads only what the anon key can read, accepts
  GET/HEAD only, and a rebuild inside its ten-minute reuse window can be forced only with the service role key.
- **Search defaults.** The default description and share image are ordinary `site_content` (`site.seo`), editable by
  content staff only; the image must be an `https://` address and the description is cut at 300 characters.

## Abuse protection (migration 20261220130000)

Code: `supabase/migrations/20261220130000_abuse_protection.sql`, `supabase/functions/captcha-pass/`, `src/lib/captcha/`,
the six public forms and the auth forms, `public/_headers`. Tests: `supabase/tests/sql/11_abuse_protection.sql`,
`supabase/functions/captcha-pass/verify_test.ts`, `src/lib/captcha/*.test.*`, `src/features/member/captchaForms.test.tsx`,
`src/features/site/components/captchaForms.test.tsx`, `e2e/abuse-protection.spec.ts`.

### Flood limits in the database (always on)

Every public submission passes through `public.submission_guard` (a trigger on `prayer_requests`, `contact_submissions`,
`testimonies`, `partnership_offers` and `event_registrations`, and a call inside `subscribe_newsletter`). It does not matter
which client sent the row. The limits are rows in `public.submission_limits`, which only a super administrator can read or
change (SQL editor; there is no admin screen). **No limit uses the caller's IP address or any request header**: the keys
are the address typed on the form, the signed-in account, the event, and the form as a whole.

| Form | One sender (address or account) | Everyone without a confirmed account, together |
|---|---|---|
| Prayer request | 5 per 24 hours | 120 per hour |
| Contact message | 5 per 24 hours | 60 per hour |
| Testimony | 3 per 24 hours | 40 per hour |
| Partnership offer | 3 per 24 hours | 40 per hour |
| Event registration | 10 per 24 hours | 300 per hour, and 60 guest registrations per event per hour |
| Newsletter sign-up | one confirmation link per 10 minutes (existing rule) | 200 unconfirmed sign-ups per hour |

- **Exempt:** staff (any role), the service role and the database owner. Staff can always record a phoned-in request.
- **Signed-in members with a confirmed address** are subject only to the per-sender limit. The whole-form limits and the
  guest limits do not apply to them, so a flood of invented addresses cannot lock members out. The refusal tells a visitor
  to try later or sign in.
- **Who is one sender** (review fix, migration 20261220130001). A member with a confirmed address is counted by
  account only: messages that a stranger sent with the member's address typed in do not use up the member's allowance,
  and typing another address does not give the member a fresh one. Everyone else is counted by the address on the form
  and, if signed in, by account too. A visitor who is not signed in can still be refused because someone else used
  their address; the refusal tells them to wait, and signing in avoids it.
- **Who is a guest.** An account whose address is not confirmed is treated as a guest, and its rows count toward the
  whole-form limits and the guest event limits like anonymous rows. Signing up without confirming buys nothing.
- **Newsletter:** a member skips the whole-form limit only when subscribing their own confirmed address. For any other
  address the 200-per-hour limit applies to members too, so one account cannot queue unlimited confirmation emails.
- **What a refusal reveals.** `rate_limited:sender` and `rate_limited:guest_events` tell the sender that the address
  they typed has been used several times recently (or holds registrations for several upcoming events). That is the
  price of a per-address limit with a clear error; no names, counts or content are disclosed.
- A prayer request or testimony sent with no address and no account has no sender to count; only the whole-form limit
  applies to it.
- Refusals are `PT429` (HTTP 429) with `details` = `rate_limited:sender | overall | event | guest_places | guest_events`.
  The forms turn these into plain sentences (`src/lib/captcha/errors.ts`) and keep what the person typed.
- The whole-form limits are a circuit breaker, not a precise control: someone sending many invented addresses can still
  use up an hour's allowance for visitors who are not signed in. That is the trade against unlimited rows and unlimited
  acknowledgement emails to strangers. The numbers are a starting point; watch real traffic and adjust the rows, e.g.
  `update public.submission_limits set overall_max = 300 where form = 'prayer_request';`
- The edge rate limits per IP listed earlier in this file are still recommended: these database limits bound the damage,
  they do not make scripted requests cost anything.

### Guest event places (partial fix for `sec-data-event-registration-squatting`)

Guest registrations (no confirmed account) still count toward capacity at once. What changed, without needing email:

- **Per event:** guests together may newly take at most `greatest(10, 50% of capacity)` places in any hour
  (`guest_hold_min_places`, `guest_hold_capacity_percent`, `per_event_window`). Above that a guest is refused with a
  message to try later or sign in; members with a confirmed address still register and can use the remaining places.
  A script can therefore no longer fill a large event in seconds, and members keep access to the other half for the first
  hour. Waiting-list places are not counted. Events with a capacity of 10 or less are not slowed by this rule.
- **Per address:** a guest address can be registered for at most 3 upcoming events at a time (`guest_open_events_max`)
  and can make 10 registrations in 24 hours.
- **Still open (needs email):** a patient script can still take half of a large event per hour with invented addresses.
  The complete fix remains the one described above under "Event registration confirmation for guests": hold guest places
  as unconfirmed until the emailed link is used, do not count them toward capacity, and expire them. That needs a new
  status, a confirmation email and route, and a scheduled expiry job; it was not built because it depends on a working
  email provider and scheduler, neither of which exists yet (KNOWN-LIMITATIONS.md §3, §5).

### CAPTCHA (Cloudflare Turnstile), off by default

Nothing is shown, and no third-party script is requested, unless the website is built with `VITE_TURNSTILE_SITE_KEY`.

- **Auth forms** (sign-up, sign-in, password reset request, "send the confirmation email again", and the current-password
  check in Account settings): the token is passed as `captchaToken`, which Supabase Auth verifies itself once CAPTCHA
  protection is enabled in the Auth settings with the Turnstile secret key.
- **Public forms** (prayer request on the homepage and on /prayer, contact, guest event registration, newsletter,
  partnership offer, testimony), for visitors who are not signed in: the browser sends the token and the submission to the
  edge function `captcha-pass`. The function verifies the token with Turnstile using `TURNSTILE_SECRET_KEY` and only then
  records a pass (`public.captcha_passes`): a SHA-256 hash over the form, the address, the event and the text, valid once,
  for 10 minutes. The form is then sent as usual. When the form's `require_captcha` switch is on, `submission_guard`
  accepts the row only if a matching unused pass exists (`PT403`, `details = captcha_required` otherwise). A pass cannot
  be collected for one message and spent on another, and calling the function without a genuine token writes nothing.
  No custom request header is involved. The table holds no personal data and has no client access.
- **The switch is in the database, not the browser.** Showing the widget proves nothing by itself; the check is only
  enforced once `require_captcha` is true for a form. Turn it on only after the site key, the secret key and the function
  are deployed (DEPLOYMENT.md §13), otherwise visitors who are not signed in cannot send that form.
- Signed-in members with a confirmed address and staff are not asked.
- Fails closed: if Turnstile cannot be reached or the secret is wrong, the function answers 503, no pass is issued, and
  the form says the check is unavailable. With `require_captcha` on, visitors who are not signed in then cannot send that
  form until it recovers (members still can).
- **CSP:** `public/_headers` now allows `https://challenges.cloudflare.com` in `script-src` and `frame-src`, which is all
  Turnstile needs. It is the only third-party script origin. If the ministry decides never to use the CAPTCHA, remove
  both entries again. The policy copied earlier in this file predates this change; `public/_headers` is the current one.
- **Not verified:** the real Turnstile widget and Cloudflare's verification endpoint were never reached from the build
  environment, and Supabase Auth CAPTCHA was never switched on (the local auth server has it off). The tests use a
  stand-in for Cloudflare's script and a fake HTTP client. Check the whole path once on staging (DEPLOYMENT.md §13).
- `create-checkout` (giving) is not behind the CAPTCHA; it keeps its own rate limit.

## Live security checks (20 December 2026)

Seven checks were run against the live site with two temporary member accounts (deleted afterwards): row-level security on
every table, read and write probes as a visitor and as a member, staff-only database functions and Edge Functions, a forged
PayFast notification, storage access, secrets in the built files and in git history, response headers and `npm audit`.
Script injection was tested on the local stack (same code) so that no payload was stored in the live database.

- **Found and fixed:** `has_role()` and `has_any_role()` answered about any account id, so a caller who knew an id could learn
  whether that account held a role. Migration `20261220140000_role_checks_only_for_self.sql` makes them answer about another
  account only for server-side callers; test `supabase/tests/sql/12_role_checks_only_for_self.sql`.
- **Advisor flags left as designed:** `public_testimonies` is a definer view on purpose (approved, consented rows and limited
  columns only); helper functions are executable by `anon`/`authenticated` because the policies call them, and each checks the
  caller itself; `pg_net` is installed in `public`.
- **Still open:** leaked-password protection (paid plan), edge rate limits and CAPTCHA (Cloudflare account), the forged-notification
  path answers 500 while PayFast is unconfigured (re-test after merchant details are set), and the live admin screens have only
  been exercised on the local stack.
