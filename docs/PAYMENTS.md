# Payments — Jesus Reigns TV (`docs/PAYMENTS.md`)

Owner: giving / payments engineer. This is the contract for every payment edge function, the email templates the
payment code enqueues, and the environment it needs. The database contract is `docs/SCHEMA.md` §4.6 and §9.

**Golden rules**

- Money is an integer number of cents (`amount_cents`). Never a float. `R250.00` = `25000`.
- No card data ever touches this system. Donors pay on the gateway's hosted page.
- A donation is marked `paid` **only** by a verified gateway notification (PayFast ITN) or by a finance
  manager recording an EFT/bank transfer. Returning to `/give/return` changes nothing (spec §8).
- Browsers never write `donations`, `subscriptions`, `subscription_provider_tokens` or `payment_events`.
- No secrets in the frontend. All gateway credentials are edge-function environment variables.

## Contents
1. Calling the functions · 2. `create-checkout` · 3. `payment-status` · 4. `manage-subscription` (4.1 `guest-subscription`) ·
5. `admin-finance` · 6. `payfast-itn` (6.1 reconcile, 6.2 abandoned checkouts, 6.3 notifications that need attention) · 7. Emails · 8. Environment · 9. Provider abstraction (and how
Yoco / Peach / PayPal slot in) · 10. EFT / bank transfer · 11. Local development with the mock gateway ·
12. What could not be verified against live PayFast docs · 13. Operations notes

---

## 1. Calling the functions

All functions take and return JSON (`Content-Type: application/json`). From the browser use:

```ts
const { data, error } = await supabase.functions.invoke('create-checkout', { body: {...} });
```

`supabase.functions.invoke` sends the signed-in user's access token, or the anon key for visitors.

**Errors** always look like `{ "error": "<sentence a person can read>", "code": "<machine code>" }` with an HTTP
status of 400 (invalid input), 401 (`not_signed_in`), 403 (`forbidden`), 404 (`not_found`), 409 (`conflict` —
e.g. an invalid state transition) or 502 (`gateway_error`). Unexpected errors are 500
`{ "error": "...", "ref": "<8 chars>" }` and are logged server-side with that ref.

With `supabase.functions.invoke`, a non-2xx response arrives as `error` (a `FunctionsHttpError`); the JSON body
is at `await error.context.json()`. `src/features/giving/api.ts` has a helper (`invokeFunction`) that unwraps it.

## 2. `POST create-checkout` (auth optional)

Starts a gift. Validates everything server-side, inserts a `pending` donation (and a `pending` subscription for
recurring gifts), and returns the hosted-checkout form the browser must POST to.

Request:
```json
{
  "amount_cents": 25000,
  "currency": "ZAR",
  "frequency": "once",                     // "once" | "monthly" | "annual"
  "category_id": "<uuid>",                 // an active partnership_categories.id
  "project_id": "<uuid>",                  // optional; an active projects.id
  "donor": {
    "first_name": "Thandi",
    "last_name": "Nkosi",
    "email": "thandi@example.com",
    "phone": "+27 82 000 0000",            // optional
    "country": "South Africa"              // optional
  },
  "display_publicly": false,               // true = donor name may be shown publicly, false = anonymous
  "receive_updates": true                  // partner updates opt-in
}
```

Server rules:
- `amount_cents` must be an integer between `GIVING_MIN_CENTS` (default 1 000 = R10) and `GIVING_MAX_CENTS`
  (default 50 000 000 = R500 000). Anything else is rejected — the amount is never rounded or adjusted, so the
  amount stored is exactly the amount sent to the gateway.
- `currency` must be `ZAR` (PayFast settles in ZAR only; international cards are charged in ZAR).
- The category and the project must exist and be active.
- Names 1–75 chars, email valid, phone matches the DB phone rule, country ≤ 100 chars.
- If the caller is signed in, `user_id` comes from the verified JWT (never from the body).
- Unknown body keys are ignored.
- **Rate limit** (audit finding `sec-app-checkout-no-rate-limit`, `_shared/payments/rate-limit.ts`): once the input is
  valid, and before anything is created, the checkout takes a slot from `take_checkout_slot` (SCHEMA.md §6) in two
  buckets: the caller IP (`_shared/client-ip.ts`, see §8 `CLIENT_IP_*`; no IP bucket when it is unknown) and the donor
  email (lower‑cased), both SHA‑256 hashed. Defaults: **10 checkouts per IP and 5 per email per 10 minutes**
  (`CHECKOUT_LIMIT_PER_IP`, `CHECKOUT_LIMIT_PER_EMAIL`, `CHECKOUT_LIMIT_WINDOW_SECONDS`). On the local mock stack only
  (`PAYFAST_MODE=mock` and `SUPABASE_URL` on this machine) the defaults are 300 / 30, because every local caller
  shares one address and e2e runs start many checkouts. Above a limit: **`429 { code: "rate_limited" }`** with a
  sentence the giving page shows as is; nothing is inserted. Edge rate limits and a bot challenge are still required
  in production (docs/SECURITY.md).

