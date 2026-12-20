# Observability, privacy and incident runbook (bozza, #49)

Stato: bozza. Il logger e gli header sono implementati; allarmi, staging e misure reali sono residui da configurare fuori dal repo.

## Principi
- Nessun dato cliente o preventivo nei log: email, telefoni, nomi, indirizzi, note, HTML/PDF, token e chiavi sono redatti da `src/services/logger.ts` per nome del campo e per forma del valore.
- In produzione il logger emette solo `warn`/`error`, una riga JSON, senza stack e senza oggetti grezzi. Gli errori API portano `route` e `requestId` (8 caratteri casuali) per correlare una segnalazione a una riga di log.
- Non usare mai `console.*` direttamente per errori che possono contenere dati: usare `logger`.
- Core Web Vitals: `observeWebVitals()` e solo locale (nessuna rete). L'invio e un residuo e va deciso con consenso (opt-in).

## Budget (da misurare su staging)
LCP <= 2,5 s, INP <= 200 ms, CLS <= 0,1, con 100 e 1.000 clienti sintetici, mobile 4G throttled. Baseline: residuo.

## Allarmi proposti (residuo: da creare nel provider)
| Segnale | Soglia | Prima azione |
| --- | --- | --- |
| `send-quote` `provider_rejected` / `provider_unreachable` | > 5 in 15 min | verificare stato Resend, non reinviare alla cieca (esito sconosciuto) |
| `translate` `provider_failed` | > 10 in 15 min | la traduzione locale resta attiva; verificare chiave/quota |
| 5xx su `/api/*` | > 2% in 10 min | controllare ultimo deploy, valutare rollback |
| `clientdata.*` warn lato client | picco | possibile problema sync: vedere docs sync |

## Incidente
1. Raccogliere solo `requestId`, `route`, orario e codice errore. Non chiedere screenshot con dati cliente.
2. Classificare: email non inviata (retry `verify`), sync, auth, deploy.
3. Mitigare (rollback Vercel, disattivare funzione), comunicare, registrare causa senza PII.
4. Retention: i log applicativi non contengono PII; conservarli secondo la policy del provider (residuo: impostare e documentare la durata).

## Header di sicurezza (`vercel.json`)
CSP con `script-src 'self'`, `connect-src 'self' https://*.neon.tech`, `frame-ancestors 'none'`, `object-src 'self' blob:` (anteprima PDF), Referrer-Policy, Permissions-Policy, nosniff, HSTS. Verificati da `tests/security-headers.test.mjs` e `tests/browser/csp.spec.ts`.
Note: `style-src 'unsafe-inline'` e necessario per gli attributi `style` di React; zod (nello SDK Neon) prova `new Function` in try/catch e ricade sull'interprete: non si abilita `unsafe-eval`.

## CSP: rollout

The policy in `vercel.json` ships as `Content-Security-Policy-Report-Only`. The real Neon Auth and Data API hosts come from env variables, which `vercel.json` cannot read, so the policy has not been checked against them yet.

Steps before switching to enforcement:
1. On a preview deploy, run login (email and Google), sync, PDF preview and sending. The browser console must show no CSP reports.
2. Check `connect-src` against the hosts in `VITE_NEON_AUTH_URL` and `VITE_NEON_DATA_API_URL`.
3. Rename the header to `Content-Security-Policy` and add `upgrade-insecure-requests`.
