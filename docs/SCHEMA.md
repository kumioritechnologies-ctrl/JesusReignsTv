# Jesus Reigns TV — Database Contract (`docs/SCHEMA.md`)

This is the contract every other part of the platform builds against: the frontend, the edge functions and the admin panel.
The migrations in `supabase/migrations/` are the source of truth. This document explains them, and
`src/integrations/supabase/types.ts` is generated from them. If this document and a migration ever disagree, the migration wins — and please fix the document.

**Contents:** 1 Conventions · 2 Roles and the capability matrix · 3 Access summary (who can read and write what) · 4 Tables · 5 Enums · 6 RPC functions · 7 Site content keys · 8 Email outbox · 9 Payments contract for edge functions · 10 Storage · 11 Frontend recipes · 12 Testing and regenerating types · 13 Deliberate decisions and spec gaps

---

## 1. Conventions

| Topic | Rule |
|---|---|
| Primary keys | `uuid` with the default `gen_random_uuid()`. The exceptions are `audit_log.id` (a `bigint` identity column), `site_content.key` (text), and `video_favourites (user_id, video_id)`. |
| Timestamps | Always `timestamptz`. Every mutable table has `created_at` and `updated_at`, and a trigger keeps `updated_at` current. |
| Money | Always an integer number of **minor units**, in `amount_cents` (`bigint`), plus a `currency` (ISO‑4217, 3 capital letters, default `'ZAR'`). Never use floats. R250.00 is stored as `25000`. |
| Slugs | Must match `^[a-z0-9]+(-[a-z0-9]+)*$` and be at most 120 characters. They are unique per table (`videos`, `video_categories`, `events`, `partnership_categories`, `projects`). |
| Emails | Every email column is stored **lower‑cased and trimmed** by a trigger. Each is checked with `is_valid_email()`. |
| URLs | Columns ending in `_url` must be `https://…` URLs. |
| Phone numbers | Must match `^\+?[0-9][0-9 ().-]{4,30}$`. |
| Placeholders | Seed rows that stand in for real content carry `is_placeholder = true` (on videos, events, projects and site_content) and have text starting with `[Placeholder]`. |
| RLS | RLS is enabled on **every** table in `public`. Access is denied by default. On top of RLS, table privileges are narrowed explicitly (a `REVOKE` followed by a minimal `GRANT`), so a table with no policy for some role also has no privilege for it. |
| Auth | The only thing the policies read from the session is `auth.uid()`. Roles come from `user_roles` and **never** from JWT claims or from `profiles`. |

## 2. Roles and the capability matrix

A role is a row in `public.user_roles (user_id, role app_role)`. One user can hold several roles.
**Only a `super_admin` can insert, update or delete `user_roles`.** Nobody can grant a role to themselves, and the last remaining `super_admin` can never be removed (the trigger raises `P0001`).

There is one SECURITY DEFINER helper per capability. Each has a pinned `search_path = ''` and reads `user_roles` as the table owner, so policies that call them never recurse. **The matrix lives only inside these functions.**

| Helper (no args, uses `auth.uid()`) | super_admin | ministry_admin | media_manager | events_manager | prayer_team | finance_manager |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| `can_manage_content()` — site content, announcements, member resources | ✔ | ✔ | | | | |
| `can_manage_members()` — profiles, newsletter subscribers, contact submissions | ✔ | ✔ | | | | |
| `can_manage_media()` — videos, video categories | ✔ | ✔ | ✔ | | | |
| `can_manage_events()` — events, event registrations | ✔ | ✔ | | ✔ | | |
| `can_manage_prayer()` — prayer requests (not confidential ones), prayer notes, testimony moderation | ✔ | ✔ | | | ✔ | |
| `can_view_confidential_prayer()` — prayer requests marked `is_confidential` | ✔ | ✔ | | | | |
| `can_manage_finance()` — partners, donations\*, subscriptions\*, refunds, giving options, projects, payment events\* | ✔ | | | | | ✔ |
| `can_manage_partnership_offers()` — non‑financial partnership offers | ✔ | ✔ | | | | ✔ |
| `is_super_admin()` — user_roles, the roles audit trail | ✔ | | | | | |

\* Read‑only, even for finance staff. Payment records are written only by `service_role` (see §9).

`partnership_categories` can be written by anyone with `can_manage_finance()` **or** `can_manage_content()` — the category descriptions are content.

There are also generic helpers: `has_role(_user_id uuid, _role app_role)`, `has_any_role(_user_id uuid, _roles app_role[])`, `is_staff()` (the caller holds any role), and `get_my_roles() → app_role[]`.

**First super admin.** Nobody holds a role yet, so the first one must be granted as the database owner. Run this in the Supabase SQL editor:
`insert into public.user_roles (user_id, role) select id, 'super_admin' from auth.users where email = '<email>';`

## 3. Access summary

Key: **R** = read, **I** = insert, **U** = update, **D** = delete. "own" means the row's `user_id` (or `requested_by`) equals `auth.uid()`. "svc" means `service_role` only (edge functions).

