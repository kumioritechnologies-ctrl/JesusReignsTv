# Frontend scaffold — Next.js App Router + Redux Toolkit + TanStack Query

This app is the target frontend. The current Vite app in `../src` stays in production until the migration phases in
`../docs/MIGRATION.md` are complete.

## Structure

```
src/
├── app/                 App Router routes by product area
│   ├── (public)/        about, founder, contact, legal, newsletter
│   ├── (media)/         watch, watch/[slug]
│   ├── (community)/     events, events/[slug], prayer, testimonies
│   ├── (giving)/        partner, give, give/return, give/cancelled, give/manage
│   ├── (auth)/          join, login, forgot/reset password, invitation
│   ├── (member)/        member dashboard and sub-pages
│   └── (admin)/admin/   staff administration panel
├── components/          shared UI kit, layout, media, admin kit
├── features/            one folder per product area (ported from ../../src/features)
├── lib/
│   ├── api/             typed HTTP client for the ASP.NET Core API
│   └── auth/            OIDC config, role types, admin area guards
├── providers/           Redux + TanStack Query providers
├── store/               Redux Toolkit store, authSlice, uiSlice
└── styles/              design tokens/global CSS (tokens mirrored in tailwind.config.ts)
```

## Ownership of state

- **Server state** → TanStack Query hooks in each `src/features/<area>/queries.ts`.
- **Client/UI state** → Redux Toolkit (`src/store`: session user/roles, toasts, drafts).
- **Auth** → OpenIddict Authorization Code + PKCE against `NEXT_PUBLIC_AUTH_AUTHORITY`; access tokens short-lived,
  refresh-token rotation; roles/permissions come from the API/token, never trust the client for enforcement.

## Route parity

Current React Router paths (`../../src/app/routes.tsx`) map 1:1 to App Router folders. Only representative placeholder
routes are created in the initial scaffold; port each page into the matching `(group)` folder as its phase completes
(see `docs/MIGRATION.md` parity checklist).

## Environment

| Variable | Default | Purpose |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | `http://127.0.0.1:5000` | ASP.NET Core API host |
| `NEXT_PUBLIC_AUTH_AUTHORITY` | `http://127.0.0.1:5001` | OpenIddict AuthServer |
| `NEXT_PUBLIC_AUTH_CLIENT_ID` | `jrtv-web` | OIDC public client (PKCE) |
| `NEXT_PUBLIC_AUTH_REDIRECT_URI` | `http://127.0.0.1:3000/auth/callback` | OIDC redirect URI |
