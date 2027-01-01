# Migration Plan — Supabase/Vite to Next.js + ASP.NET Core (ABP) + OpenIddict

See `docs/adr/0001-nextjs-abp-openiddict.md` for the decision and rationale. This document is the living work breakdown.
The current Vite + Supabase app remains the production app until Phase 6.

## Target layout

| Path | Purpose |
|---|---|
| `frontend/` | Next.js App Router + Redux Toolkit + TanStack Query |
| `backend/` | ASP.NET Core ABP solution + EF Core (PostgreSQL) + OpenIddict |
| `src/`, `supabase/`, `dev/`, `e2e/` | Current app; kept for reference and parity until decommission |

## Role and permission mapping

Current roles (`public.user_roles.role` → ABP role name):

| DB role | ABP role | Frontend label |
|---|---|---|
| `super_admin` | `SuperAdmin` | Super Administrator |
| `ministry_admin` | `MinistryAdmin` | Ministry Administrator |
| `media_manager` | `MediaManager` | Media Manager |
| `events_manager` | `EventsManager` | Events Manager |
| `prayer_team` | `PrayerTeam` | Prayer Team |
| `finance_manager` | `FinanceManager` | Partnership / Finance Manager |

Capability matrix (`docs/SCHEMA.md` §2) → ABP permissions:

| Permission | super | ministry | media | events | prayer | finance |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| `Jrtv.Content.Manage` | ✓ | ✓ | | | | |
| `Jrtv.Members.Manage` | ✓ | ✓ | | | | |
| `Jrtv.Media.Manage` | ✓ | ✓ | ✓ | | | |
| `Jrtv.Events.Manage` | ✓ | ✓ | | ✓ | | |
| `Jrtv.Prayer.Manage` | ✓ | ✓ | | | ✓ | |
| `Jrtv.Prayer.ViewConfidential` | ✓ | ✓ | | | | |
| `Jrtv.Finance.Manage` | ✓ | | | | | ✓ |
| `Jrtv.PartnershipOffers.Manage` | ✓ | ✓ | | | | ✓ |
| `Jrtv.Roles.Manage` | ✓ | | | | | |
| `Jrtv.Audit.Read` (per domain) | ✓ | scoped | scoped | scoped | scoped | scoped |

Rules to preserve in application services:

- One user may hold several roles.
- Only a `SuperAdmin` may grant/remove roles.
- Nobody may grant a role to themselves.
- The last remaining `SuperAdmin` can never be removed.
- Staff invitations: record invitation + grant role + audit entry; expiry after 7 days strips the granted role on late acceptance.
- `Profiles` are self-service; members staff can read/update all; protected fields are server-managed.
- Payment records (`donations`, `subscriptions`, `payment_events`, tokens/secrets) are never writable by clients or staff through the API; only payment services/webhook handlers write them.
- Staff can read donations/subscriptions/payment events (redacting `token`/`signature`) only with `Jrtv.Finance.Manage`.

## Entity map (EF Core)

| Postgres table | Domain entity | Notes |
|---|---|---|
| `user_roles` | `UserStaffRole` (or ABP identity roles) | Multi-role, `granted_by`, `created_at` |
| `profiles` | `MemberProfile` | 1:1 with identity user; preferences, consent, deletion request |
| `video_categories` | `VideoCategory` | Slug unique |
| `videos` | `Video` | Slug, YouTube id, publish schedule, featured, placeholder, generated search |
| `video_favourites` | `VideoFavourite` | Composite key (user, video) |
| `events` | `Event` | Status/type enums, capacity, registration flags |
| `event_registrations` | `EventRegistration` | Capacity/waitlist, duplicate rules |
| `event_change_notices` | `EventChangeNotice` | Written by event change logic |
| `prayer_requests` | `PrayerRequest` | Confidential flag, status, reviewer |
| `prayer_request_notes` | `PrayerRequestNote` | Internal notes |
| `testimonies` | `Testimony` | Moderation, consent, image/video |
| `newsletter_subscribers` | `NewsletterSubscriber` | Double opt-in, status |
| `newsletter_confirmations` | `NewsletterConfirmation` | Token hash, expiry, single use |
| `contact_submissions` | `ContactSubmission` | Status, staff notes |
| `announcements` | `Announcement` | Audience, publish/expiry, pinned |
| `member_resources` | `MemberResource` | Audience, type, URL/storage path |
| `site_content` | `SiteContent` | Key/value JSON, placeholder flag |
| `partnership_categories` | `PartnershipCategory` | Slug, active |
| `projects` | `Project` | Goal amount cents, placeholder |
| `giving_options` | `GivingOption` | Suggested amounts, default |
| `partners` | `Partner` | Status, category, user link |
| `donations` | `Donation` | Money in minor units, lifecycle states |
| `subscriptions` | `Subscription` | Recurring agreement, cancel request |
| `subscription_provider_tokens` | `SubscriptionProviderToken` | Service-only secret |
| `payment_events` | `PaymentEvent` | Idempotency (provider, event_id) |
| `payment_event_secrets` | `PaymentEventSecret` | Service-only redacted fields |
| `checkout_attempts` | `CheckoutAttempt` | Rate-limit ledger |
| `refund_requests` | `RefundRequest` | Approval/process workflow |
| `partnership_offers` | `PartnershipOffer` | Non-financial offers |
| `ministry_updates` | `MinistryUpdate` | Bulk email jobs |
| `email_outbox` | `EmailOutbox` | Retry/backoff, dedupe key |
| `email_list_tokens` | `EmailListToken` | Unsubscribe tokens |
| `audit_log` | `AuditLog` | Domain-scoped readable activity |
| `staff_invitations` | `StaffInvitation` | Invite/accept/expire |
| `submission_limits` | `SubmissionLimit` | Per-form flood limits + captcha flag |
| `captcha_passes` | `CaptchaPass` | Single-use proof |