| Table / view | anon | member (authenticated) | staff (in addition, per §2) | Writes from edge functions |
|---|---|---|---|---|
| `profiles` | — | R/U own (protected columns are frozen); I own (self‑heal) | members: R/U all | — |
| `user_roles` | — | R own | super_admin: R/I/U/D | — |
| `video_categories` | R active | R active | media: all | — |
| `videos` | R published (`is_published AND published_at <= now()`) | same | media: all | — |
| `video_favourites` | — | R/I/D own (only videos the user can see) | — | — |
| `events` | R where `status <> 'draft'` | same | events: all | — |
| `event_registrations` | I (forced safe; ≤ 5 people) | I; R own; U own **only to cancel** | events: all | — |
| `prayer_requests` | I (forced safe) | I; R own; D own (withdraw) | prayer: R/U (confidential: leadership only); leadership: D | — |
| `prayer_request_notes` | — | — | prayer: R/I; D own note (leadership: any) | — |
| `testimonies` | I (forced safe; no `image_path`) | I; R own; U own while `pending`; D own | prayer: R/U/D (cannot attach or change `image_path`/`video_url`, only clear them) | — |
| `public_testimonies` (view) | R | R | R | — |
| `newsletter_subscribers` | — (only the RPCs `subscribe_newsletter` / `confirm_newsletter`) | same | members: R/I/U/D (cannot subscribe or confirm an address, or change `consent_at`) | — |
| `contact_submissions` | I (forced safe) | I | members: R/U/D | — |
| `announcements` | R published `public` | R published `public`, `members`; `partners` if an active partner | content: all | — |
| `member_resources` | — (R published `public` only) | R published by audience | content: all | — |
| `site_content` | R | R | content: all | — |
| `partnership_categories` | R active | R active | finance or content: all | — |
| `projects` / `giving_options` | R active | R active | finance: all | — |
| `partners` | — | R own; I own (status forced `active`); U own (status frozen) | finance: all | svc |
| `donations` | — | **R own** | finance: **R** | **svc only** |
| `subscriptions` | — | **R own**; cancellation via RPC | finance: **R** | **svc only** |
| `subscription_provider_tokens` | — | — | — (none at all) | **svc only** |
| `payment_events` | — | — | finance: **R** (payload without `token`/`signature`) | **svc only** |
| `payment_event_secrets` | — | — | — (none at all) | **svc only** |
| `checkout_attempts` | — | — | — (none at all) | svc: R/D; written only by `take_checkout_slot` |
| `refund_requests` | — | I for own **paid** donation (forced `requested`); R own | finance: R/I/U (cannot set `processed`; reviewer, `processed_at`, `provider_refund_id` are server‑set on insert and update) | svc sets `processed` |
| `partnership_offers` | I (forced safe) | I; R own | offers: R/U/D | — |
| `audit_log` | — | — | R rows of the domains the caller is entitled to (§4.12) | — |
| `email_outbox` | — | — | — | **svc only** |

"**Forced safe**" means a BEFORE INSERT trigger overwrites `status`, `user_id` (set to `auth.uid()`, which is null for anon), the reviewer/handler fields, `published_at`, `is_featured` and `created_at` with their safe values, whatever the client sent. On top of that, the RLS `WITH CHECK` re‑verifies the final row. The client therefore cannot submit an approved testimony, a "closed" prayer request, or a row attributed to someone else.

## 4. Tables

`types.ts` has the full column lists. This section lists the semantics that matter.

### 4.1 Members
- **`profiles`**: one row per `auth.users` row, created by the `on_auth_user_created` trigger.
  - Columns: `id, email, first_name, last_name, country, phone, avatar_url, pref_ministry_updates, pref_event_updates, pref_partner_updates, privacy_consent_at, privacy_policy_version, deletion_requested_at, deletion_reason, welcomed_at, created_at, updated_at`.
  - Columns a member **cannot** change directly: `email` (it follows `auth.users`), `deletion_*` (use the RPCs), `welcomed_at`, `created_at`. `privacy_consent_at` can only be stamped with `now()`; it can never be back‑dated or cleared.
  - **Sign‑up metadata keys.** Pass these in `supabase.auth.signUp({ email, password, options: { data: {...} } })`:
    - text: `first_name`, `last_name`, `country`, `phone`, `privacy_policy_version`
    - booleans: `pref_ministry_updates`, `pref_event_updates`, `pref_partner_updates`
    - boolean: `privacy_consent` — when true, `privacy_consent_at = now()` is set server‑side
  - Bad values are sanitised: text is trimmed and truncated, and an invalid phone number becomes null. Bad metadata never blocks a sign‑up.
  - When the email is confirmed (or at sign‑up, if the account is created already confirmed), a `member_welcome` email is enqueued once. Every side effect of the `auth.users` triggers is wrapped in an exception handler, so it can never block sign‑up or confirmation. Only creating the profile row itself is strict.

### 4.2 Media
- **`video_categories`** `(slug, name, description, sort_order, show_on_home, is_active)`. The seed has 9 categories (spec §4 and §5). The 6 with `show_on_home = true` are the homepage "Watch and grow" strip.
- **`videos`** `(slug, title, summary, description, youtube_video_id, youtube_url, thumbnail_url, category_id, speaker, duration_seconds, recorded_on, is_published, published_at, is_featured, is_placeholder, created_by, search)`.
  - `youtube_video_id` is the 11‑character id. If only `youtube_url` is given, the id is derived from it (`watch?v=`, `youtu.be/`, `/embed/`, `/shorts/` and `/live/` forms all work).
  - `youtube_video_id IS NULL` means there is no real video yet. The seeded placeholders are like this; the UI should show "coming soon".
  - Publishing without a `published_at` publishes now. A future `published_at` schedules the video.
  - **Featured:** use `is_featured AND is_published`, ordered by `published_at desc`. The **latest message** is the first published video ordered by `published_at desc`.
  - `search` is a generated `tsvector` (title A, speaker/summary B, description C) with a GIN index. Never write to it. Its TypeScript type is `unknown`.
- **`video_favourites`** `(user_id default auth.uid(), video_id)`, primary key `(user_id, video_id)`.

