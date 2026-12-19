# End-to-end tests (Playwright)

Real browser, real app, real local Supabase stack: GoTrue auth, PostgREST with RLS, edge functions,
Mailpit. Nothing is mocked except the payment gateway (`PAYFAST_MODE=mock`).

## 1. Start the servers (the suite never starts or stops them)

They are shared with other engineers: check before starting anything.

```bash
dev/status.sh            # exit 0 = local Supabase stack healthy (gateway :54321, Postgres :54322, Mailpit :54324)
dev/up.sh                # only if status says it is down
npm run dev              # only if nothing answers on http://127.0.0.1:5173 (Vite dev server)
```

Never run `dev/reset-db.sh` against the shared stack.

## 2. Run

```bash
npm run e2e                                         # everything: desktop project + @mobile tests at 375px
npx playwright test e2e/smoke.spec.ts --trace off   # one file
npx playwright test --project desktop -g "guards"   # one project, filtered by title
```

Do not install browsers or another Playwright version: `@playwright/test` 1.63.0 uses the browsers in
`$PLAYWRIGHT_BROWSERS_PATH`. Failure screenshots go to `test-results/` (git-ignored).

Config (`playwright.config.ts`): `testDir: e2e`, `baseURL: http://127.0.0.1:5173` (override with `E2E_BASE_URL`),
1 worker, not fully parallel, 0 retries, `list` reporter, trace off, locale `en-ZA`, time zone
`Africa/Johannesburg`. Projects:

| project | viewport | runs |
|---|---|---|
| `desktop` | 1280×800 Chromium | every test |
| `mobile` | 375×740 Chromium, `isMobile`, `hasTouch` | only tests whose title contains `@mobile` |

## 3. Rules for specs

- Import `test`/`expect` from `./support/console`, never from `@playwright/test`: that adds the console guard.
- Every test makes its own uniquely named data (`uniqueEmail('area')`, `uniqueId()` in slugs) and cleans it up
  (`deleteUser`, `Cleanup`, `deleteWhere`). Never rely on seed rows or on another spec's data.
- Assert in the database (`query`) as well as in the UI wherever state matters.
- No `test.skip` / `test.fixme`, no weakened assertions: if the app is wrong the test fails until it is fixed.
- The service-role key and the DB pool are Node-side only; never pass them into `page.evaluate`.

## 4. Helpers (`e2e/support/`)

### `env.ts` — configuration (reads `dev/.env.local-stack` and `dev/functions.env`)
```ts
PROJECT_ROOT: string        // absolute project root
APP_URL: string             // 'http://127.0.0.1:5173' (or E2E_BASE_URL)
SUPABASE_URL: string        // 'http://127.0.0.1:54321' gateway
ANON_KEY: string            // same key the browser has
SERVICE_ROLE_KEY: string    // bypasses RLS; Node-side only
DB_URL: string              // postgres superuser URL
MAILPIT_URL: string         // 'http://127.0.0.1:54324'
CRON_SECRET: string | undefined   // for process-email-outbox
AUTH_STORAGE_KEY: string    // 'sb-127-auth-token' (supabase-js localStorage key)
```

### `db.ts` — Postgres (superuser, RLS not applied)
```ts
pool: pg.Pool
query<T>(sql: string, params?: unknown[]): Promise<T[]>
queryOne<T>(sql: string, params?: unknown[]): Promise<T | undefined>
waitFor<T>(fn: () => Promise<T | null | undefined | false>, opts?: { timeoutMs?: number /*10000*/; intervalMs?: number; message?: string }): Promise<T>
deleteWhere(table: string, column: string, values: unknown[]): Promise<number>   // delete from public.<table> where <column> = any(values)
deleteOutboxFor(...emails: string[]): Promise<number>                             // email_outbox rows for these recipients
class Cleanup { add(fn: () => unknown | Promise<unknown>): void; run(): Promise<void> }  // LIFO; runs all, rethrows first error
uniqueId(): string                     // '<base36 time>-<random6>', slug-safe
uniqueEmail(area: string): string      // 'e2e+<area>-<uniqueId>@example.test'
```

### `users.ts` — accounts and sign-in
```ts
type AppRole = 'super_admin' | 'ministry_admin' | 'media_manager' | 'events_manager' | 'prayer_team' | 'finance_manager'
interface TestUser { id: string; email: string; password: string; roles: AppRole[] }

createUser(opts?: {
  email?: string; area?: string /*'user'*/; password?: string /*'Passw0rd!e2e'*/;
  role?: AppRole | AppRole[]; confirmed?: boolean /*true*/;
  firstName?: string; lastName?: string; country?: string; phone?: string;
  prefMinistryUpdates?: boolean; prefEventUpdates?: boolean; prefPartnerUpdates?: boolean;
  privacyConsent?: boolean /*true*/; metadata?: Record<string, unknown>;
}): Promise<TestUser>
deleteUser(user: { id: string; email: string }, opts?: { keepOutbox?: boolean }): Promise<void>  // idempotent
findUserId(email: string): Promise<string | undefined>
loginViaUi(page: Page, email: string, password: string, next?: string): Promise<void>   // real /login form; waits until off /login
loginViaStorage(target: Page | BrowserContext, email: string, password: string): Promise<void>  // fast; call BEFORE page.goto
getSession(email: string, password: string): Promise<{ access_token: string; refresh_token; expires_at; user; ... }>
accessToken(email: string, password: string): Promise<string>   // Bearer token for REST / edge-function calls from Node
```
- `createUser` uses the GoTrue admin API (`POST /auth/v1/admin/users`) with the profile fields as
  `user_metadata`, exactly like `/join`; the `on_auth_user_created` trigger creates `profiles`. Roles are inserted
  into `public.user_roles`. A **confirmed** user also gets a `member_welcome` row in `email_outbox` (by design).
