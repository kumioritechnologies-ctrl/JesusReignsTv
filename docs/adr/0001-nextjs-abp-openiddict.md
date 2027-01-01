# ADR 0001 — Migrate to Next.js (App Router) + Redux + TanStack Query and ASP.NET Core (ABP Framework) + OpenIddict

- **Status:** Accepted
- **Date:** 2026-12-28
- **Owners:** Integrator / architecture
- **Supersedes:** the implicit Vite + React 18 SPA / Supabase platform decision recorded in `docs/CONVENTIONS.md`

## Context

Jesus Reigns TV currently runs as:

- **Frontend:** a Vite + React 18 + TypeScript SPA (`src/`), with React Router 6, TanStack Query 5, react-hook-form, zod 4 and Tailwind CSS 3.
- **Backend:** Supabase — Postgres 16 with row-level security (RLS), Supabase Auth (GoTrue), Storage, and Deno edge functions (`supabase/functions/`).
- **Integrations:** PayFast for card giving, Resend (or SMTP) for transactional email.

The product handles real donations and private prayer requests. Staff access is modelled by six roles in `public.user_roles` (`super_admin`, `ministry_admin`, `media_manager`, `events_manager`, `prayer_team`, `finance_manager`), with multi-role assignment and a capability matrix implemented as `SECURITY DEFINER` SQL helpers (`docs/SCHEMA.md` §2).

## Decision

Move to a two-application target stack, built incrementally alongside the current app:

1. **Frontend:** Next.js (App Router) + **Redux Toolkit** (client/UI session state) + **TanStack Query** (server state), TypeScript strict.
2. **Backend:** **ASP.NET Core on ABP Framework** with a layered solution (Domain, Application.Contracts, Application, EntityFrameworkCore, HttpApi, HttpApi.Host, AuthServer), **EF Core** against PostgreSQL, and **OpenIddict** for authentication/authorization (Authorization Code + PKCE, short-lived access tokens, refresh-token rotation).

## Why we are changing

### 1. Vendor lock-in

Supabase couples auth, storage, database and edge functions into one hosted service. Today the app depends on Supabase-specific APIs everywhere: RLS policies and RPC calls in SQL, `supabase-js` in the browser, Deno edge functions, `auth.users` triggers. Moving piecemeal is painful and grows harder as more code depends on those APIs. Owning the backend removes the single-vendor coupling.

### 2. Auth model does not fit our role complexity

The six staff roles with multi-role assignment are enforced by RLS at the database level. That is secure, but:

- hard to test and debug (policy interactions, `SECURITY DEFINER` helpers),
- invisible to the frontend (the UI re-declares `ADMIN_AREAS` in `src/lib/auth/roles.ts` and can drift),
- difficult to express beyond row predicates (workflows, transitions, elevated operations).

OpenIddict + ABP authorization policies move role and permission logic into typed, testable C# code with standard JWT claims and ABP's permission system.

### 3. Security posture for sensitive data

We handle real donations and private prayer requests. OpenIddict supports Authorization Code + PKCE, short-lived access tokens and refresh-token rotation — standard SPA best practices. Supabase's anon-key model relies entirely on RLS being correct; a single misconfigured policy exposes data. Application-layer authorization backed by explicit policies, plus least-privilege database roles, is easier to audit and regression-test.

### 4. Team and ecosystem

ABP provides an opinionated, mature layered architecture (Domain, Application, Infrastructure, HTTP API) with built-in auditing, permission management and multi-tenancy readiness. Next.js gives SSR/SEO for public media pages (video pages, events, testimonies), which the SPA cannot do well.

## What we keep

- **PayFast integration logic** — ported into ABP application services (signature generation/verification, ITN handling, checkout form fields). No card data ever touches the system.
- **Resend email sending** — ported into an ABP background job/worker draining the outbox, keeping templates and retry/backoff rules.
- **Database schema** — migrated to EF Core entities/migrations while preserving table names, column semantics, enums, constraints, triggers' business rules and the money-as-integer-minor-units rule.
- **All business rules currently in edge functions** — checkout, payment status, subscription management, PayFast ITN, admin finance, staff invitations, member deletion, captcha pass, email outbox processing, sitemap, and abuse/rate limiting.

## Target architecture

### Frontend (`frontend/`)