### 4.3 Events
- **`events`**:
  - `event_type` is one of `conference | revival | service | outreach | prayer_meeting | special_event`.
  - `status` is one of `draft | published | postponed | cancelled | completed`. Everything except `draft` is public; show a badge for the other statuses.
  - Other columns: `starts_at`, `ends_at` (`>= starts_at`), `timezone` (default `Africa/Johannesburg`), `is_online`, `online_url`, `venue_name`, `address`, `city`, `country`, `poster_url`, `registration_url` (external), `registration_enabled` (on‑site registration), `capacity` (attendees; null = unlimited), `contact_name`, `contact_email`, `contact_phone`, `is_featured`.
- **`event_registrations`** `(event_id, user_id, full_name, email, phone, attendees_count 1..20, notes, status, cancelled_at)`.
  - An insert fails with `P0001` unless the event is `published`, has `registration_enabled`, and has not yet ended.
  - If the registration would exceed `capacity`, it is stored as **`waitlisted`**.
  - Guests (not signed in) can book at most **5** people per registration (`23514` otherwise); members and event staff up to 20.
  - Only one active registration is allowed per `(event, lower(email))`. When the address is already registered:
    - by the caller themselves (a member's own row) → `23505`; tell them "you're already registered";
    - by someone else, and the caller is signed in with that address **verified** (`auth.users.email_confirmed_at`) → the
      other registration is cancelled and the caller's is stored (the owner of an address cannot be locked out by someone
      who registered it first);
    - otherwise (guests, other members) → the insert is **silently ignored**: same success response, nothing stored, no
      email. This stops anyone using `23505` to find out whether a given person is attending.
    The decision is made by `event_registration_resolve_conflict()` (SECURITY DEFINER, callable only from the trigger).
  - The registrant can only change `status` to `cancelled`.

### 4.4 Prayer and testimonies
- **`prayer_requests`** `(user_id, name?, email?, category, request 3..5000, follow_up_permitted, is_confidential, privacy_consent (must be true), status, assigned_to, reviewed_by, reviewed_at)`.
  - `is_confidential` is the spec's "submit privately" option. It hides the request from `prayer_team`; only `ministry_admin` and `super_admin` can see it. No prayer request is ever public.
  - Staff can change status, assignment and confidentiality (leadership only). Nobody can rewrite the submitter's text.
- **`prayer_request_notes`**: internal notes. The submitter never sees them.
- **`testimonies`** `(user_id, submitter_name, email?, title?, body 20..10000, image_path?, video_url?, consent_to_publish, name_display, status, review_note, reviewed_by, reviewed_at, published_at, is_featured)`.
  - A CHECK makes `status = 'approved'` impossible without `consent_to_publish`.
  - Approving stamps `published_at` and the reviewer.
  - Moderators can set `status`, `review_note` (the submitter can see it), `is_featured` and `title`. They cannot change the body, the name, the email or the consent. They can **remove** the image or video link but cannot attach or change one (`42501`), so they cannot publish a file the author did not submit.
  - `image_path` must be `<auth.uid()>/<file>` inside the `testimony-images` bucket. Uploads require sign‑in, so anonymous testimonies cannot carry an image.
  - An image is public only if its folder is the testimony author's own (`split_part(image_path,'/',1) = user_id`); otherwise `public_testimonies.image_path` is null and the file stays private.
- **`public_testimonies`** (view; the public reads this):
  - Columns: `id, display_name, title, body, image_path, video_url, is_featured, published_at`.
  - Shows only `approved AND consent_to_publish AND published_at <= now()`.
  - `display_name` follows `name_display`: `full_name` gives the full name, `first_name_only` gives the first word, `anonymous` gives `"Anonymous"`.
  - This is deliberately a definer view (not `security_invoker`), so anon never touches the base table. The Supabase linter will flag it as a "security definer view"; that is intended.

### 4.5 Community and content
- **`newsletter_subscribers`** `(email unique, full_name, user_id, status pending|subscribed|unsubscribed, source, consent_at, confirmed_at, unsubscribe_token, unsubscribed_at)`.
  - Visitors and members subscribe **only** through the RPC `subscribe_newsletter` (no client INSERT except member managers, whose rows are forced to `pending`). It is idempotent and returns the same empty result whatever the state of the address, so it does not reveal whether an address is on the list.
  - **Double opt‑in.** A new address is stored as `pending` and emailed a confirmation link (`newsletter_confirm`); `confirm_newsletter(token)` sets `subscribed`, `consent_at` and `confirmed_at`. A `pending` or `unsubscribed` address that asks again is emailed a new link and its row is otherwise unchanged, so a stranger cannot override an opt‑out or forge consent. The signed‑in, verified owner of an address is subscribed at once (their address is already proven).
  - **`newsletter_confirmations`** `(subscriber_id pk, token_hash, expires_at, used_at, created_at)`: one current link per subscriber. Only the SHA‑256 hash of the token is stored; it expires after 48 hours, works once, and a new one is issued at most every 10 minutes. RLS on, no policies (no client access).
  - No client, staff included, can set `subscribed` or `pending` (`42501`) or change `email`, `consent_at` or `confirmed_at`. Staff can only unsubscribe or delete.
  - Unsubscribe links use `unsubscribe_newsletter(token)` / `unsubscribe_email_list(token, 'newsletter')`. The second also switches off the "ministry updates" preference of the member with that address (docs/EMAILS.md §4b). A confirmation link issued before the last unsubscribe is dead (`confirm_newsletter` answers `expired`).
  - `purge_unconfirmed_newsletter(max_age_days)` (service role) deletes `pending` rows older than the period with no valid link.