- `confirmed: false` users cannot sign in (`getSession` throws `email_not_confirmed`); no confirmation email is
  sent for admin-created users. To test the real confirmation email, sign up through `/join`.
- `deleteUser` deletes the user's roles, its `email_outbox` rows and the auth user (profile and user-owned rows
  cascade). Removing the last `super_admin` is refused by the database: prefer other roles in tests.
- `loginViaStorage` seeds the supabase-js session into `localStorage` once per tab via `addInitScript`, so a
  later sign-out in that tab sticks. Use `loginViaUi` when the sign-in itself is under test.

### `mail.ts` — Mailpit
```ts
interface Email { ID; MessageID; From: {Name, Address}; To: {Name, Address}[]; Subject; Date; Text; HTML; headers: Record<string, string[]> /* lower-case names */ }
waitForEmail(to: string, predicate?: (m: Email) => boolean, timeoutMs?: number /*15000*/): Promise<Email>
listEmails(to: string): Promise<Array<{ ID; To; Subject; Created }>>   // newest first, exact address match
getEmail(id: string): Promise<Email>
extractLinks(m: { HTML: string; Text: string }): string[]   // hrefs, &amp; decoded, de-duplicated
findLink(m, fragment: string | RegExp): string              // first link containing/matching, else throws
purgeEmails(to: string): Promise<number>
```
GoTrue's auth emails (confirm, reset, magic link, email change) arrive directly. App emails arrive only after the
outbox worker runs (below). Plus-addresses (`e2e+x@…`) work.

### `outbox.ts` — transactional email outbox (docs/EMAILS.md)
```ts
type OutboxStatus = 'pending' | 'sending' | 'sent' | 'failed' | 'cancelled'
interface OutboxRow { id; template_key; recipient_email; recipient_name; payload; status: OutboxStatus; attempts; last_error; scheduled_at; sent_at; related_table; related_id; dedupe_key; created_at }
runEmailWorker(): Promise<{ batches; claimed; sent; retried; failed; cancelled; unrecorded; unresolved; durationMs }>
outboxRows(recipient: string, templateKey?: string): Promise<OutboxRow[]>     // oldest first
waitForOutbox(templateKey: string, recipient: string, opts?: { status?: OutboxStatus; timeoutMs?: number /*10000*/ }): Promise<OutboxRow>  // newest match
```
`runEmailWorker` POSTs `/functions/v1/process-email-outbox` with `x-cron-secret` (EMAILS.md §7 "Local"). It drains
every due row, not only yours. Typical flow: action in UI → `waitForOutbox(key, email)` → `runEmailWorker()` →
`waitForOutbox(key, email, { status: 'sent' })` → `waitForEmail(email, m => m.Subject.includes(...))`.
Note the per-recipient limits in EMAILS.md §4a (e.g. 2 prayer acknowledgements per address per 24 h): use a fresh
address per test.

### `console.ts` — `test`, `expect`, console guard (automatic)
```ts
test   // @playwright/test's test + options below + fixture `consoleGuard`
expect
test.use({ allowedConsoleErrors: RegExp[] })                       // message patterns
test.use({ allowedHttpErrors: { url: RegExp | string; status?: number }[] })
consoleGuard.allow(pattern: RegExp): void                          // inside a test
consoleGuard.allowHttp(url: RegExp | string, status?: number): void
consoleGuard.disable(): void
consoleGuard.errors: string[]
attachConsoleGuard(page: Page, allowed?: RegExp[], http?: HttpErrorRule[]): ConsoleGuard   // for extra pages/contexts you open yourself
BLOCKED_HOSTS: RegExp
```
A test fails after its body if `page` logged a `console.error` or threw an uncaught exception that is not allowed.
Always ignored: loads from blocked YouTube/Google hosts (thumbnails, embeds), `/favicon.ico`. Only the fixture
`page` is guarded; pages you create from `browser`/`context` need `attachConsoleGuard`.

### `layout.ts`
```ts
expectNoHorizontalOverflow(page: Page): Promise<void>   // document no wider than viewport; names the culprits
```

### `a11y.ts` — axe-core
```ts
expectNoSeriousA11yViolations(page: Page, opts?: { include?: string[]; exclude?: string[]; disableRules?: string[] }): Promise<void>
```
WCAG 2.0/2.1/2.2 A+AA rules; fails on `serious`/`critical` impact. Call after the page has settled.

## 5. Specs

- `smoke.spec.ts`: every public route (kept in sync with `src/app/routes.tsx` by a test), dynamic video/event
  pages with self-made rows, 404, member/admin guards and `?next=` safety, axe on key pages.
- `abuse-protection.spec.ts` (helpers in `support/abuse.ts`): flood limits and the CAPTCHA. For the CAPTCHA-on tests it
  starts **its own** second Vite dev server on port 5183 (`support/captcha-server.mjs`, `E2E_CAPTCHA_PORT` to change it)
  with `VITE_TURNSTILE_SITE_KEY` set, and stops it afterwards; the shared server on 5173 is not touched. Cloudflare's
  script is replaced by a stand-in (`mockTurnstile`).
- `helpers.spec.ts`: self-test of the helpers above.
- `admin-platform.spec.ts`: staff invitations (invite in the panel, open the email, set a password; server-side
  refusals), admin lists refreshing on focus and on a timer, public announcements on the home page, the default search
  description and share image, the header at 200 % text size, and the live sitemap function.

## Anchor super administrator

`e2e/global-setup.ts` runs before the suite. If the database has no super administrator (for example right after `dev/reset-db.sh`), it creates `e2e-anchor-superadmin@example.test` with a random, discarded password. The database refuses to remove the last super administrator, so without the anchor the first test that creates a temporary one could not clean up after itself.