Response `200`:
```json
{
  "reference": "6f0c0c1e-4d1a-4f55-9a7a-1f7a6d6f7e21",   // donations.id (uuid v4, unguessable)
  "redirect": {
    "url": "https://www.payfast.co.za/eng/process",
    "method": "POST",
    "fields": { "merchant_id": "...", "merchant_key": "...", "return_url": "...", "...": "...", "signature": "..." }
  }
}
```

The browser builds a `<form method="POST" action={url}>` with one hidden input per field **in the given order**
and submits it. Do not add, remove or edit fields: they are signed.

`return_url` is `${SITE_URL}/give/return?ref=<reference>`; `cancel_url` is `${SITE_URL}/give/cancelled?ref=<reference>`.

## 3. `POST payment-status` (auth optional)

What the return page polls. Returns no personal data.

Request: `{ "reference": "<donations.id>" }`

Response `200`:
```json
{
  "status": "pending",            // "pending" | "paid" | "failed" | "cancelled" | "refunded"
  "amount_cents": 25000,
  "currency": "ZAR",
  "frequency": "once",            // "once" | "monthly" | "annual"
  "receipt_number": "JRTV-2026-000012"   // only present when paid / refunded
}
```
`404 not_found` if the reference is malformed or unknown (the two are indistinguishable on purpose).

## 4. `POST manage-subscription` (member JWT required)

Request: `{ "subscription_id": "<uuid>", "action": "cancel", "reason": "optional text ≤ 1000" }`

The caller must own the subscription (`subscriptions.user_id = auth user`). The function stamps
`cancel_requested_at`, cancels the agreement at the gateway (PayFast subscriptions API), then sets
`status = 'cancelled'`, `cancelled_at`. A `pending` subscription that never took a payment has nothing at the
gateway and is cancelled locally. Idempotent: cancelling an already-cancelled subscription returns `cancelled`.

Response `200`: `{ "status": "cancelled" }`

If the gateway call fails the response is `502 gateway_error`; `cancel_requested_at` stays set and the status is
unchanged (finance sees it under "pending cancellations" in `get_partner_stats` and can retry with
`admin-finance` `cancel_subscription`).

### 4.1 `POST guest-subscription` — a giver without an account stops their own regular gift

Givers without an account get a signed link in the emails about their regular gift (receipt, partnership
confirmation, failed-payment notice): `${SITE_URL}/give/manage#token=<token>`. The page (`ManageRegularGiftPage`)
reads the token from the URL fragment (never sent to a server, never in a Referer), removes it from the address
bar and calls this function. `verify_jwt` stays on: the browser calls it with the anon key like `create-checkout`.

- Request: `{ "token": "<from the link>", "action": "view" | "cancel" }`. POST only (`405` otherwise), so a mail
  scanner that opens the link cannot stop a gift: a person has to press the button and confirm.
- Response `200`: `{ status, amount_cents, currency, frequency, can_cancel }` and nothing else: no name, email,
  phone, partner, payment history or other gift. `cancel` behaves like `manage-subscription` (gateway first, then
  `cancelled`; `502 gateway_error` if the gateway refuses; idempotent) and queues `subscription_cancelled`.
- Errors: `404 invalid_link` for anything that does not verify (malformed, wrong signature, unknown gift: all the
  same answer, so ids cannot be probed), `410 link_expired`, `409 account_required` when the gift belongs to an
  account (its owner signs in and uses My giving), `503 not_configured` when `GUEST_LINK_SECRET` is not set.
- Token (`_shared/payments/guest-link.ts`): `v1.<subscription uuid>.<expiry, unix seconds>.<base64url HMAC-SHA256>`.
  The MAC is keyed with `GUEST_LINK_SECRET` and covers a fixed purpose string, the subscription id and the expiry,
  so a token is single-purpose (stop THIS regular gift), cannot be extended or pointed at another gift, and holds
  no personal data. Nothing is stored. It is valid for 46 days (monthly gifts) or 380 days (annual gifts): until a
  little after the next receipt, which carries a fresh link. Rotating `GUEST_LINK_SECRET` invalidates every link
  already sent; givers then use the link in their next receipt or contact the ministry.
- Without `GUEST_LINK_SECRET` (at least 32 characters) no link is put in any email and the function refuses.
- Limits: anyone who can read the giver's mailbox (or is forwarded the receipt) can stop that one gift until the
  link expires. They cannot see or change anything else. Stopping a gift moves no money and the giver is emailed.

## 5. `POST admin-finance` (finance_manager or super_admin JWT)

Role checked server-side with `requireRole(req, ['finance_manager', 'super_admin'])` on every call. Every
response on success has `ok: true`.

