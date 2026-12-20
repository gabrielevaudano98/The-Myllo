# Observability, privacy and incident runbook (bozza, #49)

Stato: bozza. Il logger e gli header sono implementati; allarmi, staging e misure reali sono residui da configurare fuori dal repo.

## Principi
- Nessun dato cliente o preventivo nei log: email, telefoni, nomi, indirizzi, note, HTML/PDF, token e chiavi sono redatti da `src/services/logger.ts` per nome del campo e per forma del valore.
- In produzione il logger emette solo `warn`/`error`, una riga JSON, senza stack e senza oggetti grezzi. Gli errori API portano `route` e `requestId` (8 caratteri casuali) per correlare una segnalazione a una riga di log.
- Non usare mai `console.*` direttamente per errori che possono contenere dati: usare `logger`.
- Core Web Vitals: `observeWebVitals()` e solo locale (nessuna rete). L'invio e un residuo e va deciso con consenso (opt-in).

## Budget (da misurare su staging)
LCP <= 2,5 s, INP <= 200 ms, CLS <= 0,1, con 100 e 1.000 clienti sintetici, mobile 4G throttled. Baseline: residuo.

## Allarmi

**Stato: proposta da approvare.** Nessuna soglia qui sotto è ancora configurata. Al momento non esiste un log drain Vercel o un altro destinatario dei log: gli eventi JSON di `logger` restano nei log runtime di Vercel e non possono alimentare un allarme basato sul conteggio dei campi `event`. Gli allarmi richiedono quindi (a) un log drain verso uno strumento di monitoraggio, oppure (b) un allarme nativo di Vercel sulle metriche HTTP, disponibile nel piano attivo (da verificare).

Le soglie sono proposte iniziali: vanno approvate dal responsabile del progetto dopo una settimana di baseline su staging.

| Segnale | Soglia proposta | Stato del segnale | Prima azione |
| --- | --- | --- | --- |
| 5xx su `/api/*` | > 2% in 10 min, con almeno 20 richieste nella finestra | disponibile dalle metriche HTTP di Vercel (da verificare) | controllare ultimo deploy, valutare rollback |
| `send-quote` `provider_rejected` / `provider_unreachable` | > 5 in 15 min | evento `error` in `api/send-quote.ts` | verificare stato Resend; non reinviare alla cieca (esito sconosciuto) |
| `send-quote` `request_failed` | > 5 in 15 min | evento `error` in `api/send-quote.ts` | controllare log con `requestId`, poi decidere su rollback |
| `translate` `provider_failed` | > 10 in 15 min | evento `error` in `api/translate.ts` | la traduzione locale resta attiva; verificare chiave e quota |
| Replay sync falliti | da definire | **non esiste oggi un segnale server**: i `clientdata.*` sono `warn` solo nel browser e non lasciano il dispositivo | decidere prima se aggiungere un evento server (senza dati cliente) o un invio opt-in |
| Picchi di report CSP | proposta: ogni aumento sostenuto da controllare con la baseline di staging | **non disponibile**: `vercel.json` non dichiara ancora `report-uri` o `report-to`, quindi nessun report arriva | prima dell'allarme, aggiungere un endpoint di report (da approvare) e verificare la CSP come in "CSP: rollout" |

Note sulle soglie:
- Le soglie per evento sono conteggi assoluti perché il volume atteso è basso; vanno riviste quando cresce il numero di clienti.
- Un allarme non deve scattare su un singolo errore isolato; la finestra serve a evitare rumore.

## Retention dei log e dei dati diagnostici

**Stato: proposta da approvare.** Le durate sotto non sono ancora impostate nel provider.

Cosa viene registrato: eventi JSON di `src/services/logger.ts` con `level`, `event`, `requestId`, `route`, codici di errore e durate. Prima dell'output il logger oscura per nome di chiave (email, telefono, nome, indirizzo, P.IVA/CF, IBAN, token, password, cookie, note, testi, HTML, PDF, foto, destinatario, oggetto) e per forma (Bearer, JWT, email, query string degli URL, numeri di telefono, token lunghi). Oggetti annidati oltre la profondità massima e array oltre 20 elementi vengono troncati.

| Dato | Dove | Durata proposta | Accesso | Cancellazione |
| --- | --- | --- | --- | --- |
| Log runtime delle funzioni `api/*` | Vercel | quella del piano Vercel attivo, senza estensioni; nessun log drain finché non approvato | membri del team Vercel del progetto | scadono da soli; nessuna copia esportata |
| Diagnostica lato client (`clientdata.*`, errori UI) | solo console del browser | non lascia il dispositivo | solo chi usa il dispositivo | chiusura della scheda |
| Record di invio email (ID provider, esito, chiave di idempotenza) | Resend; tabella Neon prevista in #34 | 30 giorni per log e metadati Resend; per la tabella Neon da decidere con #34 | proprietario del progetto | dal pannello Resend; per Neon con la migrazione di #34 |
| Report CSP (quando attivati) | endpoint da definire | 30 giorni | proprietario del progetto | da definire con l'endpoint |

Regole: nessun dato cliente o contenuto di preventivo entra nei log; un log drain o uno strumento di error reporting si aggiunge solo dopo approvazione, con la stessa redazione e una durata dichiarata qui.

## Incidente
1. Raccogliere solo `requestId`, `route`, orario e codice errore. Non chiedere screenshot con dati cliente.
2. Classificare: email non inviata (retry `verify`), sync, auth, deploy.
3. Mitigare (rollback Vercel, disattivare funzione), comunicare, registrare causa senza PII.
4. Retention: vedere "Retention dei log e dei dati diagnostici"; non esportare log fuori dal provider durante l'incidente.

## Header di sicurezza (`vercel.json`)
CSP con `script-src 'self'`, `connect-src 'self' https://*.neon.tech`, `frame-ancestors 'none'`, `object-src 'self' blob:` (anteprima PDF), Referrer-Policy, Permissions-Policy, nosniff, HSTS. Verificati da `tests/security-headers.test.mjs` e `tests/browser/csp.spec.ts`.
Note: `style-src 'unsafe-inline'` e necessario per gli attributi `style` di React; zod (nello SDK Neon) prova `new Function` in try/catch e ricade sull'interprete: non si abilita `unsafe-eval`.

## CSP: rollout

The policy in `vercel.json` ships as `Content-Security-Policy-Report-Only`. The real Neon Auth and Data API hosts come from env variables, which `vercel.json` cannot read, so the policy has not been checked against them yet.

Steps before switching to enforcement:
1. On a preview deploy, run login (email and Google), sync, PDF preview and sending. The browser console must show no CSP reports.
2. Check `connect-src` against the hosts in `VITE_NEON_AUTH_URL` and `VITE_NEON_DATA_API_URL`.
3. Rename the header to `Content-Security-Policy` and add `upgrade-insecure-requests`.
