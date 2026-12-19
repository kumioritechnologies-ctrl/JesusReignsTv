# Transactional email — Jesus Reigns TV (`docs/EMAILS.md`)

Owner: email delivery engineer. This covers every email the platform sends **except** Supabase Auth's own
emails (confirm email, password reset, magic link, email change), which GoTrue sends using the templates in
`supabase/templates/` (membership engineer). Both sets share one look: midnight header with the
"Jesus Reigns TV" wordmark, a thin gold rule, a white card on ivory, serif headings, a gold primary button.

**Contents:** 1 How it works · 2 Files · 3 Templates · 4 Communication preferences · 5 Environment ·
6 Providers · 7 Scheduling (production and local) · 8 Delivery guarantees · 9 Operations · 10 Tests ·
11 Adding a template · 12 Known limits

---

## 1. How it works

```
DB trigger / edge function ──enqueue_email()──▶ public.email_outbox (pending)
                                                     │  every minute
scheduler ──POST /functions/v1/process-email-outbox──▶ claim_email_batch(20)   (pending → sending, attempts+1)
                                                     │  for each row: render template → check still wanted → send
                                                     ├─ mark_email_sent(id, provider_message_id)        → sent
                                                     ├─ mark_email_failed(id, error)  → pending, retry in 2^attempts min; failed at max_attempts (5)
                                                     ├─ permanent error (unknown template, bad payload, recipient rejected) → failed now
                                                     └─ no longer wanted (unsubscribed, registration cancelled)            → cancelled
```

Nothing sends email synchronously from a user request. The outbox, its RPCs and the triggers that enqueue are
defined in `supabase/migrations/20261218100000_foundation.sql` (docs/SCHEMA.md §8). Newsletter double opt-in,
event change notices, outbox retention and ministry updates are in the `2026122011000x_*.sql` migrations.

## 2. Files