### 5.1 `record_manual_donation` — EFT / bank transfer / cash received outside the card gateway
Request:
```json
{
  "action": "record_manual_donation",
  "provider": "eft",                        // "eft" | "manual"
  "amount_cents": 50000,
  "currency": "ZAR",                        // ISO-4217, default "ZAR"
  "category_id": "<uuid>",                  // must exist (may be inactive — historic gifts)
  "project_id": "<uuid>",                   // optional
  "donor": { "first_name": "…", "last_name": "…", "email": "…optional…", "phone": "…optional…", "country": "…optional…" },
  "display_publicly": false,
  "receive_updates": false,
  "received_on": "2026-12-18",              // date the money arrived (YYYY-MM-DD, not in the future)
  "bank_reference": "JRTV 0821",            // optional, ≤ 100 chars, stored as provider_payment_id
  "note": "optional internal note ≤ 1000",
  "send_receipt": true                      // enqueue the donation_receipt email (needs donor.email)
}
```
Response: `{ "ok": true, "donation_id": "<uuid>", "receipt_number": "JRTV-2026-000013" }`

The donation is inserted directly as `paid` (frequency `once`), the DB assigns the receipt number, a partner
record is found or created by email, and `metadata` records `recorded_by` and the note. A duplicate
`bank_reference` for the same provider is rejected with `409 conflict`.

### 5.2 `mark_refunded` — record a refund that finance has made at the gateway / bank
Refunds are executed in the PayFast merchant dashboard (or by bank transfer for EFT gifts); this action records
it. Request:
```json
{
  "action": "mark_refunded",
  "donation_id": "<uuid>",
  "amount_cents": 10000,                    // optional; default = everything not yet refunded
  "refund_request_id": "<uuid>",            // optional; must be an *approved* request for this donation
  "provider_refund_id": "optional gateway/bank reference",
  "note": "optional"
}
```
Response: `{ "ok": true, "donation_id": "<uuid>", "status": "paid" | "refunded", "refunded_amount_cents": 10000 }`

Only `paid` donations can be refunded. Refunds are cumulative; once the full amount is refunded the status becomes
`refunded`. A partial refund keeps `paid` and raises `refunded_amount_cents`. If `refund_request_id` is given the
request becomes `processed`. A `refund_processed` email is enqueued to the donor.

### 5.3 `resolve_refund_request`
Request: `{ "action": "resolve_refund_request", "refund_request_id": "<uuid>", "decision": "approve" | "reject", "review_note": "optional, visible to the requester" }`
Response: `{ "ok": true, "refund_request_id": "<uuid>", "status": "approved" | "rejected" }`
Only `requested` requests can be resolved (`409` otherwise). Approving does **not** move money — follow with
`mark_refunded` after refunding at the gateway.

### 5.5 `reprocess_payment_events` — retry notifications whose processing failed

`{ action:'reprocess_payment_events', event_row_id?: uuid }` → `{ ok:true, examined, processed, needs_attention:[{ event_row_id, event_id, error, received_at }] }`.
With `event_row_id` (a `payment_events.id`): retries that one event whatever its error (`404` unknown, `409` if already
processed, if it failed authentication, or if it was marked as handled, §5.6). Without it: the same batch as the
scheduled reconcile (§6.1).

### 5.6 `mark_payment_event_handled` — close a notification that was dealt with another way

`{ action:'mark_payment_event_handled', event_row_id: uuid, note: string (5–1000 characters) }` →
`{ ok:true, event_row_id, handled_at }`. Stamps `handled_at`, `handled_by` (the caller) and `handled_note` on a
notification that is unprocessed or was processed with a warning. It changes no gift. `404` unknown, `409` if it is
already handled or was processed normally. Handled notifications leave the "Open" list and the alert email and are
no longer a reason to keep a checkout from expiring (§6.2). **A handled notification is never applied afterwards:**
the reconcile job skips it, Retry answers `409`, and a resend of the same notification by the gateway is acknowledged
(`200`) and ignored (`recordEvent`), so money that finance refunded or recorded another way is not counted a second
time. Handling cannot be undone from the screen; a different notification for the same gift is processed as usual.

### 5.4 `cancel_subscription`
Request: `{ "action": "cancel_subscription", "subscription_id": "<uuid>", "reason": "optional" }`
Response: `{ "ok": true, "subscription_id": "<uuid>", "status": "cancelled" }`
Same gateway behaviour as `manage-subscription`, for any subscription.

## 6. `POST payfast-itn` (PayFast server-to-server; `verify_jwt = false`)

Not for browsers. Body is `application/x-www-form-urlencoded` as PayFast sends it. The notification is processed
**before** it is answered, so the answer tells PayFast whether to resend it:

| Answer | When |
|---|---|
| `200` (empty) | Processed (`payment_events.processed_at` set); a replay of an already-processed notification; or a **deterministic** rejection that would fail the same way again (unknown reference, amount/currency mismatch, stale or out-of-order status). Those are kept in `payment_events` with a `processing_error` for finance. |
| `503` | A failure that may go away: the validate postback timed out, failed, or did not answer `VALID`; a database error; or processing still running at the deadline (`PAYFAST_ITN_DEADLINE_MS`, default 8 s; it then finishes in the background). PayFast resends; the resend is either processed or recognised as a replay. |
| `400` | Signature, source or merchant check failed. Only a **signed** rejection is stored (see step 1). |
| `500` | The event could not even be recorded (database unreachable). |
| `405` / `413` | Not POST / body over 16 KB. |

