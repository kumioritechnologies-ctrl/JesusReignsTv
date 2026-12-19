# Jesus Reigns TV

The website and back office of the Jesus Reigns TV ministry. In one application it is:

- a **media platform**: ministry videos hosted on YouTube, organised by category, with search and saved videos;
- a **community portal**: events with on-site registration, prayer requests, testimonies, a newsletter sign-up and a contact form;
- a **free membership** system: accounts, a member dashboard, announcements and member resources;
- a **giving and partnership** platform: once-off, monthly and annual gifts by card through PayFast, plus bank transfers recorded by finance;
- an **administration panel** for ministry staff, where each staff role sees only the areas it looks after.

It handles real donations and private prayer requests, so security and privacy are designed in at the database level (see
"How access is protected" below).

Other documents:

| Document | For | What it covers |
|---|---|---|
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | whoever puts the site live | step-by-step go-live, every setting and secret, PayFast go-live, backups, pre-launch checklist |
| [docs/ADMIN-GUIDE.md](docs/ADMIN-GUIDE.md) | ministry staff | how to do each admin task, per role |
| [docs/KNOWN-LIMITATIONS.md](docs/KNOWN-LIMITATIONS.md) | owner and developers | what is not built, not verified, or needs a decision |
| [docs/SCHEMA.md](docs/SCHEMA.md) | developers | the database contract: tables, roles, row-level security, RPC functions |
| [docs/PAYMENTS.md](docs/PAYMENTS.md) | developers | payment edge functions, PayFast, the mock gateway |
| [docs/EMAILS.md](docs/EMAILS.md) | developers | the email outbox, templates, providers and scheduling |
| [docs/SECURITY.md](docs/SECURITY.md) | developers / hosting | audit findings and production security settings |
| [docs/CONVENTIONS.md](docs/CONVENTIONS.md) | developers | code, design and copy rules |
| [dev/README.md](dev/README.md) | developers | the local Supabase-compatible stack |
| [e2e/README.md](e2e/README.md) | developers | the Playwright end-to-end tests and their helpers |
| [docs/build-spec.md](docs/build-spec.md) | everyone | the original product brief |

---

## Stack

In plain words first, then the names:

- **The website** is a single-page application: the browser downloads it once and then draws each page itself.
  Built with **Vite** (build tool) + **React 18** + **TypeScript** (strict) + **Tailwind CSS 3** (styling) + **React Router 6**
  (pages and URLs) + **TanStack Query 5** (loading data) + **react-hook-form** and **zod 4** (forms and validation).
- **The back end** is **Supabase**, a hosted service that provides:
  - a **Postgres** database. Every table has **RLS** (row-level security): rules inside the database that decide which rows each
    visitor, member or staff role may read or change. The browser only ever holds the public "anon" key, so these rules are what
    actually protect the data.
  - **Auth** (sign-up, sign-in, email confirmation, password reset), **Storage** (uploaded images and files), and
  - **Edge functions**: small server programs written in TypeScript for **Deno**, used for everything that needs a secret
    (payments, sending email, privileged admin actions).
- **Payments**: **PayFast** (South African card gateway) via its hosted payment page. No card data touches this system.
  Locally a mock gateway stands in for PayFast (`PAYFAST_MODE=mock`).
- **Email**: an outbox table in the database, drained every minute by the `process-email-outbox` function, which sends through
  **Resend** (an email-sending service) or any **SMTP** server. Supabase Auth sends its own emails (confirm, reset) using the
  templates in `supabase/templates/`.
- **Tests**: **Vitest** (unit tests of the website code), a SQL test suite for the database rules, **Deno test** (edge functions)
  and **Playwright** 1.63.0 (end-to-end tests in a real browser).

## Folder map

