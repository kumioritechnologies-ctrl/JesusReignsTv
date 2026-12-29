# Backend scaffold — ASP.NET Core (ABP Framework 10) + EF Core + OpenIddict

Target backend for the migration described in `../docs/adr/0001-nextjs-abp-openiddict.md` and `../docs/MIGRATION.md`.
Uses **ABP 10.7.1** on **net10.0**, PostgreSQL via Npgsql EF Core, and OpenIddict in `JrTv.AuthServer`.

## Solution layout

```
backend/
├── JrTv.slnx
├── Directory.Build.props
├── src/
│   ├── JrTv.Domain.Shared/          enums, JrtvRoles, JrtvPermissions catalog
│   ├── JrTv.Domain/                 entities, permission provider, role/permission seeder
│   ├── JrTv.Application.Contracts/  DTOs and service interfaces (profiles, staff roles)
│   ├── JrTv.Application/            ProfileAppService, StaffRoleAppService (rules ported from RLS/RPCs)
│   ├── JrTv.EntityFrameworkCore/    JrTvDbContext, entity->snake_case table mapping, design-time factory
│   ├── JrTv.HttpApi/                conventional controllers for application services
│   ├── JrTv.HttpApi.Host/           public API host (JWT bearer, Swagger)
│   └── JrTv.AuthServer/             OpenIddict auth server (Account/Identity modules)
└── test/                            (next: domain/application/authorization tests)
```

## What is already ported

- **Role catalog**: all six staff roles (`SuperAdmin`, `MinistryAdmin`, `MediaManager`, `EventsManager`, `PrayerTeam`,
  `FinanceManager`) with multi-role assignment table `user_roles`.
- **Permission catalog** (`JrtvPermissions`) mirroring `docs/SCHEMA.md` §2, with a permission definition provider and a
  seeder that creates roles and grants the capability matrix.
- **Domain entities** for every table in `docs/SCHEMA.md`: profiles, roles/invitations, media, events/registrations,
  prayer/testimonies, content/newsletter/contact, partners/giving/payments/refunds, outbox/audit/abuse protection.
- **Authorization rules started**: `StaffRoleAppService` (only `Roles.Manage`, no self-grant, last `SuperAdmin` protected),
  `ProfileAppService` (member self-service with sanitised fields and protected-column rules).
- **EF Core mapping** preserving PostgreSQL table and snake_case column names (enums stored as strings, JSONB payloads,
  composite key `video_favourites`, unique keys for slugs / provider event idempotency / outbox dedupe).
- **AuthServer** wiring with OpenIddict validation and ABP Identity/Account modules.

## Remaining next steps

1. Add `JrTv.DbMigrator` (EF migrations, `IDataSeeder` run) and configure OpenIddict clients/scopes
   (`jrtv-web` public client with Authorization Code + PKCE, refresh-token rotation, short-lived access tokens).
2. Port the remaining application services from `supabase/functions/*` per the map in `docs/MIGRATION.md`
   (checkout, PayFast ITN, subscriptions, admin finance, invitations, member deletion, CAPTCHA, email outbox worker, sitemap).
3. Port business rules that lived in SQL triggers/RPCs into domain services and EF constraints (donation lifecycle, receipt
   numbers, newsletter double opt-in tokens, event registration conflict/waitlist rules, submission guard, site-content URL
   validation, audit log column-name-only entries).
4. Add authorization-matrix integration tests mirroring `supabase/tests/sql/04_staff_matrix.sql`, plus PayFast and email
   worker unit tests.
5. Add object storage abstraction for `public-media`, `avatars`, `testimony-images`, `member-resources`.

## Commands

```powershell
dotnet restore JrTv.slnx
dotnet build JrTv.slnx
dotnet run --project src/JrTv.AuthServer       # http://127.0.0.1:5001
dotnet run --project src/JrTv.HttpApi.Host     # http://127.0.0.1:5000
```

Connection string and auth settings live in each host's `appsettings.json` (`ConnectionStrings:Default`,
`AuthServer:Authority`, `AuthServer:Audience`). The current PostgreSQL schema in `../supabase/migrations` remains the
migration source until EF Core migrations replace it in Phase 2.