The validate postback has its own timeout (`PAYFAST_VALIDATE_TIMEOUT_MS`, default 5 s), well inside the deadline.
**PayFast's exact wait and resend schedule could not be verified from this environment (§12)**, so a resend is not
relied on: the reconcile job (§6.1) is the backstop.

Processing (`supabase/functions/_shared/payments/process.ts`):
1. Parse the fields **in the order received**. Verify the MD5 signature (fields except `signature`, URL-encoded,
   joined with `&`, plus `&passphrase=…`). Bad or missing signature, or a body that is not form-encoded →
   **nothing is stored**: the body is whatever an anonymous caller sent, and storing it let anyone fill
   `payment_events` with 16 KB rows (audit finding `sec-app-itn-unauth-write-flood`). A `console.warn` line records the
   stage, reason, caller IP, size, field count and a SHA‑256 of the fields (never their values).
   A notification whose signature **is** valid but which fails a later check (source, merchant, unusable fields) is
   kept with `signature_verified=true` under the deterministic id `rejected:<stage>:<sha256 of the fields>`, so a
   replay of the same body adds no row, and it can never occupy the event id of a real event (`recordRejected`,
   `_shared/payments/process.ts`).
2. Check the source: the caller IP must belong to PayFast's published hosts (`www.payfast.co.za`,
   `sandbox.payfast.co.za`, `w1w.payfast.co.za`, `w2w.payfast.co.za`), or `PAYFAST_ALLOWED_SOURCE_IPS`. The caller
   IP is the **right‑most** `x-forwarded-for` entry (minus `CLIENT_IP_TRUSTED_HOPS`), or `CLIENT_IP_HEADER` when set
   (`_shared/client-ip.ts`, §8); the left‑most entry is client‑controlled and is never used (audit finding
   `sec-app-itn-xff-spoofable`).
3. Check `merchant_id` is ours.
4. Record the event: `insert into payment_events (provider 'payfast', event_id 'pf:<pf_payment_id>:<payment_status>')`.
   If that event already exists **and was processed**, it is a replay → stop. (If it exists but processing
   failed earlier, it is retried.)
5. Server-to-server confirmation: POST the same parameter string to PayFast's `/eng/query/validate`; the reply must
   be `VALID`.
6. `m_payment_id` must be a donation we created. Its currency must be ZAR and `amount_gross` must equal the stored
   amount exactly (for recurring charges, the subscription amount).
7. Apply it:
   - `COMPLETE` for the first payment → donation `pending|failed → paid` (`provider_payment_id = pf_payment_id`,
     fee/net from `amount_fee`/`amount_net`). For subscriptions: store the `token` in
     `subscription_provider_tokens`, subscription → `active`, `started_at`, `last_payment_at`,
     `next_billing_date`, `failure_count = 0`.
   - `COMPLETE` with a new `pf_payment_id` on a subscription whose first donation is already paid → a **new**
     donation row (`paid`, `subscription_id`, same category/project/donor) — one row per charge.
   - `FAILED` → first payment: donation `pending → failed`. Recurring: a new `failed` donation row,
     `failure_count + 1`, subscription `past_due`.
   - `CANCELLED` on a subscription → subscription `cancelled`.
   - Out-of-order / stale notifications that would break the DB's allowed transitions (e.g. `FAILED` after
     `paid`) are recorded with a `processing_error` and change nothing.
8. Ensure a `partners` row (by `user_id`, else by email for givers without an account) and link it.
9. Set `payment_events.processed_at` (or `processing_error`), then enqueue the email(s) (§7).

**Retrying is safe.** Every write is a compare-and-set on the donation status or keyed on a unique constraint, so a
resend, a concurrent duplicate delivery and the reconcile job can all run the same event. If an earlier attempt
changed the donation and then failed before its follow-up work (partner link, subscription activation, failure
count, token, receipt), the retry sees the charge already at that status and **re-runs only the follow-up work**
(the planner returns `noop` with `alreadyApplied`). `failure_count` is counted from the failed charge rows since the
last successful payment rather than incremented, and every email has a dedupe key, so nothing is double-counted.

`payment_events.payload` holds the received fields plus `_field_order` (the received order, comma-separated), because
jsonb does not keep key order and the signature and validate postback both depend on it.

**Gateway secrets are not in `payment_events.payload`.** Finance staff can read `payment_events`, so the database
trigger `payment_events_redact` (migration `20261219090000`) moves the keys `token` (the recurring billing token) and
`signature` (MD5 over the fields plus the passphrase, which would allow an offline guess at the passphrase) out of
every inserted or updated payload into `payment_event_secrets (payment_event_id, fields)`, which only `service_role`
can read. This applies to every writer (`recordEvent`, `recordRejected`, anything else) without code changes.
Re-processing merges them back with `withStoredSecrets()` (`_shared/payments/stored.ts`) before
`notificationFromStored`; the key list there (`SECRET_PAYLOAD_KEYS`) must match the trigger. The billing token
itself still lives in `subscription_provider_tokens`.

### 6.1 Reconcile: re-processing failed notifications