```
frontend/
├── src/app/                    Next.js App Router route groups
│   ├── (public)/               home, about, founder, contact, legal, newsletter
│   ├── (media)/                watch, watch/[slug]
│   ├── (community)/            events, prayer, testimonies
│   ├── (giving)/               partner, give, return, cancelled, manage
│   ├── (member)/               dashboard, profile, settings, saved, giving…
│   ├── (auth)/                 join, login, forgot/reset password, invitation
│   └── (admin)/admin/…         administration panel
├── src/features/               same product areas as today (site, media, community, giving, member, admin)
├── src/components/             shared UI kit, layout, media, admin kit
├── src/lib/                    API client, OpenIddict/OIDC helpers, auth guards, formatters
├── src/store/                  Redux Toolkit store + slices (session/UI state)
├── src/providers/              ReduxProvider, QueryClientProvider
└── src/styles/                 design tokens/global CSS
```

- **Server state** stays in TanStack Query hooks per feature (ported from `src/features/**/queries.ts`).
- **Client/UI state** (session, toasts, filters/drafts) moves to Redux Toolkit.
- Auth uses OpenIddict OIDC with Authorization Code + PKCE; tokens are short-lived, refresh rotation enabled.

### Backend (`backend/`)

```
backend/
├── src/
│   ├── JrTv.Domain/                 entities, enums, domain services, permissions
│   ├── JrTv.Application.Contracts/  DTOs, service interfaces, permission names
│   ├── JrTv.Application/            use cases, gateway/email abstractions, validators
│   ├── JrTv.EntityFrameworkCore/    DbContext, configurations, migrations, repositories
│   ├── JrTv.HttpApi/                controllers (admin/public endpoints)
│   ├── JrTv.HttpApi.Host/           public API host (JWT bearer, Swagger)
│   └── JrTv.AuthServer/             OpenIddict server (Identity + Account + OpenIddict modules)
└── test/
    ├── JrTv.Domain.Tests/
    └── JrTv.Application.Tests/
```

## Migration plan (phased)

### Phase 0 — Freeze parity contract (this scaffold)

- Write this ADR and `docs/MIGRATION.md`.
- Scaffold `frontend/` and `backend/` without deleting the current app.
- Define the role/permission catalog in C# and mirror it in the migration plan.
- Keep the current Vite/Supabase app as the running production app until each phase is verified.

### Phase 1 — Identity, roles and permissions (OpenIddict + ABP)

- Port `auth.users`/`profiles` into ABP Identity (`IdentityUser`, `IdentityRole`) and a `MemberProfile` entity.
- Map the six staff roles to ABP roles and define permission groups (`JrtvPermissions`) matching the capability matrix:
  `Content.Manage`, `Members.Manage`, `Media.Manage`, `Events.Manage`, `Prayer.Manage`, `Prayer.ViewConfidential`,
  `Finance.Manage`, `PartnershipOffers.Manage`, `Roles.Manage`.
- Implement multi-role assignment rules (super_admin only; no self-grant; last super_admin protected).
- Configure OpenIddict AuthServer: Authorization Code + PKCE, short-lived access tokens, refresh-token rotation, password grant disabled.
- Acceptance: SPA login/logout/refresh works against AuthServer; permission checks are unit-tested; role grants are audited.

### Phase 2 — Data layer and read endpoints

- Port schema to EF Core entities/configurations preserving table/column names and enums.
- Port public reads: site content, videos/categories/search, events, public testimonies, giving options/projects/categories, announcements/resources (audience-filtered).
- Port admin reads and list/filter/export endpoints.
- Also record the Postgres RLS policies / triggers that become application-layer authorization and database constraints.
- Acceptance: schema round-trips against a restored copy; read endpoints match current responses.

### Phase 3 — Public write flows and abuse protection

- Port anonymous forms: prayer requests, testimonies, contact, newsletter subscribe/confirm/unsubscribe, event registration (capacity, waitlist, duplicate/verified-owner conflict rule), partnership offers.
- Port submission guard rules (rate limits, CAPTCHA pass) as application services/middleware.
- Queue emails through the outbox; port Resend provider and background worker with existing retry/backoff and "still wanted?" policy.
- Acceptance: parallel-run against the current app with identical outcomes and email content.

### Phase 4 — Giving and payments

