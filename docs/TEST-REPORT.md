# Test Report — End-to-end and browser testing

Date: 2026-12-28
Tested against: Next.js frontend (`http://127.0.0.1:3000`), ASP.NET Core API (`http://127.0.0.1:5000`),
OpenIddict AuthServer (`http://127.0.0.1:5001`), PostgreSQL 16 (Docker, host port 5433).

## Test accounts used

| Account | Password | Role |
|---|---|---|
| `admin@jrtv.local` | `Admin123!` | `SuperAdmin` (seeded by `JrTv.DbMigrator`) |
| `media+1240071696@example.test` | `MediaPass123!` | `MediaManager` (invited through the admin panel) |
| `reset+895770536@example.test` | `Member123!` → `NewMember123!` | Member (registration + password reset) |
| Browser-created members/guests | `Member123!` | Members/guests (join, forms, giving) |

## How testing was run

- **Browser automation (Playwright MCP)**: interactive browser sessions against the running app, including login,
  role checks, every admin section, public forms, giving checkout, newsletter confirmation, password reset, and
  staff invitation acceptance.
- **Playwright end-to-end suite** (`frontend/e2e/`): 11 tests, run with `npm run e2e` — all 11 passed.
- **Backend unit tests** (`backend/test/JrTv.Tests`): 17 tests — all passed.
- **Build gates**: `npm run typecheck`, `npm run lint`, `npm run build`; `dotnet build JrTv.slnx`.

## Issues found during testing and fixed

| # | Issue found | Fix |
|---|---|---|
| 1 | Host PostgreSQL 18 service occupied port 5432, so the app connected to the wrong database and failed with `28P01 password authentication failed`. | Moved the Docker PostgreSQL host port to `5433` in `backend/docker-compose.yml`, all backend `appsettings.json` files, the EF design-time factory and docs. |
| 2 | `JrTv.DbMigrator` failed with `The ConnectionString property has not been initialized`. | `Program.cs` now loads `appsettings.json` + environment variables via `ConfigurationBuilder` and calls `ReplaceConfiguration`; the DbMigrator module configures `AbpDbConnectionOptions` and the file is copied to output. |
| 3 | Migrator failed seeding ABP Identity with `Cannot write DateTime with Kind=Local to PostgreSQL type 'timestamp with time zone'`. | Configured `AbpClockOptions.Kind = DateTimeKind.Utc` in `JrTvDomainModule`. |
| 4 | OpenIddict rejected all HTTP requests (`This server only accepts HTTPS requests`) while local apps use HTTP. | AuthServer enables `UseAspNetCore().DisableTransportSecurityRequirement()` in Development. |
| 5 | API returned 403 for valid access tokens: ABP `CurrentUser.Id` was null because `MapInboundClaims=false` left `sub` unmapped. | Removed `MapInboundClaims=false` in the API host JWT bearer configuration. |
| 6 | Browser login failed with CORS error (`No Access-Control-Allow-Origin` on `/connect/token`). | Added CORS policy to the AuthServer for the frontend origins. |
| 7 | Login was a redirect to the AuthServer Account UI, which returned `500 No theme registered`, and forgot-password pointed to that broken UI. | Implemented the single Next.js `/login` page using OpenIddict credentials flow (client/server allowed), role-based landing (`/admin` for staff, `/member` otherwise), local sign-out, and self-service `/forgot-password` + `/reset-password` backed by Identity token reset + email outbox. |
| 8 | Staff invitations added the ABP Identity role but not `user_roles` (`UserStaffRole`), so invited `media_manager` landed on `/member` with no admin access. | `InviteStaffAsync` now also writes `UserStaffRole` (with `granted_by`); verified media manager lands on `/admin`, sees only Dashboard + Media library, and direct `/admin/donations` shows an access-denied screen. |
| 9 | Direct navigation to an admin section outside a role's capability still rendered the section UI (API denied data, but UX was poor). | Added section→area authorization guard in `AdminSection` showing "You do not have access to this section". |
| 10 | Nested `<main>` elements on admin pages (root layout main + AdminShell main). | `AdminShell` now uses a `<div>` for content; verified admin headings and axe-friendly structure. |
| 11 | Hint text inside `<label>` became part of the accessible name (e.g. textbox `"Testimony At least 20 characters"`), causing label ambiguity. | `Field` renders hint/error outside the `<label>` (label wraps only label + control). |
| 12 | Mojibake characters (`Â·`, `â€”`, `ï¿½`) in UI text after PowerShell edits and UTF-8 BOM in `package.json` broke `next build`. | Normalized frontend source to ASCII, stripped BOMs; verified build and UI copy. |
| 13 | Admin dashboard labels rendered as `TotalMembers`, `NewMembers` etc. | Improved `humanize()` to split camelCase before applying spaces/capitalization. |
| 14 | Admin content editor opened with a blank/default JSON body instead of existing content. | Editor now preloads the selected/first key's JSON on load; save verified. |
| 15 | Admin events had no way to inspect registrations. | Added Registrations panel per event with list + cancel registration; verified with live registration. |
| 16 | Seeded admin showed empty display name in the admin shell. | `/api/people/me` falls back to account email when profile names are empty. |
| 17 | Password-reset email was queued with a 5-minute delay. | Enqueued immediately. |
| 18 | Missing favicon caused 404 console noise. | Added `public/favicon.svg` and metadata icon link. |
| 19 | No security headers on the new Next.js app. | Added CSP (self + API/AuthServer + YouTube frames + PayFast form-action), HSTS, X-Frame-Options DENY, nosniff, Referrer-Policy and Permissions-Policy in `next.config.ts`. |
| 20 | Playwright test runner in this environment expected a newer browser build than installed. | Config auto-detects installed Chromium or `PLAYWRIGHT_CHROMIUM_EXECUTABLE` env override. |