`reprocessUnprocessedEvents` (`_shared/payments/process.ts`) re-runs events with `processed_at is null`,
`handled_at is null` (§5.6), `signature_verified = true`, not `rejected:…`, whose `processing_error` is null, `not_confirmed: …` or
`processing_failed: …`, received between 2 minutes and 7 days ago (25 per run, oldest first). It rebuilds the
notification from the stored payload plus its `payment_event_secrets` (re-checking signature and merchant), confirms it with PayFast again and
processes it. Deterministic rejections are not retried. Two ways in:

- **Scheduler:** `POST /functions/v1/payfast-itn/reconcile` with header `x-cron-secret: <CRON_SECRET>` (the same
  secret as the email worker; `payfast-itn` already has `verify_jwt = false`). Optional body `{"min_age_ms": 0..3600000}`.
  Answers `{ ok:true, examined, processed, needs_attention:[{ event_row_id, event_id, error, received_at }] }`,
  `401` for a wrong secret. Schedule it every 5 minutes, like the email worker (docs/EMAILS.md), run once in the
  SQL editor, not in a migration:
  ```sql
  select cron.schedule('payments-reconcile', '*/5 * * * *', $$
    select net.http_post(
      url := 'https://<project>.supabase.co/functions/v1/payfast-itn/reconcile',
      headers := jsonb_build_object('Content-Type','application/json',
        'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'email_cron_secret')),
      body := '{}'::jsonb, timeout_milliseconds := 60000);
  $$);
  ```
  Locally (no pg_cron): `curl -X POST -H "x-cron-secret: $(grep ^CRON_SECRET= dev/functions.env | cut -d= -f2)" http://127.0.0.1:54321/functions/v1/payfast-itn/reconcile -d '{"min_age_ms":0}'`.
- **Finance:** `admin-finance` action `reprocess_payment_events` (§5.5).

The reconcile call also expires abandoned checkouts (§6.2) and queues the finance alert (§6.3); its answer adds
`abandoned: { donations, subscriptions } | null` and `alerts: { events, emails } | null` (null when that step failed;
the failure is logged and does not stop the other steps).

### 6.2 Abandoned checkouts

A checkout nobody paid used to stay `pending` for ever. `expire_abandoned_gifts(p_older_than interval default
'7 days', p_limit int default 500)` (service role only, called by reconcile with `ABANDONED_GIFT_DAYS`, default 7):

- marks card-gateway donations that are still `pending`, older than the period, as `cancelled` and stamps
  `donations.abandoned_at`. Rows are kept. Bank transfers (`eft`, `manual`) are never touched, and neither is a
  donation that has an unprocessed, unhandled notification (finance may still retry it);
- does the same for `pending` subscriptions that never started (`started_at is null`) and have no pending, paid or
  refunded charge, stamping `subscriptions.abandoned_at`. Nothing exists at the gateway for these, so nothing is
  cancelled there and no email is sent.

**A late genuine notification still counts.** The donation lifecycle allows `cancelled → paid` only for rows with
`abandoned_at` set; the planner (`plan.ts`) treats an abandoned donation as still awaiting its first charge, and an
abandoned subscription is started (`active`) by that payment instead of being cancelled at the gateway. A gift that
was cancelled for any other reason still refuses a payment (`unexpected_payment:`). `donations.abandoned_at` is set
once and never changes, so a gift that was paid late keeps the record that it had expired. `subscriptions.abandoned_at`
is cleared when the late payment starts the regular gift: from then on it is an ordinary regular gift, and if it is
cancelled later it is not shown as "Never paid".

Display: finance screens show these as "Cancelled" with a "Never paid" badge and offer a filter "Abandoned (never
paid)" on Donations and Recurring giving (`admin_donation_totals` / `admin_subscription_totals` accept
`p_status = 'abandoned'`); they never count as money received. My giving does not list them.

### 6.3 Notifications that need attention

A notification needs a person when it was rejected after its signature verified, failed for a reason that will not
change (amount mismatch, unknown reference…), is still unprocessed after 7 days of automatic retries, or was
processed with a warning (for example the gateway refused a cancellation).

- **Screen:** `/admin/payment-events` ("Payment notifications", finance roles). Lists them from `payment_events`
  (RLS: finance roles only), explains each problem in plain words, and offers **Retry** (§5.5, for anything
  unprocessed that passed authentication) and **Mark as handled** with a required note (§5.6). The browser never
  writes `payment_events`; both actions go through `admin-finance`, which checks the role on every call.
- **Email:** `queue_payment_attention_alerts(p_give_up_after interval default '7 days', p_limit int default 20)`
  (service role only, called by reconcile) queues ONE `payment_needs_attention` digest per finance user
  (`finance_manager`, `super_admin`, confirmed address) for the notifications not yet announced, then stamps
  `payment_events.attention_notified_at`, so each notification is announced once. With no finance user to tell,
  nothing is stamped and a later run picks them up. The email holds no giver details (see §7).

## 7. Emails enqueued by payment code (for the emails engineer)