- Port PayFast provider (signature, hosted checkout fields, ITN verification, stored-secret handling).
- Port checkout, payment status, subscription management, guest subscription links, admin finance (donations, refunds, payment events redaction), abandoned checkout expiry and payment attention alerts.
- Keep golden rules: money in minor units, donation paid only by verified ITN or finance-recorded EFT, idempotent webhook (`provider, event_id` unique), no client write access to payment records.
- Acceptance: sandbox/mock PayFast tests and ITN replay/idempotency tests pass; finance reports match.

### Phase 5 — Frontend cutover and SEO

- Port layout/design system to Next.js App Router; move public routes to SSR/ISR where SEO matters (videos, events, testimonies, static pages).
- Replace Supabase hooks with typed API client + TanStack Query; move session/UI state into Redux Toolkit.
- Port admin panel route groups with permission-based navigation from `/api/auth/me` (or OIDC claims).
- Port storage to a self-hosted/object-storage abstraction (avatars, public media, testimony images, member resources).
- Acceptance: route-by-route parity checklist complete; Lighthouse/accessibility/smoke e2e pass.

### Phase 6 — Data migration and decommission

- Export existing data (auth users, profiles, roles, content, donations, subscriptions, outbox, audit) and import into the new schema.
- Reconcile counts and totals; replay open business states (pending refunds, cancel-requested subscriptions, pending invitations).
- Keep Supabase read-only for a rollback window, then decommission.

## Files and mappings

| Current | Target | Notes |
|---|---|---|
| `src/features/**` | `frontend/src/features/**` | Same product boundaries; pages become App Router routes |
| `src/components/**` | `frontend/src/components/**` | Shared UI kit ported |
| `src/lib/supabase.ts`, `queries.ts` | `frontend/src/lib/api/**` + feature query hooks | REST/HTTP API instead of `supabase-js` |
| `src/lib/auth/**` | `frontend/src/lib/auth/**` + `src/store/authSlice.ts` | OIDC PKCE; roles from token/profile |
| `supabase/migrations/**` | `backend/src/JrTv.EntityFrameworkCore/**` | EF Core entities + migrations; preserve schema names |
| `public.user_roles` + `can_*` helpers | `JrtvPermissions` + ABP permission providers | See `docs/MIGRATION.md` role mapping |
| `supabase/functions/*` | `Jrtv.Application` services + `HttpApi` controllers | Business rules ported |
| PayFast helpers | `Jrtv.Application/Giving/PayFast/*` | Signature/ITN/checkout fields |
| Email templates/worker | `Jrtv.Application/Emails/*` + background job | Resend/SMTP, outbox retry |
| Storage buckets | object storage abstraction | public-media, avatars, testimony-images, member-resources |

## Consequences

### Positive

- No single-vendor coupling; backend, data and identity are owned and testable in C#.
- Roles/permissions become typed, unit-tested and visible to the frontend.
- Standard OIDC SPA security (PKCE, short-lived tokens, refresh rotation).
- SSR/SEO for public content pages.

### Negative / costs

- Runtime split into two deploys (web + API/auth) and two toolchains (.NET + Node).
- Porting and maintaining parity with the current SQL/edge-function behavior is significant work.
- RLS protections must be re-established as application authorization; mistakes are now application bugs rather than denied queries, so tests and deny-by-default policies are critical.
- A data migration and parallel-run period are required.

## Risks and mitigations

| Risk | Mitigation |
|---|---|
| Authorization regressions after leaving RLS | Permission catalog + policy tests per endpoint; deny-by-default; audit logging; parallel run |
| Payment/security regressions | Port existing tests (PayFast signature, ITN replay, rate limits, refund rules); keep secrets out of API responses |
| Data loss during migration | Rehearse export/import, reconcile counts/totals, keep Supabase read-only rollback window |
| Scope creep | Phase gates above; current app remains production until Phase 6 |
| SEO regressions | Route parity checklist and SSR for public content before cutover |

## References

- `docs/SCHEMA.md` — database contract, roles, RLS, RPCs
- `docs/PAYMENTS.md` — PayFast edge functions and contract
- `docs/EMAILS.md` — outbox, templates, providers
- `docs/SECURITY.md` — audit findings and production settings
- `docs/CONVENTIONS.md` — UI/copy/design conventions
- `docs/MIGRATION.md` — detailed work breakdown and parity checklist
