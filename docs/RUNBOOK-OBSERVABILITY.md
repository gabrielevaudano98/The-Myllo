# Observability, privacy and incident runbook (#49)

Stato: logger, header, baseline prestazioni ([PERFORMANCE-BASELINE.md](PERFORMANCE-BASELINE.md)), allarmi proposti con responsabili e retention sono documentati. Restano a carico del proprietario (Gabriele) la configurazione degli allarmi nei pannelli Vercel/Neon e l'attivazione della CSP obbligatoria dopo la verifica su preview.

## Principi
- Nessun dato cliente o preventivo nei log: email, telefoni, nomi, indirizzi, note, HTML/PDF, token e chiavi sono redatti da `src/services/logger.ts` per nome del campo e per forma del valore.
- In produzione il logger emette solo `warn`/`error` (unica eccezione: `auth.phase`, vedi sotto), una riga JSON, senza stack e senza oggetti grezzi. Gli errori API portano `route` e `requestId` (8 caratteri casuali) per correlare una segnalazione a una riga di log.
- Non usare mai `console.*` direttamente per errori che possono contenere dati: usare `logger`.
- Core Web Vitals: `observeWebVitals()` e solo locale (nessuna rete). L'invio e un residuo e va deciso con consenso (opt-in).

## Fasi di accesso: evento `auth.phase` (#17)

Il browser (solo build di produzione) invia a `POST /api/auth-events` esito e durata di ogni fase di accesso. Una riga JSON per evento nei Runtime Logs Vercel:

`{"level":"info","event":"auth.phase","route":"auth-events","attempt":"a0123456789abcdef","phase":"login","outcome":"ok","ms":850}`

| Campo | Valori |
| --- | --- |
| `attempt` | identificativo casuale per caricamento di pagina, solo in memoria: non e un utente ne un dispositivo |
| `phase` | `login`, `register`, `verify`, `resend`, `forgot`, `magic`, `reset`, `social`, `session` |
| `outcome` | `ok`, `invalid_credentials`, `not_verified`, `invalid_code`, `expired`, `rate_limited`, `origin`, `timeout`, `offline`, `network`, `provider_error`, `cancelled` |
| `ms` | durata in millisecondi, arrotondata a 50 |

Mai registrati: email, password, token, codici, URL, messaggi di errore, IP e user agent (Vercel registra comunque i metadati di richiesta secondo il proprio piano). Non viene inviato nulla se il browser espone Do Not Track o Global Privacy Control.

Livello: tutti gli esiti, anche i fallimenti, sono `info`. Questo solo evento abbassa la soglia del logger, cosi e conteggiabile senza entrare tra `warn`/`error` su cui si basano gli allarmi.

**Come leggerlo:** nei Runtime Logs filtrare `auth.phase`, poi per `phase` e `outcome`; tasso di successo = `ok` / totale della fase; `attempt` lega i passaggi della stessa pagina (un redirect, per esempio Google o il link email, ne crea uno nuovo). I conteggi sono indicativi: invio "best effort", limite per istanza (30 eventi/min per pagina, 600/min totali) ed endpoint pubblico, quindi i numeri possono essere falsati da traffico artificiale. Retention: quella dei log runtime.

**Soglie proposte** (da approvare dopo una settimana di baseline, finestra 1 h con almeno 20 eventi per fase; senza log drain il controllo e manuale):

| Segnale | Soglia | Prima azione |
| --- | --- | --- |
| `provider_error` + `timeout` + `network` su una fase | > 10% | stato di Neon Auth, ultimo deploy |
| `origin` | qualsiasi aumento (> 3) | domini fidati di Neon Auth |
| `rate_limited` | > 5% | verificare abuso o cicli di reinvio |
| `ok` su `login` | < 70% | distinguere credenziali errate da errori tecnici |
| mediana `ms` di `login` o `session` | > 3000 | latenza di Neon Auth |

**Disattivare:** rimuovere la chiamata a `startAuthPhase` (o farla tornare subito) in `src/services/authTelemetry.ts` e fare deploy. Per fermare subito la scrittura senza toccare il client, far rispondere 204 a `api/auth-events.ts` prima del log: il client ignora comunque l'esito.

