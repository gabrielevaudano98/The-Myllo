# Myllo

Myllo is a quote builder for small renovation and interior-work businesses. It manages customers and quotes, generates PDFs, and supports offline editing.

## Stack

- React, TypeScript, Vite, Tailwind CSS compiled at build time
- Neon Auth and Neon Data API for sign-in and database access
- PostgreSQL with per-user row-level security
- Vercel for hosting and serverless endpoints
- Resend for delivering quote PDFs
- IndexedDB for account-scoped offline work

## Local setup

1. Install Node.js 20 or later and pnpm 10.
2. Run `pnpm install`.
3. Set the environment values in `.env.local`:
   - `VITE_NEON_AUTH_URL`
   - `VITE_NEON_DATA_API_URL`
   - `RESEND_API_KEY` (server only)
   - `RESEND_FROM_EMAIL` (server only; e.g. `Myllo <preventivi@mail.tyave.com>`)
   - `GEMINI_API_KEY` (optional; enables remote translation)
4. Run `pnpm dev`.

Do not prefix server-only keys with `VITE_`. Do not commit `.env.local`.

## Email

The quote PDF is sent to the email address saved on the selected customer. The Vercel endpoint checks the active Neon session and confirms the customer and quote are visible to that user before sending. Configure a Resend sending-only API key restricted to `mail.tyave.com` after the domain is verified.

## Database

The database schema is created in Neon. Row-level security policies restrict customer, quote, and settings rows to the authenticated user. See [the technical audit and launch checklist](docs/TECHNICAL_AUDIT.md).

## Deployment

The production site is `https://myllo.tyave.com`. Preview builds are generated from branches in this repository. Neon endpoint URLs are public configuration; Resend and Gemini keys must be stored as encrypted Vercel environment variables.

## Visual regression

`npm run test:visual` compares screenshots of login, archive, room form, quote editor, a dialog and settings (phone 390x844 and desktop 1280x800, light and dark, long text, error states) with the baselines in `tests/visual-regression/screens.spec.ts-snapshots/`. It uses only the synthetic fixture `tests/visual/regression.tsx`, a frozen clock, the bundled Work Sans font, disabled animations and no network. It is separate from `npm run test:browser`; in CI it is the `visual` job, which uploads `playwright-report-visual/` and `test-results-visual/` (expected, actual and diff images) as the `visual-diff-report` artifact on failure.

Baselines are named per platform (`-linux.png`) and CI runs on Linux, so update them on Linux. Update only after reviewing the diff and confirming the change is intended: run `npm run test:visual`, open `npx playwright show-report playwright-report-visual`, then `npm run test:visual -- --update-snapshots=all` and commit the changed PNGs with the PR. Never update baselines to make a failing check pass without that review. Generate them with the Chromium headless shell that the pinned Playwright version installs in CI (`npx playwright install chromium --only-shell`); another Chromium build renders text slightly differently and the CI job fails. Georgia is aliased to the bundled Work Sans in the visual suite so system fonts do not affect the pixels.