```
.
├── src/                      the website (React)
│   ├── app/                  route table (routes.tsx: every URL), app shell, error handling
│   ├── components/           shared UI kit (ui/), page layout (layout/), video components (media/), admin kit (admin/)
│   ├── features/             one folder per product area; each has its pages, queries and tests
│   │   ├── site/             home, about, founder, contact, legal pages, newsletter confirm and unsubscribe
│   │   ├── media/            Watch page, video pages, saved videos
│   │   ├── community/        events, prayer requests, testimonies
│   │   ├── giving/           Partner and Give pages, payment return pages, My giving
│   │   ├── member/           join, sign in, password reset, member dashboard, settings
│   │   └── admin/            the administration panel (core/ = content, members, roles…; ops/ = media, events, prayer, finance…)
│   ├── lib/                  Supabase client, auth and role guards, editable-content registry, helpers
│   ├── integrations/supabase/types.ts   database types, generated from the migrations
│   ├── styles/               global CSS
│   └── test/                 cross-cutting unit tests (security config, accessibility rules, sitemap)
├── supabase/
│   ├── migrations/           the database schema, row-level security and functions, in order (source of truth)
│   ├── seed.sql              reference data and clearly marked [Placeholder] content
│   ├── functions/            edge functions (one folder each) and _shared/ code
│   ├── templates/            Supabase Auth email templates (confirm, reset, magic link, email change)
│   ├── tests/                database test suite (run.sh + sql/)
│   └── config.toml           which functions skip the Supabase login check (verify_jwt = false)
├── dev/                      the local Supabase-compatible stack (no Docker): start/stop/reset scripts
├── e2e/                      Playwright end-to-end tests and helpers
├── scripts/generate-sitemap.mjs   writes public/sitemap.xml and the Sitemap line in robots.txt
├── public/                   static files copied as-is into the build (icons, robots.txt, _headers security headers)
├── docs/                     documentation (see the table above)
├── index.html, vite.config.ts, tailwind.config.ts, tsconfig*.json, eslint.config.js, playwright.config.ts
└── package.json
```

Generated or local-only (ignored by git): `node_modules/`, `dist/` (the build), `.local/` (local stack binaries, database, logs),
`.env.local`, `dev/.env.local-stack`, `dev/functions.env`, `test-results/`.

## How access is protected (short version)

- Staff roles live in the `user_roles` table: `super_admin`, `ministry_admin`, `media_manager`, `events_manager`,
  `prayer_team`, `finance_manager`. One person can hold several. Only a super administrator can grant or remove roles.
- The database decides who may read or write each row (docs/SCHEMA.md §2–§3). Hiding a screen in the admin panel is only
  cosmetic.
- Payment records are written only by edge functions using the server-only service-role key; nobody, staff included, can edit
  them from a browser. A donation is marked paid only by a verified PayFast notification, or when finance records a bank
  transfer.
- Prayer requests are never public; confidential ones are visible only to ministry and super administrators.

---

## Local setup from a fresh clone

The local stack runs real Supabase components (Postgres 16, GoTrue auth, PostgREST, Deno for functions, Mailpit for email) as
native programs, without Docker. It was built for, and has only been run on, **Linux as root**.

### What you need installed first

| Tool | Why |
|---|---|
| Linux, run everything as `root` | Postgres is started as the `postgres` OS user through `runuser` |
| PostgreSQL 16 server binaries at `/usr/lib/postgresql/16/bin`, and a `postgres` OS user | the scripts look there (e.g. Debian/Ubuntu package `postgresql-16`) |
| Node.js 22 and npm | the website, the local gateway and the tests (built and tested with Node 22.23.5, npm 10.9.9) |
| `curl`, `jq`, `tar`, `xz`, `unzip` | downloading and unpacking binaries, `dev/create-user.sh` |
| Python 3 (optional) | the database test suite's "types are up to date" check |
| Internet access to GitHub releases, npm and jsr | first run only: binaries and Deno packages |

### Steps