- **`event_change_notices`** `(event_id, change cancelled|postponed|reinstated|changed, date_changed, venue_changed, recipients, created_by, created_at)`: written only by the trigger `events_notify_registrants`, which also queues one `event_update` email per current registration (docs/EMAILS.md §4c). Read: event staff.
- **`ministry_updates`** `(id, subject, body, audiences text[], status queueing|queued, recipient_count, queued_count, cursor_email, created_by, created_at, completed_at)`: one row per bulk email sent from `/admin/updates`. Read: super/ministry administrators (`can_send_updates()`); written only by `send_ministry_update` and the queueing functions; audited (domain `newsletter`). docs/EMAILS.md §4b.
- **`email_list_tokens`** `(token, user_id | partner_id)`: the unsubscribe token for a member's or partner's update preferences. No client access.
- **`contact_submissions`** `(full_name, email, phone?, subject?, message 5..5000, status new|in_progress|resolved|spam, handled_by, handled_at, staff_notes)`.
- **`announcements`** `(title, body, audience public|members|partners, is_published, published_at, expires_at, is_pinned)`.
- **`member_resources`** `(title, description, resource_type document|video|audio|link, url | storage_path, audience, is_published, sort_order)`.
- **`site_content`** `(key text pk, value jsonb, description, is_placeholder, updated_by)`. Anyone can read it; content managers can write it. §7 lists the keys.
  - The trigger `site_content_validate_urls` (migration `20261219100000`) rejects with `23514`: a top‑level field named `image`, `logo` or ending in `_url`, or any field of `site.social`, that is not JSON null, `''` or an `https://` URL (`is_valid_https_url`); and any string anywhere in `value` (CTA `href`s included) that `is_script_url()` flags (`javascript:`, `vbscript:`, `data:`, `file:`, `blob:`, ignoring whitespace/control characters inside the scheme). Relative links such as `/watch` are fine. The frontend (`mergeContent` in `src/lib/content/useContent.ts`) also ignores any saved `url`/`image` field that is not `https:`.

### 4.6 Giving and partnership
- **`partnership_categories`**: the 7 categories from spec §7, seeded with these slugs: `media-broadcast, evangelism-outreach, events-conference, prayer, community-humanitarian, corporate-strategic, kingdom-advancement`.
- **`projects`** `(slug, name, summary, description, image_url, goal_amount_cents?, currency, is_active, is_placeholder)`. Goals are entered only when the ministry confirms them; none are seeded.
- **`giving_options`**: suggested amounts `(label, amount_cents, currency, frequency (null = all), sort_order, is_default, is_active)`.
- **`partners`** `(user_id unique?, full_name, email, phone, country, partnership_category_id, status active|paused|inactive, display_preference public_name|anonymous, receive_updates, started_at)`. `user_id` is null for givers without an account.
- **`donations`**: see §9.
  - Columns: `id` (also the merchant reference), `receipt_number`, `user_id`, `partner_id`, `subscription_id`, the donor fields `donor_name/email/phone/country`, `display_preference`, `receive_updates`, `partnership_category_id`, `project_id`, `amount_cents`, `currency`, `frequency once|monthly|annual`, `status pending|paid|failed|cancelled|refunded`, `provider`, `provider_payment_id`, `provider_status`, `fee_cents`, `net_cents`, `paid_at`, `failed_at`, `failure_reason`, `refunded_at`, `refunded_amount_cents`, `metadata`.
- **`subscriptions`**: recurring agreements.
  - Columns: `frequency monthly|annual`, `status pending|active|paused|past_due|cancelled`, `provider_subscription_id` (a public reference), `next_billing_date`, `started_at`, `last_payment_at`, `failure_count`, `cancel_requested_at`, `cancelled_at`, `cancellation_reason`, and the amount, category and project.
- **`subscription_provider_tokens`** `(subscription_id pk, provider, token)`: the gateway billing tokens (for example the PayFast token). Only `service_role` can access it.
- **`payment_events`** `(provider, event_id, event_type, donation_id, subscription_id, payload, signature_verified, received_at, processed_at, processing_error)`. **UNIQUE (provider, event_id)** gives webhook idempotency.
  - Payments operations (migration `20261220100000_payments_ops.sql`, PAYMENTS.md §6.2–6.3): `attention_notified_at` (finance was emailed about it), `handled_at`, `handled_by` (→ `auth.users`), `handled_note` (finance marked it as dealt with; written only by `admin-finance`).
  - `donations.abandoned_at` / `subscriptions.abandoned_at`: set once when the reconcile job closes a checkout nobody paid (status `cancelled`). The donation lifecycle allows `cancelled → paid` only for such rows, so a late genuine notification still counts. The subscription's stamp is cleared again when that late payment starts the regular gift.
  - Functions, all SECURITY DEFINER with an empty `search_path` and executable by `service_role` only: `expire_abandoned_gifts(interval, int)`, `queue_payment_attention_alerts(interval, int)`, `link_guest_gifts(uuid)` (attaches gifts given without an account to the account whose CONFIRMED email matches; run by the triggers `on_auth_user_email_verified_insert` / `_update` on `auth.users`). `admin_donation_totals` / `admin_subscription_totals` accept `p_status = 'abandoned'`.
  - The trigger `payment_events_redact` moves the payload keys `token` and `signature` into **`payment_event_secrets`** `(payment_event_id pk → payment_events on delete cascade, fields jsonb, created_at)` on every insert/update, so finance staff never see billing tokens or the passphrase‑derived signature. `payment_event_secrets` is `service_role` only; re‑processing merges it back (PAYMENTS.md §6).
