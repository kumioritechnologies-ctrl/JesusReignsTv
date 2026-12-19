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

- **Newsletter double opt-in (POPIA).** New addresses are still single opt-in: anyone can subscribe any address, and
  the person gets one welcome email with an unsubscribe link. An address that unsubscribed can now be re-subscribed
  only by its owner while signed in; a visitor without an account who unsubscribed and wants back in has no
  self-service path (they can contact the ministry, or sign up). The full fix is a `pending` status with an emailed
  confirmation token (`confirm_newsletter(token)` stamps `consent_at`), which needs a new email template and a
  confirmation page/route.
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
- **Retention of abandoned checkouts (recommended job, POPIA minimisation):** `pending` donations and subscriptions
  that never received a notification keep the donor's name, email and phone. Schedule (pg_cron, run once in the SQL
  editor) a daily job that deletes donations with `status = 'pending'`, `provider_payment_id is null`, no
  `payment_events` row and `created_at < now() - interval '30 days'`, and subscriptions with `status = 'pending'`,
  `started_at is null` and no remaining donation. Confirm the retention period with finance first, and check that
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

### Text size at 200 % in the desktop header (ux-a11y-perf-11, partly open)

Page content now reflows at 320 px and at 200 % text size. The desktop header navigation still overflows horizontally
when the root font size is doubled at 1280 px, because the header switches between the phone menu and the full
navigation on a pixel breakpoint (`xl`, 1280 px). Moving that switch to an `em`-based breakpoint (so a larger default
font size shows the phone menu) is a design change to `SiteHeader.tsx` and `tailwind.config.ts` that was not made here.