## Budget e baseline
LCP <= 2,5 s, INP <= 200 ms, CLS <= 0,1, con 100 e 1.000 clienti sintetici, telefono, CPU 4x e rete 4G lenta. Misurati in locale con `npm run test:perf` (condizioni e risultati in [PERFORMANCE-BASELINE.md](PERFORMANCE-BASELINE.md)): LCP e CLS entro target con 100 e 1.000 clienti; INP entro target con 100, oltre target con 1.000 (lacuna nota con rimedio proposto). La verifica su staging con gli stessi parametri e' manuale.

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

### Configurazione degli allarmi (a cura di Gabriele)
Nessun allarme contiene dati personali: si basano su conteggi, percentuali e codici. Canale di notifica: email del proprietario del progetto (nessun contenuto di preventivo nei messaggi). Responsabile primo livello e secondo livello: Gabriele (unico mantenitore al momento); da aggiornare se entra un secondo operatore.

| Dove | Cosa impostare | Soglia | Chi agisce |
| --- | --- | --- | --- |
| Vercel, progetto the-myllo, Observability / Alerts | errori 5xx delle funzioni su `/api/*` (se non disponibile nel piano, controllo manuale giornaliero di Runtime Logs filtrando `level=error`) | > 2% in 10 min con almeno 20 richieste | Gabriele: ultimo deploy, poi rollback ([ROLLBACK.md](ROLLBACK.md)) |
| Vercel, Alerts | picco di richieste o errori anomalo (Usage / Anomaly alert, se offerto dal piano) | segnalazione del provider | Gabriele: controllare firewall e uso anomalo |
| Vercel, Deployments | notifica di deploy production fallito | ogni fallimento | Gabriele: leggere il log di build, rollback se serve |
| Neon, progetto, Monitoring | CPU e connessioni del compute | sostenuto > 80% per 15 min; connessioni > 80% del limite | Gabriele: cercare query lente (Neon Monitoring), valutare compute piu' grande |
| Neon, Billing / Usage | consumo di storage e di compute-ore | 80% della quota del piano | Gabriele: archiviare o cambiare piano |
| Neon, Backup | branch di backup prima di migrazioni | prima di ogni migrazione in produzione | Gabriele: vedi ROLLBACK.md, sezione Dati |
| Resend, Dashboard | tasso di bounce e rifiuti | bounce > 5% o domini non verificati | Gabriele: verificare dominio e chiave; non reinviare alla cieca |

Fino a quando il log drain non esiste, gli allarmi per evento (`provider_rejected`, `request_failed`, `provider_failed`) restano un controllo manuale quotidiano dei Runtime Logs Vercel cercando il campo `event`.

Note sulle soglie:
- Le soglie per evento sono conteggi assoluti perché il volume atteso è basso; vanno riviste quando cresce il numero di clienti.
- Un allarme non deve scattare su un singolo errore isolato; la finestra serve a evitare rumore.

## Retention dei log e dei dati diagnostici

**Politica definita; l'applicazione nei pannelli e' a cura di Gabriele.** Principio: durata minima necessaria, nessuna copia fuori dal provider, nessun dato personale nei log. Le durate sono quelle del piano attivo; dove il provider permette di scegliere, usare i valori in tabella. Revisione della politica a ogni nuovo destinatario di log.

Cosa viene registrato: eventi JSON di `src/services/logger.ts` con `level`, `event`, `requestId`, `route`, codici di errore e durate. Prima dell'output il logger oscura per nome di chiave (email, telefono, nome, indirizzo, P.IVA/CF, IBAN, token, password, cookie, note, testi, HTML, PDF, foto, destinatario, oggetto) e per forma (Bearer, JWT, email, query string degli URL, numeri di telefono, token lunghi). Oggetti annidati oltre la profondità massima e array oltre 20 elementi vengono troncati.