- **`checkout_attempts`** `(id bigint identity, bucket, attempted_at)`: the `create-checkout` rate‑limit ledger (PAYMENTS.md §2). `bucket` is `ip:<sha256>` or `email:<sha256>` (no clear‑text personal data). No client privileges; `service_role` may read and delete; rows are added only by `take_checkout_slot` (§6), which also purges rows older than a day.
- **`refund_requests`** `(donation_id, requested_by, reason, amount_cents? (null = full), status requested|approved|rejected|processed, reviewed_by, reviewed_at, review_note, processed_at, provider_refund_id)`. Only one open request (`requested` or `approved`) is allowed per donation.
- **`partnership_offers`**: non‑financial partnership `(full_name, email, phone, organisation, offer_type volunteering|professional_services|equipment|sponsorship|other, partnership_category_id, message, receive_updates, status new|contacted|accepted|declined|closed)`.

### 4.7 Operations
- **`audit_log`**: the admin "recent activity" feed.
  - Columns: `occurred_at, actor_id, actor_role (anon|authenticated|service_role|…), domain, table_name, record_id, action insert|update|delete, changed_columns text[], summary`.
  - It is written only by triggers on the staff‑facing tables.
  - It stores **which** columns changed, never their values. `summary` is a display‑safe label (a video title, an event title, a receipt number); it is null for prayer requests, members and other sensitive rows.
  - RLS returns only the rows whose `domain` the caller can access: content, members, newsletter and contact go to members/content staff; media to media; events to events; prayer and testimonies to prayer; finance to finance; roles to super_admin.
  - Feed query: `from('audit_log').select('*').order('occurred_at', { ascending: false }).limit(20)`.
- **`staff_invitations`**: one row per invited email address (`email` unique, lower case; `role` null or the staff role granted with it; `user_id`, `invited_by`, `last_sent_at`, `send_count`, `accepted_at`).
  - Written only by `record_staff_invitation(p_actor, p_email, p_user_id, p_role)` (service role, called by the `admin-invite-staff` function), which also grants the role and writes the `roles` audit entry with the inviter as actor.
  - `accepted_at` is set by a trigger (`tg_staff_invitation_accepted`) when the invited account's email becomes confirmed. If that happens more than 7 days after `last_sent_at`, the same trigger first deletes the account's `user_roles` rows, sets `role` to null and writes a `roles` audit entry (migration `20261220120002`). RLS: `super_admin` may select; no browser writes.
- **`submission_limits`**: one row per public form (`form` pk: `prayer_request | contact | testimony | partnership_offer | event_registration | newsletter`) with the flood limits (`per_sender_max/window`, `overall_max/window`, and for events `per_event_max/window`, `guest_hold_min_places`, `guest_hold_capacity_percent`, `guest_open_events_max`) and the `require_captcha` switch (default false). RLS: `super_admin` may select and update; nobody inserts or deletes. Enforced by `submission_guard` (below); docs/SECURITY.md "Abuse protection" explains each number.
- **`captcha_passes`** `(id, form, subject_hash, created_at, expires_at, used_at)`: proof that the `captcha-pass` edge function verified a CAPTCHA token for one specific submission (the hash covers form, address, event and text). Valid once, for 10 minutes. RLS on, no policies (no client access). Written by `issue_captcha_pass(form, email?, body?, event_id?)` (service role only), spent by `submission_guard`.
  - `submission_guard(_form, _email, _body, _event_id?, _places?, _status?)` is not callable by clients. It runs from the `*_zz_submission_guard` insert triggers on `prayer_requests`, `contact_submissions`, `testimonies`, `partnership_offers` and `event_registrations`, and from `subscribe_newsletter`. It raises `PT429` (HTTP 429; `details` = `rate_limited:sender|overall|event|guest_places|guest_events`) when a limit is reached and `PT403` (`details` = `captcha_required`) when a required pass is missing. Staff, the service role and the database owner are exempt; members with a confirmed address are subject to the per-sender limit only. Since migration 20261220130001: a confirmed member is counted by account only (not by the address typed), rows from accounts whose address is not confirmed count as guest rows, and on the newsletter a member is exempt from the whole-form limit only for their own address.
- **`email_outbox`**: see §8.

## 5. Enums

`app_role`, `content_audience`, `event_type`, `event_status`, `registration_status`, `prayer_category` (`salvation, healing, family, finances, employment, guidance, deliverance, thanksgiving, other`), `prayer_status` (`pending, praying, followed_up, closed`), `testimony_status`, `name_display_preference`, `newsletter_status`, `contact_status`, `partner_status`, `donor_display_preference`, `donation_frequency`, `donation_status`, `subscription_status`, `payment_provider` (`payfast, yoco, peach_payments, paypal, eft, manual`), `refund_status`, `partnership_offer_type`, `offer_status`, `resource_type`, `email_status`, `activity_domain`.

The values are exported at runtime as `Constants.public.Enums.<name>` in `types.ts`. Use them for `<select>` options.

## 6. RPC functions

Call them as `supabase.rpc(name, args)`. The argument names below are exact. Errors use SQLSTATE `42501` (not authorised), `P0001` (business rule), `P0002` (not found), `22023` (invalid input), `23505` (duplicate) and `23514` (check failed).