```bash
git clone <repository-url> jesus-reigns-tv
cd jesus-reigns-tv

# 1. Download the pinned local-stack binaries (PostgREST, GoTrue, Mailpit, Deno) into .local/bin.
#    Versions are in dev/versions.env. Safe to re-run: binaries already present are skipped.
dev/fetch-bins.sh

# 2. Create dev/functions.env (git-ignored): the edge-function settings for local development.
#    The local stack does NOT create this file. See "dev/functions.env" below for the content.

# 3. Start the local stack. The first run creates the database, applies supabase/migrations/* and
#    supabase/seed.sql, generates local keys, and writes VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY into .env.local.
dev/up.sh
dev/status.sh          # every line should say "up"; exit code 0 = healthy

# 4. Install the website's packages and start the development server.
npm install
npm run dev            # http://127.0.0.1:5173

# 5. Create yourself a staff account (already email-confirmed) and sign in at http://127.0.0.1:5173/login
dev/create-user.sh you@example.test 'a-long-password' super_admin
```

Read every local email (confirmations, receipts…) at **http://127.0.0.1:54324** (Mailpit), or with
`dev/mail.sh <address>`. App emails (not Auth emails) only leave the outbox when the email worker runs; locally there is no
scheduler, so run it by hand:

```bash
curl -s -X POST -H "x-cron-secret: $(grep ^CRON_SECRET= dev/functions.env | cut -d= -f2)" \
  http://127.0.0.1:54321/functions/v1/process-email-outbox
```

Other stack commands (`dev/down.sh`, `dev/reset-db.sh`, `dev/migrate.sh`, `node dev/smoke.mjs`) and ports are explained in
[dev/README.md](dev/README.md). `dev/reset-db.sh` wipes the database: never run it on a stack other people are using.

### `dev/functions.env`

Edge functions read `supabase/functions/.env` and then `dev/functions.env` (later wins). Both are git-ignored. A working local
file looks like this (the secret values are yours to choose; `CRON_SECRET` must be at least 32 characters, e.g.
`openssl rand -hex 32`):

```dotenv
# Lets Deno load npm: packages (nodemailer) from its own cache, as hosted Supabase does (docs/EMAILS.md §6).
DENO_NO_PACKAGE_JSON=1
# Email: send everything to Mailpit
EMAIL_PROVIDER=smtp
SMTP_HOST=127.0.0.1
SMTP_PORT=54325
SMTP_TLS=none
EMAIL_FROM=Jesus Reigns TV <no-reply@jesusreigns.local>
EMAIL_REPLY_TO=Jesus Reigns TV <hello@jesusreigns.local>
SITE_URL=http://127.0.0.1:5173
CRON_SECRET=<at least 32 random characters>
# Payments: the local mock gateway (never use mock in production)
PAYMENT_PROVIDER=payfast
PAYFAST_MODE=mock
PAYFAST_MERCHANT_ID=10000999
PAYFAST_MERCHANT_KEY=<any value>
PAYFAST_PASSPHRASE=<any value>
PAYMENTS_SITE_URL=http://127.0.0.1:5173
```

Changes to this file are picked up on the next function request (no restart needed). The full list of settings is in
`supabase/functions/.env.example`.

### Website environment (`.env.local`)