## Verified scenarios

- **Public**: home content (seeded hero, announcement, video, event), contact, prayer request, testimony submission,
  event registration (stored in DB, confirmation email queued), newsletter double opt-in (confirm link consumed
  successfully), mock PayFast giving checkout → return page Paid with receipt `JRTV-2026-000002`.
- **Auth & roles**: registration via `/join`, member sign-in → `/member`, no Admin link, `/admin` blocked; admin
  sign-in → `/admin`; media manager invitation acceptance + restricted admin navigator + blocked direct finance URL;
  sign-out returns to home; password reset link → new password works.
- **Admin**: all 18 admin sections load; site content loads + saves; prayer requests visible; testimony approval
  publishes to public testimonies; event registrations panel shows registrants; newsletter subscribers list shows
  confirmed subscriber; invitations list/creation.

## Remaining known limitations / notes

- **AuthServer interactive Razor pages** (`/Account/Login` etc.) still require a UI theme package. They are no longer
  linked or required because the single Next.js login/forgot/reset pages handle sign-in; the OIDC Authorization Code +
  PKCE callback route remains available for clients that authenticate against the AuthServer UI once a theme
  (e.g. `Volo.Abp.AspNetCore.Mvc.UI.Theme.Basic`) is added.
- **Abuse protection**: CAPTCHA pass issuing/consumption is wired when a `submission_limits` row has
  `require_captcha = true`, but per-form rate-limit windows/default seed rows from the old Supabase migrations are not
  yet ported into an application guard.
- **Email templates** in the new outbox worker are simplified plain HTML/text; the original branded template set has not
  been reproduced 1:1.
- **PayFast live/sandbox**: signature, ITN, plan, guest-token and mock gateway are implemented and unit-tested; live
  PayFast cancel/refund calls were not exercised against PayFast sandbox from this environment. Refund processing marks
  the refund/donation locally (no live gateway refund call yet).
- **Admin UI depth**: several admin screens are working minimal versions (create/delete for videos/categories; create
  for announcements/resources/events/updates; edit limited to status/notes/moderation). Full edit dialogs, CSV exports,
  upload widgets (storage API exists) and report charts from the Vite app remain to be ported.
- **Data migration**: existing Supabase data was not imported; this stack was tested with seeded and newly created data.