All via `rpc('enqueue_email', { template_key, recipient_email, recipient_name, payload, related_table, related_id, dedupe_key })`.
The dedupe key makes webhook retries safe. Money is always `amount_cents` + `currency`; format it with the
equivalent of `formatMoney`. `site_url` is `SITE_URL`.

| template_key | When | related | dedupe_key | payload |
|---|---|---|---|---|
| `donation_receipt` | Any donation becomes `paid` (once-off, each recurring charge, recorded EFT) | `donations`, id | `donation_receipt:<donation_id>` | `{ donation_id, receipt_number, amount_cents, currency, frequency, category_name, project_name \| null, paid_at, provider, donor_name, is_recurring_charge, manage_url \| null }` |
| `partnership_confirmation` | A monthly/annual subscription becomes `active` (first successful charge) | `subscriptions`, id | `partnership_confirmation:<subscription_id>` | `{ subscription_id, amount_cents, currency, frequency, category_name, project_name \| null, started_at, next_billing_date, donor_name, manage_url \| null }` |
| `recurring_payment_failed` | A recurring (follow-up) charge of an active or past-due subscription fails. A failed first charge sends nothing: the donor sees the failure on the return page and the subscription stays pending | `subscriptions`, id | `recurring_payment_failed:<donation_id>` | `{ subscription_id, donation_id, amount_cents, currency, frequency, category_name, failure_count, donor_name, give_url, manage_url \| null }` |
| `subscription_cancelled` | A subscription becomes `cancelled` (member, finance or gateway) | `subscriptions`, id | `subscription_cancelled:<subscription_id>` | `{ subscription_id, amount_cents, currency, frequency, category_name, cancelled_at, cancelled_by: 'member' \| 'finance' \| 'gateway', donor_name }` |
| `refund_processed` | Finance records a refund (`mark_refunded`) | `donations`, id | `refund_processed:<donation_id>:<refunded_amount_cents>` | `{ donation_id, receipt_number, refund_amount_cents, refunded_amount_cents, amount_cents, currency, fully_refunded, donor_name }` |

| `payment_needs_attention` | Reconcile finds notifications that need a person (§6.3); one digest per finance user | `payment_events`, first event id | `payment_needs_attention:<first event id>:<user id>` | `{ count, events: [{ event_row_id, event_id, problem, received_at, processed }] }` (no giver name, email or amount) |

`manage_url` is `${SITE_URL}/member/giving` when the gift belongs to an account, otherwise null. For a regular
gift WITHOUT an account, `donation_receipt`, `partnership_confirmation` and `recurring_payment_failed` also carry
`guest_cancel_url` (`${SITE_URL}/give/manage#token=…`, §4.1) and `guest_cancel_expires_at` when `GUEST_LINK_SECRET`
is set; the templates show the link only when it points at our own `/give/manage` page. `subscription_cancelled`
gets `cancelled_by: 'member'` when the giver used that link. Payloads never contain card data, gateway tokens or
gateway secrets.

## 8. Environment (edge functions only — never `VITE_`)

Copy `supabase/functions/.env.example`. Locally the values live in `dev/functions.env` (git-ignored).

| Variable | Required | Meaning |
|---|---|---|
| `PAYMENT_PROVIDER` | no (`payfast`) | Which card provider `create-checkout` uses. Only `payfast` is implemented. |
| `PAYFAST_MODE` | yes | `live` (www.payfast.co.za), `sandbox` (sandbox.payfast.co.za) or `mock` (local `dev-mock-gateway`; never in production). |
| `PAYFAST_MERCHANT_ID` | yes | From the PayFast dashboard. |
| `PAYFAST_MERCHANT_KEY` | yes | From the PayFast dashboard. |
| `PAYFAST_PASSPHRASE` | yes | Set the same passphrase in the PayFast dashboard (Settings → Developer). Required for subscriptions and the API. |
| `SITE_URL` | yes | Public site origin, e.g. `https://jesusreigns.tv`. Used for return/cancel URLs and email links. |
| `PAYFAST_NOTIFY_URL` | no | Override the ITN URL (default `${SUPABASE_URL}/functions/v1/payfast-itn`). Must be publicly reachable https in live. |
| `PAYFAST_PROCESS_URL`, `PAYFAST_VALIDATE_URL`, `PAYFAST_API_URL` | no | Override the endpoints derived from the mode. |
| `PAYFAST_ALLOWED_SOURCE_IPS` | no | Comma-separated IPs accepted as ITN sources in addition to PayFast's hosts. |
| `PAYFAST_SKIP_SOURCE_CHECK` | no | `true` disables the source-IP check (only if your platform hides the caller IP; the signature + validate postback still apply). |
| `PAYFAST_VALIDATE_TIMEOUT_MS` | no (5000) | Timeout of the server-to-server validate postback (1000–30000). |
| `PAYFAST_ITN_DEADLINE_MS` | no (8000) | How long `payfast-itn` processes before answering `503` and finishing in the background (1000–60000). |
| `CRON_SECRET` | for reconcile | Shared with the email worker; the scheduler sends it as `x-cron-secret` to `payfast-itn/reconcile`. ≥ 32 characters. |
| `GUEST_LINK_SECRET` | for guest links | Signs the "stop my regular gift" link for givers without an account (§4.1). Random, at least 32 characters (`openssl rand -hex 32`). Not set: no link is sent and `guest-subscription` answers `503`. |
| `ABANDONED_GIFT_DAYS` | no (7) | Days before an unpaid checkout is closed as abandoned by reconcile (1–365, §6.2). |
| `GIVING_MIN_CENTS` / `GIVING_MAX_CENTS` | no | Default 1000 / 50000000. Keep the frontend constants in `src/features/giving/money.ts` in step. |
| `CLIENT_IP_HEADER` | no | Name of a single‑value header the platform itself sets and overwrites (e.g. `cf-connecting-ip`). When set, it is the only source of the caller IP. Shared by `payfast-itn` (source check) and `create-checkout` (rate limit). docs/SECURITY.md "Client IP". |
| `CLIENT_IP_TRUSTED_HOPS` | no (0) | With `x-forwarded-for`: how many right‑most entries were added by trusted proxies after the one that recorded the real caller. 0 = right‑most entry. Must be confirmed on the hosted project before go‑live (docs/SECURITY.md). |
| `CHECKOUT_LIMIT_PER_IP` / `CHECKOUT_LIMIT_PER_EMAIL` / `CHECKOUT_LIMIT_WINDOW_SECONDS` | no (10 / 5 / 600) | `create-checkout` rate limit (§2). |

