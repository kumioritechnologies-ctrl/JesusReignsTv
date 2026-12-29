# Deployment — Render (backend) + Vercel (frontend) + Neon (PostgreSQL) + Resend

## 1. Database — Neon

1. Create a Neon project (PostgreSQL 16+) and copy the pooled or direct connection string.
2. Use a Npgsql-compatible connection string, for example:
   `Host=<neon-host>;Database=neondb;Username=<user>;Password=<password>;SSL Mode=Require;Trust Server Certificate=true;Pooling=true`
3. Set `ConnectionStrings__Default` on both Render services. The API service runs EF migrations and idempotent seeding when
   `RUN_MIGRATIONS=true` (first deploy); seeding creates roles/permissions, the OpenIddict `jrtv-web` client, the admin user
   from `AdminUser__Email` / `AdminUser__Password`, and imports the portal starter content from
   `backend/src/JrTv.DbMigrator/seed/portal-content.json` (categories, videos, site content, partnership categories,
   giving options, announcement). Existing rows are never overwritten.

> Change `AdminUser__Password` from the local default `Admin123!` before the first production deploy.

## 2. AuthServer — Render web service

- Build: Docker, `backend/Dockerfile.auth`, port from `$PORT`.
- Required environment variables:
  - `ConnectionStrings__Default` (Neon)
  - `App__SelfUrl` = `https://<auth-service>.onrender.com`
  - `AuthServer__Authority` = `https://<auth-service>.onrender.com`
  - `AuthServer__Audience` = `Jrtv`
  - `AuthServer__RequireHttpsMetadata` = `true`
  - `App__CorsOrigins` = `https://<frontend>.vercel.app` (comma-separated preview/production origins allowed)
  - `OpenIddict__ClientId` = `jrtv-web`
  - `OpenIddict__RedirectUri` = `https://<frontend>/auth/callback`
  - `OpenIddict__PostLogoutRedirectUri` = `https://<frontend>`
  - `OpenIddict__SigningCertificate__Base64` + `OpenIddict__SigningCertificate__Password` (PFX, required in Production)
  - optional `OpenIddict__EncryptionCertificate__Base64` + `OpenIddict__EncryptionCertificate__Password` (defaults to signing cert)
  - `AdminUser__Email` / `AdminUser__Password` (matching the API service)
- Generate a production certificate (example with openssl):
  ```bash
  openssl req -x509 -newkey rsa:2048 -keyout key.pem -out cert.pem -days 1825 -nodes -subj "/CN=jrtv-auth"
  openssl pkcs12 -export -out signing.pfx -inkey key.pem -in cert.pem -passout pass:CHANGE_ME
  base64 -w0 signing.pfx   # paste into OpenIddict__SigningCertificate__Base64
  ```
- After the first deploy, run `JrTv.DbMigrator` (or deploy API first with `RUN_MIGRATIONS=true`) so the OpenIddict client exists
  with the production redirect URI.

## 3. API — Render web service

- Build: Docker, `backend/Dockerfile`, health check `/api/site-content`.
- Required environment variables:
  - `ConnectionStrings__Default` (Neon)
  - `AuthServer__Authority` = `https://<auth-service>.onrender.com`
  - `AuthServer__Audience` = `Jrtv`
  - `AuthServer__RequireHttpsMetadata` = `true`
  - `App__CorsOrigins` = `https://<frontend>` (plus preview URLs if needed)
  - `SiteUrl` = `https://<frontend>`
  - `RUN_MIGRATIONS` = `true` (can switch to `false` after first successful deploy)
  - `PayFast__Mode` = `sandbox` or `live`, `PayFast__MerchantId`, `PayFast__MerchantKey`, `PayFast__Passphrase`,
    `PayFast__NotifyUrl` = `https://<api-service>/api/giving/payfast-itn`
  - `Email__ResendApiKey`, `Email__From` (verified sender, e.g. `Jesus Reigns TV <noreply@yourdomain>`), `Email__FromName`,
    `Email__SupportAddress`, `Email__BillingAddress`, `Email__DonationAddress`
  - `Storage__Root` = `/var/data/storage` with a Render persistent disk mounted at `/var/data` (for uploaded media) — or
    replace `IFileStorage` with Cloudflare R2 for serverless durability.
  - `AdminUser__Email`, `AdminUser__Password`

### Resend email routing

The outbox worker sends through Resend (`Email__ResendApiKey`) and selects sender/reply-to by category:

| Category | Templates | Sender config |
|---|---|---|
| Enquiry/support | `contact_enquiry`, `contact_acknowledgement`, `member_welcome`, `password_reset`, `staff_invitation`, `newsletter_*`, `event_*`, `ministry_update`, `prayer_request_received`, `testimony_received` | `Email__SupportAddress` |
| Billing | `partnership_confirmation`, `recurring_payment_failed`, `subscription_cancelled`, `refund_processed`, `payment_needs_attention` | `Email__BillingAddress` |
| Donation | `donation_receipt`, `donation_notification` | `Email__DonationAddress` |

All three addresses must be verified/authorised senders on the Resend domain (or aliases under the verified domain). If an
address is not configured the worker falls back to `Email__From`. Contact form submissions notify the support inbox and send an
acknowledgement to the enquirer; paid/recorded gifts notify the donation inbox and send the receipt to the donor.

## 4. Frontend — Vercel

- Import the repository in Vercel; set **Root Directory** to `frontend`, framework **Next.js** (build `npm run build`).
- Environment variables (set for Production and Preview):
  - `NEXT_PUBLIC_API_URL` = `https://<api-service>.onrender.com`
  - `NEXT_PUBLIC_AUTH_AUTHORITY` = `https://<auth-service>.onrender.com`
  - `NEXT_PUBLIC_AUTH_CLIENT_ID` = `jrtv-web`
  - `NEXT_PUBLIC_AUTH_REDIRECT_URI` = `https://<frontend-domain>/auth/callback`
  - `NEXT_PUBLIC_AUTH_POST_LOGOUT_REDIRECT_URI` = `https://<frontend-domain>`
- `next.config.ts` builds the CSP from these env values at build time. Add all preview/production frontend origins to
  `App__CorsOrigins` on Render.
- After changing domains, update `OpenIddict__RedirectUri` / `OpenIddict__PostLogoutRedirectUri` on Render and re-run the
  DbMigrator/seed so the OpenIddict client descriptor is updated.

## 5. Verification checklist

1. AuthServer `/.well-known/openid-configuration` returns 200 over HTTPS.
2. API `/api/site-content` returns 200 and contains the seeded keys (`home.hero`, `site.contact`, …).
3. Frontend `/` shows the latest YouTube messages from the `videos` table (managed in Admin → Media library).
4. Login with the production admin account redirects to `/admin`; a member lands on `/member`.
5. Submit contact, prayer, event registration and a mock/sandbox gift; verify Resend delivery and outbox status.
6. Enable PayFast live credentials only after sandbox ITN testing completes.
