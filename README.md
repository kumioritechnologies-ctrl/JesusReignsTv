# Jesus Reigns TV

Full-stack ministry platform: website, media library, community forms, membership, giving and administration.

## Stack

- **Frontend** — `frontend/`: Next.js 16 (App Router) + React 19 + redux Toolkit (client/session state) + TanStack Query (server state) + Tailwind CSS.
- **Backend** — `backend/`: ASP.NET Core on ABP Framework 10.7.1 (.NET 10), EF Core + PostgreSQL, OpenIddict auth server (Authorization Code + PKCE, refresh-token rotation).
- **Integrations**: PayFast (with a local mock gateway), Resend email outbox worker, local file storage abstraction.

## Quick start

### 1. Database

```bash
cd backend
docker compose up -d   # PostgreSQL on host port 5433 (avoids conflicting with a local PostgreSQL on 5432)
```

### 2. Backend (API + AuthServer)

```powershell
cd backend
dotnet restore JrTv.slnx
dotnet build JrTv.slnx

# apply migrations and seed roles, permissions, OpenIddict client and dev admin
dotnet run --project src/JrTv.DbMigrator

# terminal 1
dotnet run --project src/JrTv.AuthServer      # http://127.0.0.1:5001

# terminal 2
dotnet run --project src/JrTv.HttpApi.Host    # http://127.0.0.1:5000 (Swagger at /swagger)
```

Dev staff account seeded by `JrTv.DbMigrator` (`backend/src/JrTv.DbMigrator/appsettings.json`):
`admin@jrtv.local` / `Admin123!` (role `SuperAdmin`).

### 3. Frontend

```powershell
cd frontend
copy .env.example .env.local
npm install
npm run dev                                   # http://127.0.0.1:3000
```

### Checks

```powershell
cd frontend; npm run typecheck; npm run lint; npm run build; npm run e2e
cd backend; dotnet build JrTv.slnx; dotnet test test/JrTv.Tests/JrTv.Tests.csproj
```

## Structure

```
frontend/
  src/
    app/            App Router routes (public, media, community, giving, auth, member, admin)
    features/       domain UI: site, media, community, giving, member, admin
    components/     shared UI kit and layouts
    state/          ALL data and API handling:
      api/          typed HTTP client, DTO types, endpoint functions
      queries/      TanStack Query hooks per feature
      slices/       Redux Toolkit slices (auth session, toasts)
      auth/         OpenIddict OIDC Authorization Code + PKCE helpers
      store.ts, providers.tsx, hooks.ts
    lib/            formatting, labels, hooks
backend/
  src/
    JrTv.Domain.Shared/          enums, roles, permission catalog
    JrTv.Domain/                 entities, permission provider, seeders
    JrTv.Application.Contracts/  DTOs
    JrTv.Application/            services: content, media, community, giving, people, payments logic, email worker, storage
    JrTv.EntityFrameworkCore/    DbContext, entity mappings, EF Core migration
    JrTv.HttpApi/                explicit API controllers
    JrTv.HttpApi.Host/           public API host + hosted email worker
    JrTv.AuthServer/             OpenIddict AuthServer
    JrTv.DbMigrator/             migrations + data seeding
  test/JrTv.Tests/               xUnit tests (PayFast logic, tokens, validation, role matrix)
docs/                            product docs and migration ADR/plan
```

## Environment notes

- `PayFast:Mode=mock` (default) uses the built-in mock gateway at `/mock-payfast/eng/process`: checkout forms redirect back to the return page and an ITN is applied server-side, so the full giving flow can be tested locally without PayFast credentials. Sandbox/live require merchant credentials in `appsettings.json`/environment.
- Emails are written to `email_outbox` and drained by the background worker; without `Email:ResendApiKey` they are logged (dev mode) rather than sent.
- Uploaded files are stored under `backend/src/JrTv.HttpApi.Host/App_Data/storage` through `IFileStorage`.
- Authentication is OpenIddict Authorization Code + PKCE (`jrtv-web` public client), short-lived access tokens (15 min), refresh token rotation (14 days). Member registration is at `/join`; sign-in redirects to the AuthServer login page.

