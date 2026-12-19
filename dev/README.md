# Local Supabase-compatible stack (no Docker)

This folder runs a local copy of the Supabase services this app uses. It is built from the real native binaries, so no Docker is needed. The app and the Playwright tests talk to **real** GoTrue auth, **real** PostgREST and **real** Postgres 16, so row-level security (RLS) is really enforced. The supabase-js client works against it with no code changes.

```bash
dev/up.sh            # start everything; the first run downloads binaries + creates the DB
dev/status.sh        # health of each component (exit 0 = all healthy)
dev/down.sh          # stop everything this stack started (by pid file)
dev/reset-db.sh      # wipe the DB and rebuild: baseline + supabase/migrations + seed.sql
dev/reset-db.sh --baseline   # wipe the DB, Supabase baseline only (no app migrations)
dev/migrate.sh       # apply only the migration files that have not been applied yet
dev/create-user.sh admin@example.com 'Passw0rd!' super_admin   # confirmed user (+ role)
dev/mail.sh someone@example.com [--links|--html|--json]       # latest email for an address
node dev/smoke.mjs   # end-to-end proof of the whole stack (cleans up after itself)
```

Run everything as root. Postgres itself runs as the `postgres` OS user, through `runuser`.

## What runs where

| Port  | Component | Notes |
|-------|-----------|-------|
| **54321** | **gateway** (`dev/gateway.mjs`, Node) | The "project URL". Use this as `VITE_SUPABASE_URL` / `SUPABASE_URL`. |
| 54322 | Postgres 16 | `postgresql://postgres:postgres@127.0.0.1:54322/postgres`, data in `.local/pgdata` |
| 54324 | Mailpit UI + REST API | Inbox for every email GoTrue sends: http://127.0.0.1:54324 |
| 54325 | Mailpit SMTP | GoTrue sends its mail here |
| 54331 | GoTrue (supabase/auth) | internal, reach it as `/auth/v1/*` |
| 54332 | PostgREST | internal, reach it as `/rest/v1/*` (admin/health on 54334) |
| 54333 | Edge-function router (Deno) | internal, reach it as `/functions/v1/<name>` |

Routes on the gateway (it does the job that Kong does in real Supabase):

* `/auth/v1/*` → GoTrue
* `/rest/v1/*` → PostgREST
* `/functions/v1/<name>/*` → `supabase/functions/<name>/index.ts`, run by Deno
* `/storage/v1/*` → a small storage shim built into the gateway (`dev/storage.mjs`)

The binary versions are pinned in `dev/versions.env`, and `dev/fetch-bins.sh` downloads them into `.local/bin`. Everything generated lives in `.local/`, which git ignores: binaries, the database, logs (`.local/logs/*.log`), pid files, stored files and the Deno cache.

## Keys

On the first run, `dev/gen-keys.mjs` creates a random JWT secret, plus an anon key and a service_role key signed with it (HS256, valid for 10 years). They are written to:

* `dev/.env.local-stack`: every key, including `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET` and `SUPABASE_DB_URL`. Git ignores this file.
* `/.env.local`: **only** `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Other lines in that file are left untouched. The service-role key never goes into a `VITE_` variable.

The keys survive restarts and `reset-db.sh`. To rotate them, run `node dev/gen-keys.mjs --force` and restart.

## How this maps to a real Supabase project

What `dev/sql/*.sql` sets up, in order:

1. **Roles** (`00-roles.sql`): `anon`, `authenticated`, `service_role` (BYPASSRLS), `authenticator` (login, noinherit; PostgREST connects as this role), `supabase_auth_admin` (owns the `auth` schema; GoTrue connects as this role), `supabase_storage_admin`, `supabase_admin` (superuser) and `dashboard_user`. Statement timeouts are the same as Supabase's.
2. **Database baseline** (`10-db-init.sql`):
   * Schemas: `extensions`, `auth`, `storage` and `supabase_migrations`.
   * Extensions, installed in `extensions`: `uuid-ossp`, `pgcrypto`, `citext`, `pg_trgm`, `pg_stat_statements`.
   * `search_path` is `"$user", public, extensions`.
   * Supabase's default privileges: any table, sequence or function that `postgres` creates in `public` is granted to `anon`, `authenticated` and `service_role`. RLS is what actually restricts access.
   * The `pgrst_ddl_watch` event triggers, so PostgREST reloads its schema cache by itself after any DDL.
3. **GoTrue's own migrations** (`gotrue migrate`). These create the `auth.*` tables plus `auth.uid()`, `auth.role()`, `auth.email()` and `auth.jwt()`.
4. **Auth gap-filling** (`20-post-auth.sql`): grants on `auth` to the API roles, and fallback definitions of the `auth.*()` helpers.
5. **Storage schema** (`30-storage.sql`): `storage.buckets` and `storage.objects`, with the same columns as Supabase, RLS enabled and no policies. It also adds `storage.foldername()`, `storage.filename()` and `storage.extension()`. So `insert into storage.buckets (id, name, public) ...` and `create policy ... on storage.objects` both work.
6. `supabase/migrations/*.sql`, in filename order. Each file runs in its own transaction with `ON_ERROR_STOP`, and is recorded in `supabase_migrations.schema_migrations`. Then `supabase/seed.sql` runs.

GoTrue is configured like a hosted project that has "Confirm email" switched **on**:

* Site URL: `http://127.0.0.1:5173`
* Redirect allow-list: `http://127.0.0.1:5173/**`, `http://localhost:5173/**`, plus the same two for port 4173 (`vite preview`)
* All mail goes to Mailpit.
* Email links point to `http://127.0.0.1:54321/auth/v1/verify?...`. That link redirects (303) to your `emailRedirectTo` / `redirectTo` with the session in the URL `#fragment`, or with `?code=` when the client uses PKCE.
* JWTs expire after 3600 s, and refresh-token rotation is on.
* Custom email templates: if `supabase/templates/{confirmation,recovery,invite,magic_link,email_change}.html` exists, the gateway serves it and GoTrue uses it. This works the same way as custom templates in a hosted project. Restart GoTrue after adding one. Custom subjects are **not** wired up.

### Edge functions

* Each `supabase/functions/<name>/index.ts` (it must call `Deno.serve(handler)`) runs in its own `deno run --watch` process. That process starts the first time the function is requested. Editing the code hot-reloads it, and a new function directory works without a restart. Directories whose names start with `_` (e.g. `_shared`) are never routed.
* **verify_jwt works like Supabase's default.** Every request except `OPTIONS` needs `Authorization: Bearer <JWT>` signed with the project secret. The anon key, the service key and a user's access token all pass. Without one you get 401 `Missing authorization header`; a bad one gets 401 `Invalid JWT`. To turn this off for a function (e.g. a payment webhook), add `[functions.<name>] verify_jwt = false` to `supabase/config.toml`.
* **CORS works like Supabase:** the gateway does *not* add CORS headers for functions. The function has to answer `OPTIONS` and set `Access-Control-Allow-*` on its responses itself. The router does add `Access-Control-Allow-Origin: *` to its *own* error responses (401/404/503).
* Environment: `SUPABASE_URL` (`http://127.0.0.1:54321`), `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` and `SUPABASE_DB_URL`. After those come `supabase/functions/.env` and then `dev/functions.env` (both use dotenv syntax; later files win; git ignores `dev/functions.env`). If one of these files or `config.toml` changes, the function processes restart on the next request.
* `req.url` has the path `/<name>/<rest>`, as on hosted Supabase. A global `EdgeRuntime.waitUntil()` is available.
* Imports: this machine can only reach npm and jsr, so use `npm:` / `jsr:` specifiers, e.g. `import { createClient } from "npm:@supabase/supabase-js@2"`. `https://esm.sh/...` and `https://deno.land/...` imports will fail **here**, although they work on hosted Supabase. A per-function `deno.json` is picked up, and so is `supabase/functions/import_map.json`.
* Function logs go to `.local/logs/functions.log`.
* Throwaway functions can live in `.local/functions-scratch/<name>/index.ts`, which the router also serves. The smoke test uses this folder.

### Storage shim (`dev/storage.mjs`)

Files are stored under `.local/storage/<bucket>/<path>`, and their rows live in `storage.objects`. Every request runs as the caller's role with `request.jwt.claims` set, so **your storage RLS policies are enforced**, and service_role bypasses them.

Implemented:

* upload, and update / `upsert` (`x-upsert`)
* public download for public buckets (`getPublicUrl`), with HTTP Range support so video seeking works
* RLS-checked download (`download()` and `/object/authenticated/...`)
* `createSignedUrl(s)` and fetching those signed URLs
* `remove`
* `list` (one folder level, with prefix, search, sort, limit and offset)
* the bucket `file_size_limit` and `allowed_mime_types` limits, and a 50 MB upload cap
* buckets: list, get, create, and delete (only when empty)

**Not implemented:**

* image transformations (`/render/image`, `transform:` options)
* resumable/TUS uploads
* `move` / `copy`
* signed *upload* URLs
* bucket update / empty
* the S3 protocol
* the object `info` / `exists` endpoints

Error bodies look like Supabase's but are not byte-identical.

## Known differences from hosted Supabase (read before relying on behaviour)

* **`postgres` is a superuser here.** On hosted Supabase it is not. A migration that only works as a superuser (e.g. creating event triggers, `alter ... owner` on objects owned by `supabase_*` roles, touching `auth` internals) will work locally but can fail on hosted.
* No `pg_net`, `pg_cron`, `pgsodium`/Vault, `pg_graphql`, `pgjwt`, `vector`, `postgis`, realtime, or `supabase_realtime` publication. Only the extensions listed above exist.
* **No Realtime service.** `supabase.channel(...)` subscriptions will not connect.
* No Studio dashboard. Use `psql`, and Mailpit for email.
* Rate limits are effectively switched off (10 000/h), and the minimum gap between emails is 1 s. Hosted defaults are far stricter, e.g. 2 emails per hour with the built-in mailer and 60 s between emails to the same user.
* The minimum password length is 6, which is Supabase's default. Leaked-password protection, CAPTCHA, MFA enforcement, SMS/phone auth and OAuth providers are not configured.
* JWTs are HS256 signed with a shared secret: the legacy anon/service_role keys. The newer `sb_publishable_...` / `sb_secret_...` keys and asymmetric JWT signing keys are not supported.
* The apikey check accepts only the two legacy keys. Calls to `/auth/v1/verify|callback|authorize`, public storage GETs and signed-URL storage GETs need no apikey, as on hosted Supabase.
* PostgREST exposes only the `public` schema, with `max-rows` = 1000 (same as the Supabase default).
* Edge functions: only the `Deno.serve` style is supported (not the old std `serve()` import). Each function runs as a full-permission Deno process, not inside Supabase's edge-runtime sandbox: no CPU/memory/wall-clock limits, and the filesystem is writable.
* Mailpit keeps up to 2000 messages in `.local/mailpit.db`.

## Troubleshooting

* `dev/status.sh` shows which component is down, and `.local/logs/<component>.log` says why.
* Migration errors are printed in full and also saved to `.local/logs/migration-error.log`. Fix the file, then run `dev/migrate.sh` (files that already applied are skipped) or `dev/reset-db.sh`.
* "GoTrue: Database error creating new user" / "Error confirming user" almost always means an app trigger on `auth.users` raised an error. Check `.local/logs/postgres.log`.
* Ports already in use: another copy of the stack, or another process, holds 5432x. `dev/down.sh` only stops what this stack started.