`dev/up.sh` writes `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` into `.env.local` for you. `.env.example` lists the three
browser variables (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_SITE_URL`). Anything starting with `VITE_` is published
inside the website, so only public values may go there: never the service-role key or any payment or email secret.

---

## npm scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server on http://127.0.0.1:5173 with instant reload. |
| `npm run build` | Type-checks (`tsc -b`) then builds the production site into `dist/`. |
| `npm run preview` | Serves the built `dist/` on http://127.0.0.1:4173 (run `npm run build` first). |
| `npm run typecheck` | Type-checks the website, the configs, `e2e/` and `scripts/` without building. |
| `npm run lint` | ESLint over the whole repository. |
| `npm test` | Unit tests (Vitest, in a simulated browser). |
| `npm run e2e` | End-to-end tests (Playwright) against the running dev server and local stack. |
| `npm run sitemap` | Writes `public/sitemap.xml` and the `Sitemap:` line in `public/robots.txt` (needs `SITE_URL`; see DEPLOYMENT.md). |

Note: at the time of writing `npm run typecheck`, `npm run build` and `npm run lint` fail on files that were being edited
(see docs/KNOWN-LIMITATIONS.md, "Repository state at handover").

## Running the tests

There are four test suites. None of them needs real PayFast, YouTube or a real email provider.

### 1. Unit tests (website code)

```bash
npm test
```

46 files / 379 tests at handover, all passing. Test files sit next to the code as `*.test.ts(x)`.

### 2. Database tests (schema, row-level security, triggers)

```bash
supabase/tests/run.sh
```

Starts its **own throwaway Postgres 16 on port 54329** (it refuses to touch the dev database on 54322), applies every
migration (once without and once with a storage schema), runs `seed.sql` twice to prove it is idempotent, runs
`supabase/tests/sql/0*.sql` (each impersonates visitors, members and every staff role) and checks that
`src/integrations/supabase/types.ts` matches the schema. At handover: 660 assertions, all passed.

It keeps its data in `PG_DATA`; the default in the script is a machine-specific temporary path, so on a new machine set your
own: `PG_DATA=/tmp/jrtv-pgtest/data supabase/tests/run.sh`. After a schema change, regenerate the types with
`KEEP_RUNNING=1 supabase/tests/run.sh && python3 supabase/tests/gen_types.py --write` (docs/SCHEMA.md §12).

### 3. Edge-function tests (Deno)

```bash
cd supabase/functions
DENO_NO_PACKAGE_JSON=1 DENO_DIR=../../.local/deno-cache ../../.local/bin/deno test -A _shared/ process-email-outbox/ admin-invite-staff/ sitemap/ captcha-pass/
DENO_NO_PACKAGE_JSON=1 DENO_DIR=../../.local/deno-cache ../../.local/bin/deno check */index.ts
```

At handover: 104 tests passed and every function type-checked. (`DENO_DIR` reuses the package cache the local stack already
downloaded.)

### 4. End-to-end tests (Playwright, real browser)

Needs the local stack (`dev/status.sh` healthy) and the dev server (`npm run dev`) already running; the suite never starts
or stops them.

```bash
npm run e2e                                            # everything: desktop + @mobile tests at 375 px
npx playwright test e2e/smoke.spec.ts --trace off      # one file
```

Use the installed Playwright browsers; do not install others. Rules and helpers are in [e2e/README.md](e2e/README.md).
At handover `e2e/smoke.spec.ts` (desktop) passed 47/47; the other spec files were still being written by other engineers and
were not run for this handover.

Quick health check of the whole local stack: `node dev/smoke.mjs` (sign-up, confirmation email, RLS, functions, storage,
password reset; cleans up after itself).

---

## Where content is edited

Almost everything a visitor reads is edited in the admin panel (`/admin`), not in code. See
[docs/ADMIN-GUIDE.md](docs/ADMIN-GUIDE.md) for the steps.

| Content | Where it is edited | Where it is stored |
|---|---|---|
| Homepage text, About, Founder biography, contact details, social links, logo, legal pages | Admin → **Website content** | `site_content` table; the list of editable sections and their default text is `src/lib/content/registry.ts` |
| Videos (by YouTube link) and video categories | Admin → **Media library** | `videos`, `video_categories` |
| Events and registrations | Admin → **Events** | `events`, `event_registrations` |
| Announcements and member downloads | Admin → **Announcements**, **Member resources** | `announcements`, `member_resources` (+ private storage bucket) |
| Partnership categories, projects, suggested amounts | Admin → **Giving settings** | `partnership_categories`, `projects`, `giving_options` |
| Bank (EFT) details on the Give page | Admin → **Giving settings → Bank details** | `site_content` key `giving.eft_details` |
| Transactional email wording | code: `supabase/functions/_shared/email/templates.ts` | redeploy `process-email-outbox` |
| Auth email wording (confirm, reset…) | code: `supabase/templates/*.html`, then paste into the Supabase dashboard | Supabase Auth settings |
| Favicons, social preview image, robots.txt, security headers | code: `public/` | rebuild and redeploy the website |
| Default page title / description / preview tags | code: `src/lib/seoDefaults.ts` | rebuild |

Default text that still needs the ministry's real wording starts with `[Placeholder]`, and the Website content screen marks those
sections "still has placeholder text".

## Deploying

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).