| Function | Args | Returns | Who |
|---|---|---|---|
| `search_videos` | `q?, category_slug?, result_limit? (default 24, max 100), result_offset? (default 0)` | `setof videos` (published only, ranked). Supports `.select('*, category:video_categories(slug,name)')` and `{ count: 'exact' }` | anyone |
| `get_related_videos` | `target_video_id, result_limit? (default 6)` | `setof videos` (same category first, then latest) | anyone |
| `get_event_registration_counts` | `target_event_id` | `[{ registered_attendees, waitlisted_attendees, capacity }]` | anyone |
| `subscribe_newsletter` | `email, full_name?, source? ('website')` | void (idempotent; changes an existing address only for its verified owner, §4.5) | anyone |
| `unsubscribe_newsletter` | `token (uuid)` | boolean | anyone |
| `confirm_newsletter` | `token (64 hex)` | text: `confirmed`, `expired` or `invalid` | anyone |
| `unsubscribe_email_list` | `token (uuid), list? ('newsletter'\|'ministry'\|'events'\|'partners')` | boolean (true if something was switched off) | anyone |
| `count_ministry_update_recipients` | `audiences text[]` | integer (addresses, de‑duplicated) | super/ministry admin |
| `send_ministry_update` | `update_id, subject, body, audiences, expected_recipients` | the `ministry_updates` row. `P0001` with hint `recipient_count_changed` or `no_recipients` | super/ministry admin |
| `get_ministry_update_delivery` | `update_ids uuid[]` | rows `update_id, waiting, sent, failed, not_sent` | super/ministry admin |
| `queue_ministry_update_batches`, `purge_email_outbox`, `purge_unconfirmed_newsletter`, `email_list_still_wanted`, `ministry_update_recipients`, `newsletter_issue_confirmation` | — | used by the email worker and triggers | service role only |
| `get_my_roles` | — | `app_role[]` | anyone (empty for non‑staff) |
| `has_role` / `has_any_role` / `is_staff` / `can_manage_*` / `is_super_admin` / `is_active_partner` | see §2 | boolean | anyone (about themselves) |
| `current_user_verified_email` | — | text: the caller's auth email once it is confirmed, else null. Used where owning an address grants something (newsletter re‑subscribe, event registration) | authenticated |
| `request_account_deletion` | `reason?` | timestamptz | authenticated |
| `cancel_account_deletion` | — | void | authenticated |
| `request_subscription_cancellation` | `target_subscription_id, reason?` | timestamptz. Flags `cancel_requested_at`; the status stays as it is until the gateway confirms | owner |
| `get_admin_overview` | `since? (default now() − 30 days)` | one row: `total_members, new_members, members_pending_deletion, upcoming_events, new_event_registrations, new_prayer_requests, pending_testimonies, new_contact_submissions, newsletter_subscribers, published_videos`. **A figure is null when the caller's role does not cover that area** | any staff (`42501` otherwise) |
| `get_finance_summary` | `period_start? (start of this month), period_end? (now)` | one row **per currency**: `monthly_recurring_cents, annual_recurring_cents, active_subscriptions, once_off_received_cents, recurring_received_cents, total_received_cents, refunded_cents, paid_donation_count` | finance_manager, super_admin |
| `get_partner_stats` | — | one row: `active_partners, total_partners, new_partners_30d, active_subscriptions, past_due_subscriptions, pending_cancellations, open_refund_requests, new_partnership_offers` | finance_manager, super_admin |
| `get_contributions_by_category` | `period_start? (start of this year), period_end? (now)` | rows `{ partnership_category_id, category_name ('Unassigned' if null), currency, total_cents (net of refunds), donation_count }` | finance_manager, super_admin |
| `enqueue_email`, `claim_email_batch`, `mark_email_sent`, `mark_email_failed`, `next_receipt_number`, `welcome_member` | §8, §9 | | **service_role only** |
| `take_checkout_slot` | `p_buckets text[] (1–5), p_limits int[] (one per bucket, ≥ 1), p_window_seconds (1–86400)` | boolean: true = every bucket had fewer than its limit in the window, and one attempt is now recorded in each; false = refused, nothing recorded. Serialised per bucket with advisory locks. `22023` on bad arguments | **service_role only** |
| `is_script_url` | `s text` | boolean (immutable helper used by the `site_content` trigger) | anyone |

Every stats RPC also works for `service_role`. The functions that return a single row still return an **array**, so use `.single()`.

## 7. Site content keys (`site_content.key` → `value` jsonb)

