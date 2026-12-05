# Talon hesabatı — veb panel

This is a private dashboard for one user. n8n stores the car talons that come in and go out on WhatsApp in Supabase, and this app shows them.
It is frontend only: Vite + React + TypeScript + `@supabase/supabase-js`. It uses hash routing, so it runs on any static host.

## Running it

```bash
cd web
npm install
npm run dev      # http://localhost:5173
npm run build    # writes dist/ (tsc checks types first)
npm run preview  # serves the built dist/ locally
```

## Env vars

`.env` (the key is a Supabase *publishable* key, so committing it is safe because RLS protects the data):

```
VITE_SUPABASE_URL=https://eopdvsjrfdvotaojhqhd.supabase.co
VITE_SUPABASE_KEY=sb_publishable_...
```

If `.env` is missing, the build uses the same values from `src/config.ts`.

## Routes

| Route | Screen |
|---|---|
| `#/gun/YYYY-MM-DD` | Day report. The link in the WhatsApp report opens this route. `#/gun` opens today (Asia/Baku). |
| `#/teqvim/YYYY-MM` | Calendar |
| `#/talonlar` | All talons |
| `#/kontaktlar` | Contacts and chats to analyse |
| `#/ayarlar` | Report times, account, report history, logout |

## Access

- Supabase Auth email + password. There is no sign-up screen. Create the user in Supabase Studio → Authentication.
- RLS lets in only `settings.owner_email`. Any other user who logs in sees "Bu hesabın girişi yoxdur".
- In Supabase → Authentication → Providers, turning off "Allow new users to sign up" is recommended.

## Deploy (GitHub Pages)

`.github/workflows/deploy.yml` builds `web/` and publishes it to GitHub Pages.
**This file has to sit at the repo root**: `<repo>/.github/workflows/deploy.yml` (the repo root holds the `web/` folder).
On GitHub → Settings → Pages → Source, choose "GitHub Actions".
After the first deploy, write the site address into `settings.site_url` so the report link points to the right place.

Because `vite.config.ts` uses `base: './'`, the build also works from a subfolder or any other static host (Netlify, Cloudflare Pages, nginx): copy `dist/` across.

## Files

```
src/config.ts   Supabase URL/key fallbacks, timezone
src/lib.tsx     Supabase client, types, Baku date helpers, formatting, small UI parts (Icon, Modal, Badge)
src/main.tsx    auth, access check, WhatsApp banner, menu, routing
src/Day.tsx     Day page, talon edit panel, manual add, day note
src/Pages.tsx   Calendar, Talons, Contacts, Settings
src/styles.css  single stylesheet (light and dark via prefers-color-scheme)
```
