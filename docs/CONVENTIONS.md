# Engineering conventions — Jesus Reigns TV

Read this before writing code. The spec is `docs/build-spec.md`; the data contract is `docs/SCHEMA.md`.

## Stack
Vite + React 18 + TypeScript (strict, `noUncheckedIndexedAccess`) + Tailwind 3 + React Router 6 + TanStack Query 5 +
react-hook-form + zod 4 + Supabase JS 2. Backend: Supabase (Postgres + RLS, Auth, Storage, Edge Functions in Deno).
No new runtime dependencies without a strong reason.

## Ownership — do not edit files you do not own
- `src/app/**`, `src/components/**`, `src/lib/**`, `src/styles/**`, config files, `docs/CONVENTIONS.md`: integrator. Read, import, do not edit.
  If something shared is missing or wrong, work around it locally and say so in your report.
- `supabase/migrations/**`, `docs/SCHEMA.md`, `src/integrations/supabase/types.ts`: database engineer. If you need a schema
  change, add a NEW migration file named `supabase/migrations/<UTC timestamp>_<your-area>_<what>.sql` (timestamp later
  than every existing file), update types.ts only by ADDING what your migration adds, and list it in your report.
- `src/features/<your-area>/**` and `supabase/functions/<your-functions>/**`: you.
- Routes are fixed in `src/app/routes.tsx`. Each route names the file that must default-export the page. Stubs exist; replace yours.

## Data access
- Import the single client: `import { supabase } from '@/lib/supabase'`. Tables are typed by `Database`.
- Reads/writes go through TanStack Query hooks in your feature folder (`queries.ts`). Always `if (error) throw error`.
  Invalidate the queries a mutation affects.
- The browser only ever has the anon key. Row-level security decides everything. Never try to "check permissions" in the
  client as a security measure — UI checks are for hiding things, not protecting them.
- Anything needing secrets or elevated rights (payments, privileged exports, role changes if the schema requires it) is an
  edge function that verifies the caller's JWT and role server-side.
- Anonymous inserts (prayer, contact, newsletter…): call `.insert(row)` WITHOUT `.select()` — anon cannot read rows back.

## UI
- Use the shared kit: `@/components/ui` (Button/ButtonLink, TextField/TextAreaField/SelectField/CheckboxField, Honeypot,
  FormMessage, Dialog/ConfirmDialog, Section/SectionHeading/PageHeader/Container/Badge, Seo, Pagination, Spinner/PageLoader/
  Skeleton, EmptyState/ErrorState, useToast), `@/components/media` (VideoCard/VideoPlayer/VideoStill, MediaSlot),
  `@/components/admin/AdminKit` (AdminPageHeader, DataTable, StatCard, Toolbar). `@/lib/utils` has formatDate/formatMoney/
  parseAmountToCents/slugify/errorMessage/cn. `@/lib/csv` for exports. `@/lib/youtube` for YouTube ids/embeds.
- Tokens only (see `tailwind.config.ts`): colours `ink`, `ivory`, `gold`, `mist`, `danger/success/warning`. No raw hex in
  features. `gold` is an accent: on dark surfaces, or as the single primary action. Gold-coloured TEXT on light surfaces must be
  `gold-700`. Secondary text on light is `mist-600`, on dark `mist-400`.
- Type: headings are `font-display` (Newsreader) automatically for h1–h3; everything else is Hanken Grotesk. Sizes from the scale.
- Every public page starts with `<Seo …>`; private pages (member, admin, auth) set `noindex`.
- The public header is fixed and 4.5rem tall: start pages with `<PageHeader>` or pad the top yourself.
- Every data view handles four states: loading (Skeleton), error (ErrorState with retry), empty (EmptyState saying what will
  appear and the next step), and success. Every form: zod schema, inline field errors, disabled+loading submit, a form-level
  error on failure, a clear confirmation on success, and no double submission.
- Accessibility is not optional: labels on every control, real buttons/links, visible focus, keyboard reachable, alt text,
  headings in order, colour contrast AA, `aria-live` for async results, 44px touch targets.
- Mobile first. Check every screen at 375px wide.

## Design direction (do not drift)
Premium international media ministry: quiet, spacious, editorial. Midnight navy and ivory surfaces alternating; champagne gold
used sparingly. The signature device is the broadcast "lower third" caption bar on video frames (`.lower-third`) — do not
invent further decorative motifs. Avoid: tracked-out ALL-CAPS eyebrow labels above headings, numbered 01/02/03 markers on
things that are not sequences, identical rounded shadow cards in grids, gradients as decoration, arrows appended to link text,
fade-up animations on scroll, pop-ups, clip-art, religious stock imagery. Left-align text; centre only short standalone statements.
Where the ministry has not supplied photography use `<MediaSlot slotLabel="…">` — never stock or generated imagery.

## Copy
Plain, warm, direct; sentence case. Buttons say what happens ("Send prayer request", not "Submit"). Errors say what went wrong
and how to fix it. Jesus Christ is the centre of the message; the founder is presented with dignity, not hype.
NEVER invent ministry history, testimonies, prophetic claims, events, statistics, awards, budgets or biography. Unknown facts
are placeholders beginning `[Placeholder]` and must be editable in admin (register copy in `src/lib/content/registry.ts` via
the integrator, or keep feature-specific copy in a DB table). Giving is always voluntary: never gate prayer, Gospel content or
basic membership behind money; no pressure language, no pop-ups asking for money.

## Security configuration
- Hosting headers (CSP, `frame-ancestors 'none'`, HSTS, nosniff, Referrer-Policy) live in `public/_headers`; the full
  policy and how to port it to other hosts is in `docs/SECURITY.md`. A new third-party origin (script, frame, API,
  form target) must be added to the CSP there, or it will be blocked in production. No inline scripts.
- Production builds have no source maps (`vite.config.ts`). Links and image sources that come from the database must be
  `https:` (`isSafeContentUrl` / the `is_valid_https_url` checks). Edge-function caller IPs come from
  `_shared/client-ip.ts`, never from the left-most `x-forwarded-for` entry. Dispatch on request strings with
  `ownHandler` (`_shared/dispatch.ts`), never `name in table`.

## Quality gate before you report
`npm run typecheck`, `npm run lint`, `npm test` must pass for your files. Write unit tests for pure logic you add. Verify your
screens in a real browser against the local stack (`dev/README.md`; `dev/up.sh`; app on http://127.0.0.1:5173) with Playwright
(`require('playwright')` works; `chromium.launch()` needs no options) at 1280px and 375px, and LOOK at the screenshots.
Do not start/stop the shared stack or dev server without checking `dev/status.sh` first; never reset the shared database
(`dev/reset-db.sh`) — other engineers are using it. Use unique test emails (`<area>+<timestamp>@example.test`).
Report honestly: what works, what you verified and how, what is not done.