## 9. Provider abstraction

`supabase/functions/_shared/payments/provider.ts` defines `PaymentProvider`:

```ts
interface PaymentProvider {
  readonly id: 'payfast' | 'yoco' | 'peach_payments' | 'paypal';
  buildCheckout(input: CheckoutInput): Promise<CheckoutRedirect>;         // hosted page redirect
  verifyNotification(req: RawNotification): Promise<VerifiedNotification>; // signature + source + server confirmation
  cancelSubscription(sub: { token: string }): Promise<void>;
}
```

`payfast.ts` is the complete implementation. `process.ts` (applying a `VerifiedNotification` to the database) is
provider-agnostic: it receives a normalised notification `{ eventId, kind: 'payment'|'subscription_cancelled',
outcome: 'paid'|'failed', reference, providerPaymentId, amountCents, currency, feeCents, netCents,
subscriptionToken, raw }`.

To add another provider:
- **Yoco** (ZAR, card): Checkout API (`POST /api/checkouts` with a secret key) returns a `redirectUrl`
  (method `GET`); webhooks are signed (`webhook-signature`, HMAC-SHA256 over id.timestamp.body, Svix style).
  Yoco has no native recurring subscriptions, so monthly giving would need card tokenisation + a scheduled
  charge job. Implement `buildCheckout` (server call), `verifyNotification` (HMAC), and a new `yoco-webhook` function.
- **Peach Payments** (ZAR, card/EFT, recurring via registration tokens): hosted checkout returns a redirect URL;
  webhooks are AES-encrypted; recurring needs scheduled server-initiated charges.
- **PayPal** (international, USD etc.): Orders v2 for once-off and Subscriptions v1 (Billing Plans) for recurring;
  webhooks verified with `/v1/notifications/verify-webhook-signature`. Would require allowing non-ZAR currencies
  in `create-checkout`.

Each new provider gets its own webhook function (`<provider>-webhook`, `verify_jwt=false`) calling
`processNotification`; `create-checkout` selects the provider from `PAYMENT_PROVIDER` (or from the request, if the
ministry wants donors to choose).

## 10. EFT / bank transfer ("manual")

- Bank details live in `site_content` key `giving.eft_details`
  `{ enabled, bank_name, account_name, account_number, branch_code, reference_hint }`, edited by content managers
  in admin. The give page shows them only when `enabled` is true.
- No donation row is created when a visitor reads the bank details. When the money arrives, finance records it with
  `admin-finance` `record_manual_donation`, which issues the receipt.

## 11. Local development with the mock gateway

`PAYFAST_MODE=mock` (in `dev/functions.env`) points the checkout at the `dev-mock-gateway` function, which
**refuses to run unless `PAYFAST_MODE=mock`** and must never be deployed. It:
- `POST /dev-mock-gateway/eng/process` — receives the hosted form, verifies its signature exactly as PayFast would,
  and shows a minimal "mock payment page" with **Pay**, **Fail** and **Cancel** buttons.
- Pay / Fail — builds the ITN PayFast would send, signs it with the passphrase, POSTs it to `notify_url`
  server-to-server, then redirects the browser to `return_url`. Cancel redirects to `cancel_url` (no ITN, like PayFast).
