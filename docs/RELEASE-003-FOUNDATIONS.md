# Myllo 0.0.3 — foundations increment 1

Base: `main` at the authentication 0.0.2 release. This is a staged implementation increment, not a complete 0.0.3 release. It does not modify production configuration, Neon schema, DNS or Resend.

## Implementation and issue traceability

| Area | Deliverable | Related issue(s) | Remaining acceptance |
|---|---|---|---|
| Measurements | Validate only selected surfaces, require positive finite dimensions, prevent accidentally billing the whole room for missing manual areas | #77, #86 | Browser and PDF end-to-end |
| Monetary correctness | Shared line pricing and cents, zero quantities/rates, negative discount guard, actual billing units in PDF, exact built-in paint name, preserve legacy rooms without lines | #28, #78, #79, #85, #90 | Stable service IDs beyond exact names, historic PDF samples, thousands of generated calculation cases |
| Existing documents | Explicit confirmation before changing a historical total | #28, #90 | Real historical-data test with authorized staging data |
| Customer flow | Associated form labels, trimmed inputs, single-submit guard, async feedback, correct dismissal destination | #92 | Touch/browser tests, duplicate-customer matching |
| Quote creation | Atomic client/quote staging and upload; retry duplicate accepted insert by checking ID/owner; assigned quote number merged into current local snapshot | #29, #74, #92 | Neon sandbox tests, cross-device sequence and conflict testing |
| Offline | Scope-bound writes, last-request-wins scope switching, retain unsupported operations, clear status | #29, #30, #101 | Cross-tab locking, version negotiation, all create/update/delete/settings operations and recovery |
| Room save | Wait for local transaction before confirmation and navigation; disable repeated save | #71 | Browser failure/quota tests and concurrent edits |
| Photos | Append compressed output to latest photos, retain concurrent description changes, handle unmount, accessible remove button | #81, #118, #123 | Upload failures, large files, navigation cancellation, full asset storage |
| Templates | Respect appliesTo for all modules | #87 | Stable template IDs, draft cancel and independent identical clauses pending (#88, #89) |
| Document language | Persist client PDF language through the existing Neon schema; initialize export language from quote and client preference | #33 | Test existing deployed column and multi-language PDFs |
| Release quality | Repaired npm lockfile, typecheck config, deterministic local fixtures and CI workflow | #35 | CI remote run, Playwright, a11y, visual and performance gates |

## Validation

Node 24.24.0, local npm lockfile installation (scripts disabled for reproducible isolated validation). Commands:

- `npm ci`
- `npm run typecheck`
- `npm test`: 18 cases including economic rules, measure rules, mock Data API retry and IndexedDB integration using fake-indexeddb. Tests do not contact production or send email.
- `npm run build`

Use npm for the quality workflow. The legacy pnpm lockfile is not updated by this increment; reconcile or remove it in a separate package-manager migration. No production provider credentials or test account data are embedded.

## Release blockers / limitations

- Actual mobile/desktop browser, PDF rendering, authentication, and staging Neon/Resend end-to-end remain to be run. Do not mark the milestone or issues complete merely because the build and fixtures pass.
- Existing quote totals can differ from corrected line-level pricing; require user approval in the quote editor. Old PDFs are not rewritten.
- Exact built-in service name matching is an interim mitigation, not the full stable service catalog model. Legacy estimates without detailed lines keep saved totals.
- Unrecognized queue entries are preserved and intentionally stop dependent uploads. Full cross-tab arbitration, revisions, explicit recovery, atomic delete/settings operations, session transitions and conflict resolution are follow-up work.
- Vite still reports large chunks; lazy splitting and asset/performance budgets are follow-up tasks.
- UI refinement is partial: the broad Hallmark/Impeccable redesign, document design (Work Sans PDF), compact mobile work-item editor, onboarding and visual regression suite remain unfinished.

## Next increment

1. Test the complete lifecycle in a separate staging environment, never against live customer data.
2. Finish atomic settings/delete operations, conflict/revision control, and storage/quota failure recovery.
3. Design system and mobile-first workspace/editor/PDF redesign per milestone #36, then accessibility regression tests.
4. Implement remaining 0.0.3 issues as small changes and close only after verified acceptance.

## Email isolation in non-production (#130)

`api/send-quote.ts` selects its transport through `api/_lib/mailTransport.ts`:

- `VERCEL_ENV=production` (and unset) always uses Resend; the simulator can never be enabled there.
- `VERCEL_ENV=preview|development`: no external delivery by default. Messages go to a local recorder (metadata only, no attachment content).
- `EMAIL_TEST_ALLOWLIST` (default empty): comma-separated exact addresses or `@domain`. When set, listed recipients are really sent; anyone else is blocked with HTTP 403 `EMAIL_RECIPIENT_NOT_ALLOWED`.
- `EMAIL_TRANSPORT=simulator` forces the simulator even with an allowlist.
- `EMAIL_SIMULATOR_OUTCOME=accept|reject|timeout|retry` (default `accept`) simulates responses; errors `EMAIL_REJECTED` (502) and `EMAIL_TIMEOUT` (504). Timeouts are retried once.