| Key | Value shape |
|---|---|
| `home.hero` | `{ headline, supporting, image, video_url }` |
| `home.vision` | `{ title, body, image_url }` |
| `home.visionary` | `{ title, name, roles[], short_bio, portrait_url }` |
| `home.membership` · `home.partnership` | `{ title, body }` |
| `about.ministry` | `{ title, body, image_url }` |
| `founder.biography` | `{ name, roles[], story, calling, ministry_journey, vision, mandate, portrait_url }` |
| `partnership.page` | `{ title, intro, non_financial_intro }` |
| `giving.eft_details` | `{ enabled, bank_name, account_name, account_number, branch_code, reference_hint }` (hide the section while `enabled` is false) |
| `site.contact` | `{ email, phone, address, office_hours }` |
| `site.social` | `{ youtube, facebook, instagram, x, tiktok }` (an empty one is not shown). YouTube is seeded with the channel the ministry owner supplied (https://www.youtube.com/@JesusReignsTv); the rest are `''`. |
| `policies.privacy` · `policies.terms` · `policies.donation` | `{ title, version, adopted_on, text }` |
| `site.seo` | `{ description, image }`: default meta description and share image; empty means the values in `src/lib/seoDefaults.ts` |

`src/lib/content/registry.ts` is the list of keys and fields the website reads (it has more than this table, and exact field
names for every block); `src/lib/content/seed.test.ts` fails if `seed.sql` writes a key or field that is not in it. Empty
strings mean "use the website's built-in text". Migration `20261220120001_site_content_keys.sql` moved the older key names
(`contact.details`, `social.links`, `seo.defaults`, policy `body`, hero `supporting_text`) to these, only where the new key or
field did not exist yet. Rows with `is_placeholder = true` still need real copy from the ministry. Admins can add new keys freely; a key must match `^[a-z0-9][a-z0-9_.-]{1,99}$`.

## 8. Email outbox (`email_outbox`)

Rows are `template_key, recipient_email, recipient_name, payload jsonb, status pending|sending|sent|failed|cancelled, attempts, max_attempts (5), last_error, scheduled_at, locked_at, sent_at, provider_message_id, related_table, related_id, dedupe_key (unique)`.

**Database triggers enqueue these templates.** Payloads never contain prayer text.

| template_key | When | payload |
|---|---|---|
| `member_welcome` | Email confirmed (or the account was created already confirmed); once per member | `{ first_name }` |
| `account_deletion_requested` | `request_account_deletion()` | `{ requested_at }` |
| `prayer_request_received` | A prayer request was inserted and an email is known (the given one, else the member's) | `{ prayer_request_id, category, follow_up_permitted }` |
| `testimony_received` | A testimony was inserted and an email is known | `{ testimony_id, title, consent_to_publish }` |
| `newsletter_confirm` | A new, unconfirmed or unsubscribed address asks to subscribe | `{ confirm_token, expires_at }`. The link is `/newsletter/confirm?token=…`, which calls `confirm_newsletter` |
| `newsletter_welcome` | A subscription is confirmed (or a verified member subscribes their own address) | `{ unsubscribe_token }`. The link is `/newsletter/unsubscribe?token=…`, which calls `unsubscribe_newsletter` |
| `event_update` | Staff cancel, postpone, reinstate or move a published event (docs/EMAILS.md §4c) | the registration and event snapshot plus `change`, `date_changed`, `venue_changed` and `previous_*` fields |
| `ministry_update` | `send_ministry_update` / `queue_ministry_update_batches` | `{ update_id, list, unsubscribe_token }` |
| `event_registration_confirmation` | An event registration was inserted | `{ registration_id, registration_status ('registered'\|'waitlisted'), attendees_count, event_id, event_title, event_slug, starts_at, ends_at, timezone, is_online, venue_name, address, city, country, contact_email, contact_phone }` |

**Edge functions enqueue the donation emails.** Suggested keys:
- `donation_confirmation`, `monthly_partnership_confirmation`, `recurring_payment_failed`, `refund_processed`
- call `rpc('enqueue_email', { template_key, recipient_email, recipient_name, payload, related_table: 'donations', related_id, dedupe_key: 'donation_confirmation:<id>' })`
- the `dedupe_key` makes a webhook retry safe.

Supabase Auth sends the auth emails itself (verification, password reset).

**Worker loop** (an edge function on a cron, running as `service_role`):
1. `rpc('claim_email_batch', { batch_size: 20 })`. This atomically marks the rows `sending` and increments `attempts`. Rows stuck in `sending` for more than 15 minutes are reclaimed.
2. Send each email.
3. Call `rpc('mark_email_sent', { email_id, provider_message_id })` on success, or `rpc('mark_email_failed', { email_id, error_message })` on failure. A failure is retried with a backoff of 2^attempts minutes; after `max_attempts` the row becomes `failed`.

## 9. Payments contract (edge functions, `service_role`)

Clients **never** write `donations`, `subscriptions`, `subscription_provider_tokens` or `payment_events`. No privilege is granted for it, not even to staff.

1. **Checkout** (`create-donation`):
   - Validate the input and insert a `donations` row with `status = 'pending'`, `provider`, the amount, the currency, the donor fields, `user_id` (from the verified JWT, if the donor is signed in), the category and the project.
   - Send `donations.id` to the gateway as the merchant reference.
   - For recurring gifts, also insert a `subscriptions` row with `status = 'pending'`.
2. **Webhook** (`payment-webhook`):
   - **Verify the signature** and/or query the gateway first.
   - `insert into payment_events … on conflict (provider, event_id) do nothing`. If the insert affected no row, the event is a replay: stop.
   - Update the donation's `status`. The `donations_lifecycle` trigger enforces the allowed transitions:
     - `pending → paid | failed | cancelled`
     - `failed → paid | cancelled`
     - `paid → refunded`
     - anything else raises `23514`, even for `service_role`.
   - When a donation becomes `paid`, the database sets `paid_at` and assigns **`receipt_number` = `JRTV-<year>-<000001>`** from a sequence. Never generate receipt numbers anywhere else.
   - For recurring payments, insert one `donations` row per charge, with `subscription_id` and `frequency = 'monthly'` or `'annual'`. Then update the subscription's `status`, `last_payment_at`, `next_billing_date` and `failure_count`. Store the token in `subscription_provider_tokens`.
   - Set `payment_events.processed_at` (or `processing_error`), then enqueue the email.
   - **Never** mark a donation paid because the user landed on a success page (spec §8).
3. **Cancellation:** a member calls `request_subscription_cancellation`. The edge function (triggered directly, or by polling `cancel_requested_at is not null and status <> 'cancelled'`) cancels at the gateway and then sets `status = 'cancelled', cancelled_at`.
4. **Refunds:**
   - The member (for their own paid donation) or finance staff insert a `refund_requests` row.
   - Finance staff `approve` or `reject` it.
   - The refund edge function calls the gateway, sets the request to `processed`, and sets the donation to `refunded` (or a partial `refunded_amount_cents`). Clients cannot set `processed`.
5. **Linking:** a donor who gave without an account can later be linked by `service_role`: set `donations.user_id` and `partners.user_id` where the email matches the verified auth email.

## 10. Storage

The buckets are created by the last migration. That migration is skipped cleanly when the `storage` schema is absent.

| Bucket | Public | Write | Read |
|---|---|---|---|
| `public-media` (images ≤ 10 MB) | yes | content, media or events managers | anyone |
| `avatars` (images ≤ 2 MB) | yes | own folder `<uid>/…` | anyone |
| `testimony-images` (images ≤ 5 MB) | **no** | own folder `<uid>/…` (signed‑in users) | the owner; prayer moderators; **anyone** for an image attached to a published testimony. Use `createSignedUrl(path, 3600)` |
| `member-resources` (≤ 50 MB) | **no** | content managers | whoever can see the `member_resources` row with that `storage_path` (respects the members/partners audience) |

## 11. Frontend recipes

- **Anonymous form inserts.** These cover prayer, testimony, contact, newsletter, partnership offer and event registration.
  - Write them as `await supabase.from('prayer_requests').insert({...})` **without `.select()`**. Anon has no SELECT policy, so `.select()` or `return=representation` fails with `42501`.
  - A signed‑in member *can* use `.select()` on their own rows.
  - Do not send `status`, `user_id` or reviewer fields; they are overwritten anyway.
- **Flood limits and CAPTCHA on those inserts:** any of them (and `subscribe_newsletter`) can fail with `PT429` (a limit was reached) or, when the CAPTCHA is switched on, `PT403`. Show `abuseErrorMessage(err, 'prayer request')` from `@/lib/captcha`; call `ensureCaptchaPass(token, { form, email, body, eventId })` with exactly the values being inserted before the insert, and take the token from `useCaptcha({ skip: !!user })`.
- **Newsletter:** use `supabase.rpc('subscribe_newsletter', { email, full_name })`. It never errors on duplicates. The address must then be confirmed with the emailed link (`/newsletter/confirm`).
- **Event registration errors:**
  - `23505`: you are already registered (your own registration). A duplicate made with somebody else's address is accepted silently, so a member's `.insert(row).select('status')` must use `.maybeSingle()`: no row back means nothing was stored.
  - `P0001`: registration closed (the message explains why).
  - Read the stored status from the confirmation email, or use `get_event_registration_counts` to show "waitlist".
- **Testimonies:** use `from('public_testimonies')` for the public list. Members list their own submissions from `from('testimonies').select('*')`; RLS returns only their own.
- **Roles in the UI:** use `rpc('get_my_roles')` or `from('user_roles').select('role')`. Hiding screens is cosmetic only; RLS enforces access.
- **Dashboard:** saved videos come from `from('video_favourites').select('created_at, video:videos(*)')`.
  - Giving history: `from('donations').select('*, partnership_categories(name), projects(name)')`.
  - Recurring gifts: `from('subscriptions')`.
- **Search:** `rpc('search_videos', { q, category_slug, result_limit: 24, result_offset }, { count: 'exact' })`.

## 12. Testing and regenerating types

- Run the whole suite with `supabase/tests/run.sh`. It:
  - starts a throwaway Postgres 16 on port **54329**
  - applies `tests/bootstrap.sql` (test‑only Supabase stubs: roles, `auth.users`, `auth.uid()`, a minimal `storage`)
  - applies every migration, twice over: once **without** storage, to prove the storage migration skips cleanly, and once with it
  - runs `seed.sql` **twice** to prove it is idempotent
  - runs `tests/sql/0*.sql`. These impersonate anon, members A and B, and each staff role via `SET ROLE` plus `request.jwt.claims`. Every assertion raises an exception on failure.
  - checks that `types.ts` is up to date
- Regenerate the types with `KEEP_RUNNING=1 supabase/tests/run.sh && python3 supabase/tests/gen_types.py --write`. The output has the same shape as `supabase gen types typescript`, including `__InternalSupabase.PostgrestVersion` and `SetofOptions`.

## 13. Deliberate decisions and spec gaps

- **The provider token is not on `subscriptions`.** It lives in `subscription_provider_tokens` (service_role only), because owners and finance staff can read `subscriptions` and must never see billing tokens.
- **Gateway secrets in webhook payloads** (`token`, `signature`) are kept in `payment_event_secrets`, not in the finance‑readable `payment_events.payload` (§4.6).
- **The donation lifecycle is enforced even for `service_role`.** This catches webhook bugs such as a paid donation going back to pending.
- **"Submit privately"** (spec §9) is implemented as `prayer_requests.is_confidential`: leadership only. No prayer request is ever public.
- **Published events** means every status except `draft`, so that cancelled and postponed events stay visible with a badge.
- **Payment gateway:** the spec leaves the provider undecided. The `payment_provider` enum covers PayFast, Yoco, Peach Payments, PayPal, EFT and manual.
- **Export functionality** (spec §11) is done client‑side from the RLS‑filtered selects; there is no special RPC.
- **Not seeded:** ministry facts, budgets, impact figures, social media handles, real videos, real events. Suggested giving amounts (R100, R250, R500, R1 000) are seeded as editable **placeholders**, and finance should confirm them.
- **Supabase linter:**
  - `public_testimonies` will be reported as a SECURITY DEFINER view. This is intended (§4.4).
  - `has_role()` and friends are executable by anon so that policies can call them. They reveal only whether a given uuid holds a role.