| Dato | Dove | Durata proposta | Accesso | Cancellazione |
| --- | --- | --- | --- | --- |
| Log runtime delle funzioni `api/*` | Vercel | quella del piano Vercel attivo, senza estensioni; nessun log drain finché non approvato | membri del team Vercel del progetto | scadono da soli; nessuna copia esportata |
| Diagnostica lato client (`clientdata.*`, errori UI) | solo console del browser | non lascia il dispositivo | solo chi usa il dispositivo | chiusura della scheda |
| Record di invio email (ID provider, esito, chiave di idempotenza) | Resend; tabella Neon prevista in #34 | 30 giorni per log e metadati Resend; per la tabella Neon da decidere con #34 | proprietario del progetto | dal pannello Resend; per Neon con la migrazione di #34 |
| Report CSP (quando attivati) | endpoint da definire | 30 giorni | proprietario del progetto | da definire con l'endpoint |

Regole: nessun dato cliente o contenuto di preventivo entra nei log; un log drain o uno strumento di error reporting si aggiunge solo dopo approvazione, con la stessa redazione e una durata dichiarata qui.

## Incidente
Ruoli: **responsabile incidente** e **operatore** sono Gabriele (da assegnare a persone diverse quando c'e' un secondo operatore). Comunicazione agli utenti: avviso breve senza dettagli personali.

| Gravita' | Esempi | Reazione |
| --- | --- | --- |
| 1 | perdita o alterazione di dati, login impossibile per tutti, invio email duplicato, totale diverso tra editor e PDF | subito: rollback ([ROLLBACK.md](ROLLBACK.md)), blocco della funzione, poi analisi |
| 2 | picco di 5xx, invio email in errore, sync che non riparte | entro la giornata: log con `requestId`, mitigazione, correzione in avanti |
| 3 | degrado di prestazioni, warning CSP, errori isolati | entro la settimana, nel ciclo normale |

Procedura:
1. Raccogliere solo `requestId`, `route`, orario e codice errore. Non chiedere screenshot con dati cliente; se l'utente ne invia uno, non copiarlo in issue o chat.
2. Classificare: email non inviata (retry `verify`), sync, auth, deploy.
3. Mitigare (rollback Vercel, disattivare funzione), comunicare, registrare causa senza PII.
4. Dopo l'incidente: nota nella issue interessata con cronologia, causa, correzione e un test di regressione; aggiornare soglie se l'allarme era in ritardo o rumoroso.
5. Retention: vedere "Retention dei log e dei dati diagnostici"; non esportare log fuori dal provider durante l'incidente.

## Header di sicurezza (`vercel.json`)
CSP con `script-src 'self'`, `connect-src 'self' https://*.neon.tech`, `frame-ancestors 'none'`, `object-src 'none'` e `frame-src 'self' blob:` (anteprima PDF), Referrer-Policy, Permissions-Policy, nosniff, HSTS. Verificati da `tests/security-headers.test.mjs` e `tests/browser/csp.spec.ts`.
Note: `style-src 'unsafe-inline'` e necessario per gli attributi `style` di React; zod (nello SDK Neon) prova `new Function` in try/catch e ricade sull'interprete: non si abilita `unsafe-eval`.

## CSP: rollout

The policy in `vercel.json` ships as `Content-Security-Policy-Report-Only`. The real Neon Auth and Data API hosts come from env variables, which `vercel.json` cannot read, so the policy has not been checked against them yet.

Steps before switching to enforcement:
1. On a preview deploy, run login (email and Google), sync, PDF preview and sending. The browser console must show no CSP reports.
2. Check `connect-src` against the hosts in `VITE_NEON_AUTH_URL` and `VITE_NEON_DATA_API_URL`.
3. Rename the header to `Content-Security-Policy` and add `upgrade-insecure-requests`. The change is prepared: `node scripts/csp-enforce.mjs` shows the exact enforcing header (dry run) and `node scripts/csp-enforce.mjs --apply` rewrites `vercel.json`. `tests/security-headers.test.mjs` and `tests/browser/csp.spec.ts` accept both names, so the suite stays green after the switch.
4. After the switch, deploy a preview, repeat step 1 and keep the previous deployment ready for Instant Rollback ([ROLLBACK.md](ROLLBACK.md)).

Stato: **non applicato**. Il passaggio e' manuale (proprietario) perche' la verifica sugli host Neon reali (punti 1-2) richiede un preview con le variabili di ambiente vere.