Enums include: `AppRole`, `ContentAudience`, `EventType`, `EventStatus`, `RegistrationStatus`, `PrayerCategory`,
`PrayerStatus`, `TestimonyStatus`, `NameDisplayPreference`, `NewsletterStatus`, `ContactStatus`, `PartnerStatus`,
`DonorDisplayPreference`, `DonationFrequency`, `DonationStatus`, `SubscriptionStatus`, `PaymentProvider`, `RefundStatus`,
`PartnershipOfferType`, `OfferStatus`, `ResourceType`, `EmailStatus`, `ActivityDomain`.

## Edge function port map

| Current edge function | Target |
|---|---|
| `create-checkout` | `CheckoutAppService` (validates input, rate limit, creates pending donation/subscription, returns gateway form) |
| `payment-status` | `GivingAppService.GetPaymentStatusAsync` |
| `payfast-itn` | `PayFastItnAppService` (signature/stored verification, idempotent event insert, lifecycle transition, enqueue email) |
| `manage-subscription` | `SubscriptionAppService` |
| `guest-subscription` | `GuestSubscriptionAppService` (signed guest link) |
| `admin-finance` | `AdminFinanceAppService` (record EFT, mark handled, refunds, stats) |
| `admin-invite-staff` | `StaffInvitationAppService` |
| `admin-delete-member` | `MemberAdminAppService` |
| `captcha-pass` | `CaptchaAppService` |
| `process-email-outbox` | Background worker/job in `Jrtv.Application` (outbox claim/send/mark + maintenance) |
| `sitemap` | Next.js route handler or API endpoint generating sitemap |

## Port business rules that previously lived in SQL triggers/RPCs

- `donations` lifecycle transitions (pending→paid|failed|cancelled; failed→paid|cancelled; paid→refunded only).
- Receipt numbers assigned on becoming paid (`JRTV-<year>-<000001>` sequence).
- `payment_events` unique `(provider, event_id)` for webhook idempotency; move `token`/`signature` into a service-only secret store.
- Event registration capacity/waitlist/duplicate/verified-owner conflict/silent duplicate handling.
- Newsletter double opt-in, token hashing, 48h expiry, single use, 10-minute reissue limit, unsubscribe semantics.
- Submission guard rate limits + captcha pass verification per form.
- `site_content` URL validation (https-only for image/logo/`*_url` and social fields; reject script URLs).
- Testimony moderation constraints (can clear but not attach moderator-uploaded image/video; public image must be author-owned).
- Profile protected-column rules and self-stamped privacy consent.
- Audit logging (column names only, no values; safe summary labels).
- Soul/security rules: prayer text never in emails/payloads; confidential prayer visible only to leadership.

## Parity checklist

- [ ] Public routes: `/`, `/about`, `/founder`, `/contact`, `/privacy`, `/terms`, `/donation-policy`, `/newsletter/*`
- [ ] Media: `/watch`, `/watch/:slug`, search/category pagination, saved videos
- [ ] Community: `/events`, `/events/:slug`, registration + waitlist, `/prayer`, `/testimonies`, `/testimonies/share`
- [ ] Giving: `/partner`, `/give`, `/give/return`, `/give/cancelled`, `/give/manage`, My giving, recurring cancel
- [ ] Member: `/membership`, `/join`, `/login`, password reset/confirm, dashboard, profile, settings, announcements, resources
- [ ] Admin: dashboard, content, media, events, announcements, resources, members, roles, newsletter, updates, contact, partners, donations, recurring, refunds, payment events, giving settings
- [ ] Auth: sign-up, email verification, login, password reset, invitation acceptance, account deletion request/cancel
- [ ] Email templates parity + outbox retry/backoff/cancellation
- [ ] PayFast sandbox/mock parity + ITN signature verification + replay handling
- [ ] Security headers (CSP, HSTS, frame-ancestors, nosniff, referrer policy)
- [ ] Accessibility (labels, focus, keyboard, 44px touch targets, contrast) and mobile 375px

## Test strategy

- Unit tests for pure logic (role rules, payment lifecycle, newsletter tokens, event registration rules, formatters).
- Integration tests against PostgreSQL with EF Core (Testcontainers or scripted local DB).
- API authorization matrix tests mirroring `supabase/tests/sql/04_staff_matrix.sql`.
- PayFast signature/ITN tests ported from `supabase/functions/_shared/payments/*.test.ts`.
- Playwright e2e parity against the new stack before cutover.

## Open decisions

- Hosting target for Next.js and ASP.NET Core (and where object storage lives).
- Multi-tenancy: ABP supports it, but the ministry is currently single-tenant; keep tenant features off unless needed.
- Whether ABP's built-in OpenIddict Account UI is exposed or auth pages remain fully in Next.js (recommended: API endpoints from AuthServer, UI in Next.js).
- Redirect strategy from old URL paths (React Router paths match Next.js paths today; verify `/watch/:slug` and `/events/:slug` SSR caching).