- `POST /dev-mock-gateway/eng/query/validate` — the validate postback: `VALID` only for parameter strings it issued.
- `PUT /dev-mock-gateway/api/subscriptions/<token>/cancel` — the subscriptions API, with header-signature check.
- Dev helpers (JSON): `POST /dev-mock-gateway/dev/recurring { token, outcome: 'pay'|'fail' }` (a follow-up
  charge), `POST /dev-mock-gateway/dev/replay { pf_payment_id }` (resend an issued ITN verbatim),
  `POST /dev-mock-gateway/dev/itn { fields }` (issue and send an arbitrary signed ITN, e.g. a tampered amount;
  `sign: false` sends it unsigned, `register: false` makes the validate postback answer `INVALID`),
  `POST /dev-mock-gateway/dev/subscriptions {}` (list mock tokens and whether each was cancelled),
  `POST /dev-mock-gateway/dev/validate-outage { mode: 'error'|'hang'|'off' }` (make the validate postback answer
  HTTP 503, or never answer, to exercise the `503` + resend + reconcile paths; set it back to `off`).

`dev-mock-gateway` needs `verify_jwt = false` (a browser form POST cannot carry a JWT); see `supabase/config.toml`.

## 12. What could not be verified against live PayFast documentation

This environment cannot reach payfast.co.za, so the PayFast implementation is written from knowledge of the
documented protocol and has been exercised end-to-end only against the mock gateway (which implements the same
rules, so the mock and our code could share a misunderstanding). Before going live, run one sandbox payment,
one sandbox subscription and one sandbox cancellation and confirm:
- Checkout signature: fields in the documented order, empty values omitted, values trimmed, PHP `urlencode`
  encoding (space → `+`, upper-case hex), `&passphrase=` appended, MD5 lower-case hex.
- `frequency` codes: `3` = monthly, `6` = annual; `cycles = 0` = until cancelled; `subscription_type = 1`.
- That recurring ITNs reuse the original `m_payment_id` with a new `pf_payment_id` and include `token`.
- Whether PayFast sends an ITN for failed recurring charges (`payment_status = FAILED`) and for cancellations
  (`CANCELLED`) — both are handled if they arrive.
- The API signature for `PUT https://api.payfast.co.za/subscriptions/<token>/cancel`: headers `merchant-id`,
  `version: v1`, `timestamp` (ISO-8601), `signature` = MD5 of all header + body variables plus `passphrase`,
  sorted alphabetically and URL-encoded; sandbox uses `?testing=true`.
- The current list of PayFast ITN source hosts / IP ranges, and which header carries the caller IP on the hosting
  platform (Supabase passes it in `x-forwarded-for`).
- How long PayFast waits for the ITN answer, and whether and how often it resends after a non-200 answer or a
  timeout. We answer `503` on transient failures and rely on the reconcile job (§6.1) either way.
- Whether `/eng/query/validate` still answers `VALID` for a notification re-posted minutes or days later (the
  reconcile job does this). If it does not, such events stay in `needs_attention` for finance.
- Refunds: PayFast has a refunds API, but it was not implemented because its exact contract could not be checked;
  refunds are made in the PayFast dashboard and recorded with `mark_refunded`.

## 13. Operations notes

- A `pending` donation with no ITN means the donor left the gateway (cancelled or abandoned). The cancel page does
  not change it, because a browser cannot be trusted. After `ABANDONED_GIFT_DAYS` (7) the reconcile job closes it
  as `cancelled` with `abandoned_at` set (§6.2); a later genuine ITN can still complete it.
- `payment_events` rows with `processed_at is null` and a `processing_error` need attention. Transient ones
  (`not_confirmed:`, `processing_failed:`) are retried by PayFast's resend (we answer `503`) and by the reconcile job
  (§6.1) for 7 days; the rest (amount mismatch, unknown reference, `reprocess_unavailable:`) need a person: they
  are listed at `/admin/payment-events` and finance staff are emailed once (§6.3).
- A monthly/annual checkout the donor never paid leaves a `pending` subscription. It is not a regular gift: My
  Giving lists a pending subscription only while its first payment is a recent (under 2 hours) pending checkout the
  donor did not leave at the gateway in that browser, and lists a cancelled one only if it ever started
  (`started_at`). The rows are kept as the record of an unstarted checkout; after 7 days they are closed as
  abandoned (§6.2) and finance screens show them as "Never paid".
- Gifts given without an account are attached to an account when that account's email address is CONFIRMED
  (`link_guest_gifts(user_id)`, run by triggers on `auth.users`; docs/SCHEMA.md). This is only safe while Supabase
  Auth has "Confirm email" ON: with auto-confirm, anyone could register someone else's address and read their giving
  history. Do not turn "Confirm email" off.
- The first reconcile run after this is deployed emails finance about every old notification that still needs
  attention (20 per run) and closes every checkout that has been pending for more than 7 days.
- Rejected notifications: only signed ones are kept (`event_id` `rejected:<stage>:<sha256>`, one row per distinct
  body), for audit. Unsigned ones are only logged by `payfast-itn` (`console.warn` "not stored"); look there when a
  genuine notification seems to be missing (for example after a passphrase change). Older rows may still have the
  previous `rejected:<uuid>` form.
- Abandoned checkouts (closed as `cancelled` with `abandoned_at`, §6.2) are kept, with the donor's name, email
  and phone. Suggested retention job: docs/SECURITY.md (application‑security audit).
