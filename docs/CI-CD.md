# CI/CD, copertura E2E e protezione del branch (#35)

Workflow: `.github/workflows/quality.yml` (obbligatorio), `perf.yml` (misura, non obbligatorio), `release-progress.yml` (report manuale).

## Cosa blocca la build
Ogni passo del job `checks` fallisce il job al primo errore (nessun `continue-on-error`), nell'ordine: `npm ci`, `npm run lint`, `npm run typecheck` (tipi errati), secret scan, audit dipendenze, `npm test` (test errati), `npm run test:migrations`, `npm run build -- --manifest`, `node scripts/check-bundle.mjs`, `npm run test:browser`. Il job `visual` esegue le regressioni di pixel.

- **Audit**: `npm audit --audit-level=high --omit=dev` e' bloccante per vulnerabilita' high e critical di produzione. Stato al 2026-12-21: 0 vulnerabilita'.
- **Secret scan**: `scripts/secret-scan.mjs` (nessuna dipendenza) cerca nei file tracciati chiavi Resend, AWS, GitHub, Stripe live, Slack, Google, blocchi di chiave privata, URL Postgres con password, JWT; non stampa mai il valore. Falso positivo deliberato: `secret-scan:ignore` sulla riga. Test in `tests/secret-scan.test.mjs`. E' un tripwire; la scansione lato provider (GitHub secret scanning, impostazione del repo) e' consigliata sotto.
- **Report**: l'artifact `quality-reports` (14 giorni, anche in caso di successo) contiene `playwright-report/`, `test-results/` (trace e screenshot dei fallimenti) e il manifest di build; `visual-diff-report` per le differenze di pixel; `perf-baseline` per le misure.

## Copertura E2E sintetica (nessun dato reale, nessun servizio esterno)
| Percorso | Test |
| --- | --- |
| Autenticazione (email, errori, timeout, Google, magic link) | `tests/browser/auth.spec.ts`, `account-security.spec.ts` |
| Uscita (logout) con SessionProvider reale | `tests/browser/logout.spec.ts` (nuovo) |
| Cliente (creazione, modifica, archivio, eliminazione) | `customer-form.spec.ts`, `client-form-return.spec.ts`, `client-archive.spec.ts`, `deletion.spec.ts` |
| Tre tipi di preventivo (interni, esterni, generico) | `quote-editor-steps.spec.ts` (ciclo sui tre tipi), `quote-work-items.spec.ts`, `room-measurements.spec.ts` |
| PDF (generazione, anteprima, consegna, foto, offline) | `workspace.spec.ts`, `pdf-delivery.spec.ts` e i test unitari `tests/pdf*.test.mjs` |
| Sync (coda, riprese, conflitti, due schede) | `sync-resume.spec.ts`, `sync-status.spec.ts`, `offline-recovery.spec.ts`, `quote-conflict.spec.ts` |

Limite dichiarato: i test usano un backend simulato (client Neon sostituito, `tests/helpers/fakeDataApi.mjs`). Un E2E contro un database di preview reale richiede il progetto Neon di staging e resta un residuo manuale (#130).

## Protezione di `main` (da impostare a cura del proprietario; non applicata)
GitHub, repository → Settings → Branches → Add branch ruleset (o Branch protection rule) per `main`:

| Impostazione | Valore |
| --- | --- |
| Require a pull request before merging | si', 1 approvazione, dismiss stale approvals on new commits |
| Require status checks to pass | si', **Require branches to be up to date before merging** |
| Required checks (nomi esatti dei job di `quality.yml`) | `checks`, `visual` |
| Non obbligatori | `perf` (dipende dal runner), `report` (release-progress) |
| Require conversation resolution | si' |
| Block force pushes / Restrict deletions | si' |
| Do not allow bypassing the above settings | si' (anche per gli amministratori) |
| Require linear history | facoltativo; i merge usati sono merge/squash |

Altre impostazioni del repo consigliate: Security → Secret scanning e Push protection attivi; Dependabot alerts attivi; Actions → permessi di default del token in sola lettura (i workflow dichiarano gia' `permissions: contents: read`).

## Preview Vercel e database di test
Vercel crea un preview per ogni PR. Il preview deve usare un progetto/branch Neon separato da produzione (variabili `Preview` distinte da `Production`, vedi #130); finche' non e' configurato, i preview non vanno usati con dati reali.

## Rollback
Procedura in [ROLLBACK.md](ROLLBACK.md).
