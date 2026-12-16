# The Myllo — technical audit and launch checklist

## Current product

The repository is a single React/TypeScript quote builder for Italian small businesses. It stores customer records, quote data, company settings, and locally generated PDFs. Its existing offline queue uses IndexedDB.

## Findings and changes

| Priority | Finding | Change |
|---|---|---|
| P0 | The original app used a browser Supabase client with a hard-coded project fallback. | The launch branch replaces it with the Neon Supabase-compatible client and fresh Neon Auth/Data API URLs. The hard-coded fallback is removed. |
| P0 | Customer, quote, and settings access needed server-enforced ownership. | Fresh Neon tables use RLS policies based on `auth.user_id()`; authenticated role grants only. The quote table references its owner’s client and cascades client deletion. |
| P0 | There was no quote email workflow. | Added a PDF preview action and a Vercel endpoint. The endpoint checks the active bearer token through Neon Data API, loads the customer email and quote under RLS, and sends only to that saved customer address through Resend. |
| P1 | The offline queue and records shared one IndexedDB database across accounts on a device. | Local database names are now scoped by Neon user ID so one account’s queued writes cannot be synchronized under another account. |
| P1 | Translation called a Supabase Edge Function. | Moved Gemini translation to a Vercel endpoint; local translation remains the fallback. Gemini key is server-only and optional. |
| P1 | Production styles and PDF/QR code libraries loaded from CDNs at runtime. | Tailwind is compiled by Vite; jsPDF, its table plugin, and QRCode are bundled. The development component tagger is excluded from production builds. |
| P2 | Quote details are stored as JSONB. | Kept for compatibility with the current quote editor. Normalize quote lines only if reporting, pricing rules, or cross-version editing need SQL-level access to individual line items. |
| P2 | Offline sync is last-write-wins and has limited conflict visibility. | Next step: surface failed/pending sync state and add version checks before multi-device editing. |

## Fresh services

- Neon project: `the-myllo`, EU Central, Postgres 17, with a new empty database, Neon Auth and the Neon Data API.
- Vercel project: `the-myllo`, linked to this repository; serverless function region is Frankfurt.
- Resend sender: `mail.tyave.com` in EU West. The DNS zone is not managed by the connected Vercel account, so DNS verification must be completed at the provider that hosts `tyave.com`.

No data from the old Supabase database was copied. The new app starts with empty customer and quote tables.

## Vercel environment

Configured for production, preview, and local development:

- `VITE_NEON_AUTH_URL`
- `VITE_NEON_DATA_API_URL`
- `VITE_NEON_AUTH_JWKS_URL`
- `RESEND_FROM_EMAIL`

Still required:

- `RESEND_API_KEY`: create a sending-only key restricted to `mail.tyave.com`, then add it as an encrypted Vercel environment variable.
- `GEMINI_API_KEY`: optional; add as an encrypted Vercel environment variable if remote AI translation is needed.

## Owner actions

1. Add the four Resend records from the current Resend domain details to the DNS zone for `tyave.com`. Names are relative to the zone: `resend._domainkey.mail`, `send.mail`, and `rsend.mail`.
2. After Resend marks `mail.tyave.com` verified, create a sending-only API key restricted to that subdomain and add it in Vercel as encrypted `RESEND_API_KEY` for production and preview. Redeploy after adding it.
3. Create a new account in the deployed app; no accounts or customer data were copied from Supabase.
4. Test customer creation, quote save/reload, account switching with queued offline writes, PDF generation, and sending to a test customer after DNS and the Resend key are configured.
5. Add `GEMINI_API_KEY` in Vercel only if remote AI translation is needed; local translation works without it.

## Validation status

The production deployment at `https://the-myllo.vercel.app` is READY from `main`. The Vercel build completed with zero TypeScript diagnostics. Neon tables, RLS policies, and authenticated/anonymous privileges were checked; anonymous users cannot read client rows. The app code now uses Neon Auth and the Neon Data API.\n\nEmail delivery is implemented but has not been exercised end to end: `mail.tyave.com` is waiting for DNS verification and `RESEND_API_KEY` is not set. Sign-up, quote creation, offline account switching, and actual mail delivery still need a user-side smoke test after setup.