| Path | What |
|---|---|
| `supabase/functions/process-email-outbox/index.ts` | HTTP entry: worker endpoint and `/maintenance` (both CRON_SECRET), and the one-click unsubscribe endpoint |
| `supabase/functions/process-email-outbox/maintenance.ts` | Retention: deletes old sent/cancelled outbox rows and stale unconfirmed newsletter sign-ups (§9a) |
| `supabase/functions/process-email-outbox/worker.ts` | The drain loop (pure; unit-tested with fakes) |
| `supabase/functions/process-email-outbox/store.ts` | Database side: the RPCs, fenced `failed`/`cancelled` updates, "still wanted?" checks |
| `supabase/functions/process-email-outbox/policy.ts` | Pure "still wanted?" rules that look at other outbox rows: per-recipient limits, one deletion notice per pending request (§4a) |
| `supabase/functions/process-email-outbox/secret.ts` | Constant-time secret comparison |
| `supabase/functions/process-email-outbox/deno.json` | `nodeModulesDir: none` (npm packages from Deno's cache, as on hosted Supabase) + lint config |
| `supabase/functions/_shared/email/templates.ts` | Every template: subject, copy, payload validation, category |
| `supabase/functions/_shared/email/layout.ts` | Branded HTML layout (light + dark) and the plain-text alternative |
| `supabase/functions/_shared/email/provider.ts` | `resend` (HTTPS) and `smtp` (npm:nodemailer) providers |
| `supabase/functions/_shared/email/config.ts` | Environment parsing and validation |
| `supabase/functions/_shared/email/{escape,format,payload,errors}.ts` | Escaping, money/date formatting, payload readers, error classes |
| `supabase/functions/_shared/email/testdata/samples.ts` | A realistic sample payload for every template |
| `*_test.ts` next to the code | Deno tests (§10) |
| `supabase/migrations/20261218180000_email_outbox_recipient_idx.sql` | Partial index `(recipient_email, updated_at) where status in ('sent','sending')` for the per-recipient limit lookup |

## 3. Templates

Every template renders a multipart email: HTML (table layout, inline styles, no images, no web fonts, works at
320–600 px, explicit dark-mode palette via `prefers-color-scheme` and Outlook.com's `data-ogsc`) **and** a
plain-text part. Templates build plain-text blocks; the layout escapes every value in one place, so nothing a
user typed (names, titles, venues…) can inject HTML. Links supplied in payloads (`manage_url`, `give_url`) are
used only if they point at `SITE_URL`'s origin; otherwise the template falls back to its own link.

Several of these emails can be triggered by anyone, for any address, without signing in (prayer requests,
testimonies, newsletter sign-ups, event registrations). So templates never echo free text from the submitter
beyond a name, and a name is used (greeting, `Welcome, …` heading, `To:` display name) only if it reads as a
person's name: letters in any script, spaces, apostrophes, hyphens and a full stop at the end of a word
(`safePersonName` in `templates.ts`). Anything with digits, `/`, `:`, `@` or a dot inside a word
(`https://…`, `evil.example`, `Call 0800…`) falls back to "Hello," and no display name. The testimony title is
not shown.

| template_key | Enqueued by | Category | Subject | Payload (validated) |
|---|---|---|---|---|
| `member_welcome` | trigger: email confirmed | essential | Welcome to Jesus Reigns TV | `{ first_name? }` |
| `account_deletion_requested` | `request_account_deletion()` | essential | We received your request to delete your account | `{ requested_at }` |
| `prayer_request_received` | trigger: prayer request inserted | transactional | We have received your prayer request | `{ prayer_request_id, category, follow_up_permitted }` — the prayer text is never in the payload or the email |
| `testimony_received` | trigger: testimony inserted | transactional | Thank you for sharing your testimony | `{ testimony_id, title?, consent_to_publish }` — `title` is validated but deliberately not shown |
| `newsletter_confirm` | `newsletter_issue_confirmation()`: a new address signed up, or an unconfirmed / unsubscribed address asked again (at most one link per address per 10 minutes) | transactional | Confirm your subscription to Jesus Reigns TV updates | `{ confirm_token (64 hex), expires_at }` → button to `SITE_URL/newsletter/confirm?token=…`. The token is removed from the stored payload once the row is `sent` or `cancelled` |
| `newsletter_welcome` | trigger: a subscription became `subscribed` (the owner used the confirmation link, or a signed-in member subscribed their own verified address). Never sent to an unconfirmed address | subscription | You are subscribed to Jesus Reigns TV updates | `{ unsubscribe_token }` → link `SITE_URL/newsletter/unsubscribe?token=…` |
| `event_update` | trigger on `events`: staff cancelled, postponed or reinstated a published event, or changed its date/time or venue (§4c) | transactional | Cancelled: <event> / Postponed: <event> / Going ahead: <event> / New date or time: <event> / New venue: <event> / New date and venue: <event> | `{ notice_id, change ('cancelled'\|'postponed'\|'reinstated'\|'changed'), date_changed, venue_changed, registration_id, registration_status, attendees_count, event_id, event_title, event_slug, starts_at, ends_at, timezone, is_online, venue_name, address, city, country, contact_email, contact_phone, previous_starts_at, previous_ends_at, previous_timezone, previous_is_online, previous_venue_name, previous_address, previous_city, previous_country }` |
| `ministry_update` | `send_ministry_update()` and the worker's `queue_ministry_update_batches()` (§4b) | subscription | the subject the administrator typed | `{ update_id, list ('newsletter'\|'ministry'\|'events'\|'partners'), unsubscribe_token }`. Subject and body are **not** in the payload: the worker reads them from `ministry_updates` when it claims the row. The body is plain text, escaped by the layout |
| `event_registration_confirmation` | trigger: registration inserted (not for a duplicate the database silently ignores; SCHEMA.md §4.3) | transactional | You are registered: <event> / You are on the waitlist: <event> | SCHEMA.md §8 (times shown in the event's own time zone) |
| `donation_receipt` | payments (PAYMENTS.md §7) | essential | Thank you for your gift – receipt JRTV-… | `{ donation_id, receipt_number, amount_cents, currency, frequency, category_name?, project_name?, paid_at, provider?, donor_name?, is_recurring_charge?, manage_url?, guest_cancel_url?, guest_cancel_expires_at? }` — the guest link (PAYMENTS.md §4.1) is shown only for a regular gift without an account and only when it points at our own `/give/manage` page |
| `partnership_confirmation` | payments | essential | Your monthly/annual partnership is confirmed | `{ subscription_id, amount_cents, currency, frequency, category_name?, project_name?, started_at?, next_billing_date?, donor_name?, manage_url?, guest_cancel_url?, guest_cancel_expires_at? }` |
| `recurring_payment_failed` | payments | essential | We could not process your monthly/annual gift | `{ subscription_id, donation_id, amount_cents, currency, frequency, category_name?, failure_count?, donor_name?, give_url?, manage_url?, guest_cancel_url?, guest_cancel_expires_at? }` |
| `subscription_cancelled` | payments | essential | Your monthly/annual gift has been cancelled | `{ subscription_id, amount_cents, currency, frequency, category_name?, cancelled_at?, cancelled_by?, donor_name? }` |
| `payment_needs_attention` | payments: reconcile job, to finance staff (PAYMENTS.md §6.3) | essential | A payment notification needs attention / N payment notifications need attention | `{ count, events: [{ event_row_id, event_id, problem, received_at, processed }] }` — no giver details; button to `SITE_URL/admin/payment-events` |
| `refund_processed` | payments | essential | Your refund for receipt JRTV-… | `{ donation_id, receipt_number?, refund_amount_cents, refunded_amount_cents, amount_cents, currency, fully_refunded, donor_name? }` |

Money is always integer minor units + ISO currency, formatted like the site (`en-ZA` for rand, `en-GB`
otherwise, full minor units on receipts). Dates are `en-GB` in `Africa/Johannesburg` unless the event has its
own zone. A row whose `template_key` is not in this table, or whose payload is missing/has a malformed field,
is marked `failed` immediately with a message naming the problem (e.g.
`Permanent: UnknownTemplateError: Unknown template_key "x". Known keys: …`, `Permanent: PayloadError: payload.amount_cents must be an integer`).
The rest of the batch is unaffected.

## 4. Communication preferences

- **Essential** (receipts, payment notices, account security/deletion, welcome) and **transactional** (a direct
  reply to something the person just did: prayer, testimony, event registration) always send. Their footer says
  why the person got the email; there is no unsubscribe link because there is nothing to unsubscribe from.
- **Subscription** mail (`newsletter_welcome`, `ministry_update`) exists only because the person opted in. Before
  sending, the worker checks that the opt-in still stands (`newsletter_subscribers.status` for a newsletter token,
  the member's preference or the partner record for the other lists, via `email_list_still_wanted`); if they have
  opted out since, the row is `cancelled` ("Not sent: the recipient has unsubscribed"). It carries a visible unsubscribe link to
  `/newsletter/unsubscribe?token=…` (the site page asks for a button press, so link scanners cannot
  unsubscribe people) **and** the headers
  `List-Unsubscribe: <SUPABASE_URL/functions/v1/process-email-outbox/unsubscribe?token=…>` and
  `List-Unsubscribe-Post: List-Unsubscribe=One-Click` (RFC 8058). Gmail/Yahoo/Apple POST to that URL when the
  person presses "Unsubscribe" in their mail app; it calls `unsubscribe_email_list(token, list)`. A GET on the same
  URL redirects (303) to the site page. For a member's or partner's preference the links carry `&list=ministry`,
  `&list=events` or `&list=partners`; without `list` the token is a newsletter subscription.
- `profiles.pref_ministry_updates / pref_event_updates / pref_partner_updates` and `partners.receive_updates`
  govern **marketing** sends (ministry/event/partner updates). `ministry_update` is that send (§4b): the audience
  is resolved from these columns when it is queued and checked again just before each email goes out.
- An `event_registration_confirmation` whose registration was cancelled before the worker ran is `cancelled`
  rather than sent.
- An `account_deletion_requested` email is sent only while the deletion it describes is still pending, and once
  per request (§4a).

### 4a. Emails that are no longer wanted, and per-recipient limits

Before sending, the worker asks "is this email still wanted?" (`skipReason` in `store.ts`, rules in `policy.ts`).
A "no" marks the row `cancelled` with `last_error = 'Not sent: <reason>'`; nothing is sent and it is not retried.

| Rule | Why |
|---|---|
| `newsletter_welcome`: the token's subscriber must still be `subscribed` | §4 |
| `ministry_update`: `email_list_still_wanted(token, list)` must be true (still subscribed / preference still on / still a partner who wants updates) | §4b |
| `newsletter_confirm`: the subscriber must still exist and not be `subscribed`, and the token must be the current, unused, unexpired one | A newer link replaces an older one; an email whose link is already dead is not worth sending |
| `event_update`: the registration must still exist and not be `cancelled` | §4c |
| `event_registration_confirmation`: the registration must not be `cancelled` | §4 |
| `account_deletion_requested`: `profiles.deletion_requested_at` must be set **and** equal (to the microsecond) the email's `payload.requested_at`; and no other email for the same `requested_at` may already be sent or ahead of it in flight | `request_account_deletion()` enqueues a row on every call (even when a request is already pending), and `cancel_account_deletion()` leaves queued rows in place. Without this check a member who cancelled would still be told their account is about to be deleted, possibly several times |
| Per-recipient limits on emails anyone can trigger for any address (below) | Stops the ministry's sending domain being used to flood or harass an address, which would also damage deliverability and the provider account |

Per-recipient limits (rolling 24 hours, counted per recipient address; `UNVERIFIED_TRIGGER_LIMITS` in `policy.ts`):

| template_key | max per 24 h |
|---|---|
| `prayer_request_received` | 2 |
| `testimony_received` | 2 |
| `newsletter_confirm` | 3 |
| `newsletter_welcome` | 1 |
| `event_registration_confirmation` | 5 |
| all five together | 6 |

Emails that need a signed-in member or a real payment (`member_welcome`, `account_deletion_requested`, all
payment emails) are not limited. The submission itself is still saved and reaches the team; only the
acknowledgement email is skipped, e.g. "Not sent: recipient limit: 2 prayer_request_received email(s) already
sent or being sent to this address in the last 24 hours (max 2)".

How the count stays right when several workers run at once: a row counts if it was `sent` inside the window, or
if it is being sent right now, was created before this row (ordered by `created_at`, then `id`), and would itself
pass the limits. Every worker replays the same order, so of two rows in flight at once the later one counts the
earlier one and never the other way round; rows that will be cancelled use up nothing. An in-flight row that
then fails and goes back to `pending` was counted anyway, so the error is always towards sending one
acknowledgement too few, never one too many.

This is the last line of defence, not the only one: the insert endpoints themselves (prayer requests,
testimonies, newsletter, registrations) have no rate limit in the database, so rows still accumulate in those
tables and in `email_outbox` (as `cancelled`). Request-level rate limiting/CAPTCHA belongs to the owners of those
forms and the database.

Every email also carries `Auto-Submitted: auto-generated` (RFC 3834, stops autoresponder loops),
`X-Entity-Ref-ID: <outbox id>` (support can trace any message; stops Gmail threading unrelated emails) and a
stable `Message-ID: <outbox-id@EMAIL_MESSAGE_ID_DOMAIN>`.

### 4b. Ministry updates (bulk sending)

Super administrators and ministry administrators write an update at `/admin/updates` (subject, plain-text body,
one or more audiences) and send it after an explicit confirmation showing the number of recipients.

| Audience (`list`) | Who | Opt-out |
|---|---|---|
| `newsletter` | `newsletter_subscribers.status = 'subscribed'` (confirmed; `pending` and `unsubscribed` never) | subscriber's `unsubscribe_token` |
| `ministry` | members with `pref_ministry_updates` | personal token in `email_list_tokens` → preference switched off |
| `events` | members with `pref_event_updates` | same |
| `partners` | members: `partners.receive_updates` where they have a partner record, else `pref_partner_updates`; givers without an account: `partners.receive_updates` and status not `inactive` | same; a guest partner's token switches `partners.receive_updates` off |

Members are included only with a verified email address and no pending deletion request. An address that is in
several chosen audiences gets **one** email (first match in the order above), and its unsubscribe link is for that
list.

An unsubscribe is for the **address**, not for one row (`20261220110005_email_community_review_fixes.sql`):

- The newsletter and a member's "ministry updates" preference are the same emails to the reader. Unsubscribing
  with a `newsletter` link also switches off `pref_ministry_updates` for the member with that address, and a
  `ministry` link also ends the newsletter subscription at the member's address. Event and partner updates are
  separate choices and are not touched.
- A `partners` link switches off every partner record of a giver without an account at that address (duplicate
  records exist), and for a member also their own partner record and preference.
- `unsubscribe_email_list` only ever switches things off.

How a send works (all server-side; the browser never sees an address list):

1. `count_ministry_update_recipients(audiences)` gives the number shown on the screen.
2. `send_ministry_update(update_id, subject, body, audiences, expected_recipients)` checks the role, validates the
   text, re-counts, and refuses (`P0001`, hint `recipient_count_changed`) if the number is not the one the sender
   confirmed. It records the update in `ministry_updates` (sender, text, audiences, count; audited) and queues the
   first 500 emails. `update_id` is generated by the browser per review, so a retry or double click cannot send
   twice.
3. Each worker run first calls `queue_ministry_update_batches()`, which queues up to 10 further batches of 500 in
   address order. The dedupe key `ministry_update:<update>:<md5(address)>` makes queueing idempotent. People who opt
   out before their batch is queued are left out; people who opt out after it is queued are caught by the check
   before sending (§4a).

Throughput is that of the worker: with the defaults (batch 20, about 40 s per minute-run) a large list drains over
several minutes. Check your provider's rate limits before the first large send and tune `EMAIL_BATCH_SIZE` /
`EMAIL_CONCURRENCY`.

### 4c. Event changes

An `AFTER UPDATE` trigger on `events` (`tg_events_notify_registrants`) records a row in `event_change_notices` and
queues one `event_update` per current registration (`registered` or `waitlisted`; members and guests alike) when:

| Change | Condition |
|---|---|
| `cancelled` | `published`/`postponed` → `cancelled` |
| `postponed` | `published` → `postponed` |
| `reinstated` | `cancelled` → `published`, or `postponed` → `published` with the same date and venue |
| `changed` | the event is `published`/`postponed` before and after and the date (`starts_at`, `ends_at`, `timezone`) or venue (`is_online`, `venue_name`, `address`, `city`, `country`) changed |

Nothing is sent for drafts, for events that are already over, for other edits (title, description, capacity…), or
to cancelled registrations. The dedupe key `event_update:<notice>:<registration>` gives one email per registrant
per change; saving the same details again is not a change. Times are compared to the minute and venue text
without stray blanks (an empty field equals a missing one), as the admin form saves them
(`20261220110006_event_change_emails_same_details.sql`). Each separate save that changes the date or venue is a
separate change (and email), so staff should make all corrections in one save.

## 5. Environment

Edge-function secrets only (never `VITE_`). Template: `supabase/functions/.env.example`. Production:
`supabase secrets set --env-file supabase/functions/.env` (or Dashboard → Edge Functions → Secrets).
Locally the values live in `dev/functions.env` (git-ignored).

| Variable | Required | Meaning |
|---|---|---|
| `CRON_SECRET` | yes | Shared secret the scheduler sends as `x-cron-secret`. ≥ 32 characters (`openssl rand -hex 32`). Shorter or missing → the worker refuses to run (500, logged). |
| `EMAIL_PROVIDER` | yes | `resend` or `smtp`. |
| `EMAIL_FROM` | yes | `Jesus Reigns TV <no-reply@mail.example.org>`. Must be on a domain verified with the provider (SPF + DKIM; add DMARC). |
| `EMAIL_REPLY_TO` | no | Where replies go, e.g. the ministry's monitored inbox. Several templates say "reply to this email", so set this in production. |
| `SITE_URL` | yes | Public site origin for every link (`https://…`; `http://` only for localhost). Shared with payments and with `_shared/http.ts` CORS. |
| `SUPABASE_URL` | yes (set by Supabase) | Used to build the one-click unsubscribe URL. |
| `SUPABASE_SERVICE_ROLE_KEY` | yes (set by Supabase) | The worker calls the service_role-only RPCs. |
| `RESEND_API_KEY` | resend | Resend API key with "sending access" for the domain only. |
| `RESEND_API_URL` | no | Default `https://api.resend.com`. |
| `SMTP_HOST` | smtp | SMTP relay host. |
| `SMTP_PORT` | no | Default 465 (`implicit`) / 587 (`starttls`). |
| `SMTP_TLS` | no | `starttls` (default), `implicit`, or `none` — `none` is refused unless the host is localhost (Mailpit). |
| `SMTP_USER` / `SMTP_PASS` | smtp, together | Relay credentials (both or neither). |
| `EMAIL_MESSAGE_ID_DOMAIN` | no | Domain for `Message-ID`; default the `EMAIL_FROM` domain. |
| `EMAIL_BATCH_SIZE` | no | Rows per claim, 1–100, default 20. |
| `EMAIL_TIME_BUDGET_MS` | no | Stop claiming new batches after this long, default 40000. |
| `EMAIL_SEND_TIMEOUT_MS` | no | Per-email provider timeout, default 20000. |
| `EMAIL_CONCURRENCY` | no | Emails in flight, 1–10, default 4 (also the SMTP pool size). |
| `EMAIL_RETENTION_DAYS` | no | Maintenance (§9a): delete `sent` and `cancelled` outbox rows older than this many days. 7–3650, default 90. An invalid value makes the maintenance call fail (500) rather than fall back silently. |
| `NEWSLETTER_PENDING_DAYS` | no | Maintenance (§9a): delete newsletter sign-ups that were never confirmed after this many days. 3–3650, default 30. |

## 6. Providers

**Resend (recommended in production).** Add and verify the sending domain in Resend (it gives the SPF/DKIM DNS
records), create an API key restricted to sending, set `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`,
`EMAIL_FROM`. Every request carries `Idempotency-Key: email-outbox/<outbox id>` so Resend drops a repeated send
of the same row for 24 h (§8). 400/422 → permanent failure; 401/403/429/5xx/network → retried with backoff;
409 `invalid_idempotent_request` → permanent (something was already sent under that key; check the Resend log
before requeueing).

**SMTP (any relay; nodemailer).** `EMAIL_PROVIDER=smtp` + `SMTP_*`. **Hosted Supabase Edge Functions block
outbound ports 25 and 587**, so in production use a relay on port **465** with `SMTP_TLS=implicit`.
A 5xx reply to `RCPT TO` (recipient does not exist) is permanent; connection, auth, timeout and 4xx errors are
retried.

**Local:** SMTP to Mailpit (`127.0.0.1:54325`, `SMTP_TLS=none`), so every email is really delivered and can be
read at http://127.0.0.1:54324 or with `dev/mail.sh <address>`.

> Local runtime note: the function runner's main module lives under `dev/`, whose `package.json` puts Deno in
> "manual node_modules" mode, so `npm:nodemailer` (not in `dev/node_modules`) would not load. `dev/functions.env`
> therefore sets `DENO_NO_PACKAGE_JSON=1`, which makes Deno resolve `npm:` specifiers from its cache exactly as
> hosted Supabase does. This affects all local functions (they still get the same `@supabase/supabase-js@2`).

## 7. Scheduling

### Production: every minute with pg_cron + pg_net (run once in the SQL editor — do NOT put it in a migration; it holds a secret and the project URL)

```sql
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Store the URL and the secret in Vault (Dashboard → Project Settings → Vault also works).
select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
select vault.create_secret('<the same value as the CRON_SECRET function secret>', 'email_cron_secret');

select cron.schedule(
  'process-email-outbox',
  '* * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url')
           || '/functions/v1/process-email-outbox',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'email_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 150000
  );
  $$
);
```

Check it: `select * from cron.job_run_details where jobid = (select jobid from cron.job where jobname = 'process-email-outbox') order by start_time desc limit 5;`
and `select status_code, content from net._http_response order by created desc limit 5;`
(expect `200` and `{"ok":true,"summary":{…}}`). To change the schedule: `select cron.alter_job(...)`; to stop:
`select cron.unschedule('process-email-outbox');`.

**Dashboard alternative:** Integrations → Cron → Create job → name `process-email-outbox`, schedule `* * * * *`,
type "Supabase Edge Function", method POST, function `process-email-outbox`, add header
`x-cron-secret: <CRON_SECRET>`, timeout 150000 ms. (The dashboard stores the header in the job definition; the
Vault version above keeps it out of `cron.job`.)

Deploy: `supabase functions deploy process-email-outbox` (`verify_jwt = false` is already in
`supabase/config.toml`; the function authenticates the scheduler itself). Overlapping runs are safe (§8), so a
run that takes longer than a minute is not a problem.

### Production: maintenance once a day (same Vault secrets as above)

```sql
select cron.schedule(
  'email-outbox-maintenance',
  '17 2 * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url')
           || '/functions/v1/process-email-outbox/maintenance',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'email_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 150000
  );
  $$
);
```

Until this job is scheduled nothing is deleted (§9a). Response:
`{"ok":true,"summary":{"retentionDays":90,"outboxDeleted":0,"pendingDays":30,"unconfirmedDeleted":0,"more":false}}`.

### Local (the dev stack has no pg_cron/pg_net): run the worker by hand

```bash
curl -s -X POST -H "x-cron-secret: $(grep ^CRON_SECRET= dev/functions.env | cut -d= -f2)" http://127.0.0.1:54321/functions/v1/process-email-outbox
```

Response: `{"ok":true,"summary":{"batches":1,"claimed":7,"sent":7,"retried":0,"failed":0,"cancelled":0,"unrecorded":0,"unresolved":0,"durationMs":180}}`.
Wrong or missing secret → `401 {"error":"Not authorised.","code":"unauthorised"}`.

## 8. Delivery guarantees (what is actually achieved)

- **No email is lost.** Rows are only ever moved out of `pending/sending` by an explicit outcome. If the worker
  crashes, is killed, or cannot reach the database to record an outcome, the row stays `sending` and
  `claim_email_batch` reclaims it after 15 minutes (verified: a row left `sending` for 16 min was re-sent, one
  left for 5 min was not touched).
- **Concurrent and repeated runs never send the same row twice at the same time.** `claim_email_batch` uses
  `FOR UPDATE SKIP LOCKED`, so overlapping runs claim disjoint rows (verified: 4 simultaneous runs over 41 rows →
  41 emails, 0 duplicates). A finished row is `sent`, so a second run sends nothing.
- **A live run cannot be overtaken by a reclaim.** Every provider call has a hard timeout
  (`EMAIL_SEND_TIMEOUT_MS`), new batches stop being claimed after `EMAIL_TIME_BUDGET_MS`, and hosted edge
  functions are killed long before 15 minutes. The `failed`/`cancelled` updates are additionally fenced on
  `(status = 'sending', attempts = <claimed attempts>)`, so a stale run can never overwrite a newer claim.
- **Duplicates are possible in exactly one window:** the provider accepted the email but the run died (or the
  database was unreachable for ~1 s of retries) before `mark_email_sent` was recorded, or a provider call timed out
  after the provider had in fact accepted it. The row is then sent again on reclaim/retry.
  - With **Resend** this window is closed: the `Idempotency-Key` per row makes Resend drop the repeat for 24 h,
    which covers the 15-minute reclaim and the whole retry schedule (2+4+8+16 min).
  - With **SMTP** there is no protocol-level idempotency; the duplicate would carry the same `Message-ID`, which
    many clients collapse. The summary counts this case as `unrecorded` and logs it.
  So: exactly-once in practice with Resend; at-least-once (duplicates only on a crash in that window) with SMTP.
- **Retries:** transient failures go back to `pending` with `2^attempts` minutes backoff (2, 4, 8, 16 min) and
  become `failed` on the 5th attempt (`max_attempts`) — verified against the real database. Permanent failures
  (unknown template, invalid payload, recipient rejected) become `failed` at once.
- **Rendering is deterministic per row** (dates come from the payload or the row's `created_at`), so a retried
  request body is identical, which Resend's idempotency requires.

## 9. Operations

```sql
-- Queue health
select status, template_key, count(*) from email_outbox group by 1, 2 order by 1, 2;
-- Recent failures and why
select created_at, template_key, recipient_email, attempts, last_error from email_outbox
 where status = 'failed' order by updated_at desc limit 50;
-- Stuck rows (should be empty; > 15 min means a crashed run and they will be reclaimed)
select id, template_key, locked_at from email_outbox where status = 'sending' and locked_at < now() - interval '15 minutes';
-- Requeue a failed row after fixing the cause (e.g. a template deployed after its rows were enqueued,
-- or a provider outage longer than the retry window). Check the provider log first for Resend 409s.
update email_outbox set status = 'pending', attempts = 0, last_error = null, scheduled_at = now()
 where id = '<id>' and status = 'failed';
```

Logs (Dashboard → Edge Functions → process-email-outbox → Logs) are one JSON line per event:
`sent`, `send failed` (with `permanent`), `render failed`, `skipped`, and `outbox run` with the summary.
The worker logs outbox ids, not recipient addresses (a provider error message may quote one). Deploy order: deploy this function **before** code that
enqueues a new template key, otherwise those rows fail as unknown (requeue them with the SQL above).

### 9a. Retention (maintenance)

`POST /functions/v1/process-email-outbox/maintenance` with the `x-cron-secret` header (401 without it):

1. `purge_email_outbox(EMAIL_RETENTION_DAYS)` deletes outbox rows whose status is `sent` or `cancelled` and whose
   `updated_at` is older than the period, in batches of 5,000 until none are left or the time budget runs out
   (`more: true` in the summary means the next run continues). **Rows that have not been sent (`pending`,
   `sending`, `failed`) are never deleted**, whatever their age: a failed row is evidence someone may need to act on.
2. `purge_unconfirmed_newsletter(NEWSLETTER_PENDING_DAYS)` deletes newsletter sign-ups that are still `pending`
   after the period and have no confirmation link still valid.

Both functions are `service_role` only and refuse periods below their minimum (7 and 3 days), so a typo cannot
empty the table. The 90-day default is a starting point: the period the ministry states in its privacy policy is
the one to configure.

## 10. Tests

```bash
cd supabase/functions
DENO_NO_PACKAGE_JSON=1 ../../.local/bin/deno test -A process-email-outbox/ _shared/email/
DENO_NO_PACKAGE_JSON=1 ../../.local/bin/deno lint --config process-email-outbox/deno.json process-email-outbox/ _shared/email/
DENO_NO_PACKAGE_JSON=1 ../../.local/bin/deno check process-email-outbox/index.ts
```

76 tests: every template renders with its sample payload (HTML + text, no leaked `undefined`/`null`, no images,
only links to the site, dark-mode styles present, deterministic); hostile values in every user-supplied field are
escaped; foreign `manage_url` links are dropped; unknown keys/prototype keys/malformed payloads fail with a
named field; the worker sends, retries, fails permanently, cancels, times out slow providers, stops at the time
budget, and does not lose rows when recording fails; Resend sends the idempotency key and classifies errors;
config rejects unsafe settings (plaintext SMTP to a remote host, http site URL, partial credentials); the secret
check is exact; link-like names and testimony titles are never echoed; the per-recipient limits hold for sent and
concurrent in-flight rows and are not used up by rows that get cancelled; the deletion notice is skipped when the
request was cancelled, replaced, or already notified (`policy_test.ts`).

The local end-to-end run (§7 curl) was exercised with every database-enqueued email triggered by real actions
(sign-up + confirmation link, deletion request RPC, anonymous prayer/testimony inserts, newsletter RPC, event
registration including a waitlisted one) and every payment email enqueued with `enqueue_email`; each arrived in
Mailpit with the right subject, recipient and content.

## 11. Adding a template

1. Add an entry to `TEMPLATES` in `_shared/email/templates.ts`: `category`, and `build(payload, ctx)` that
   validates every field it uses with the readers in `payload.ts` and returns plain-text blocks.
2. Add a sample payload to `testdata/samples.ts` (the tests fail until you do) and run the tests.
3. Subscription/marketing mail: category `subscription`, return `unsubscribeToken` (and `unsubscribeList` when it
   is not the newsletter), and add the opt-out check to `skipReason` in `process-email-outbox/store.ts`.
4. Document the key and payload in §3 and deploy before anything enqueues it.

## 12. Known limits

- Not verified against the live Resend API or a production SMTP relay from this environment (no outbound access);
  the Resend adapter is tested against its documented contract with a fake `fetch`. Send one real email of each
  kind from staging before launch, and check SPF/DKIM/DMARC pass (e.g. Gmail "Show original").
- Dark mode was checked by rendering with `prefers-color-scheme: dark` (Apple Mail behaviour). Gmail's apps apply
  their own colour inversion, which no email can fully control; the palette keeps contrast either way.
- Outbox retention runs only if the daily maintenance call is scheduled (§7, §9a). The 90-day default is not a
  ministry decision; set `EMAIL_RETENTION_DAYS` to the period in the privacy policy.
- People who subscribed to the newsletter before double opt-in was added stay subscribed without a confirmation
  (`confirmed_at` is null for them). Asking them to re-confirm is a ministry decision.
- A confirmation link sits in `email_outbox.payload` in clear text until its email is sent or cancelled (normally
  under a minute); only its SHA-256 hash is kept with the subscription.
- Ministry updates are plain text only (no formatting, images or attachments), cannot be scheduled for later or
  saved as drafts, and have no "send a test to myself" button. A sent update cannot be recalled; emails not yet
  sent can only be stopped in SQL (`update email_outbox set status = 'cancelled' where related_id = '<update id>' and status = 'pending'`).
- Bounces and spam complaints from the provider are not fed back into the lists (no provider webhook).
- Per-recipient limits are enforced by the worker only (§4a). The forms that trigger those emails are not rate
  limited at the request level (database / form owners), and a burst still creates rows (as `cancelled`).
- The welcome email is enqueued only on email confirmation (by design in the schema), so it follows GoTrue's
  confirmation email.
