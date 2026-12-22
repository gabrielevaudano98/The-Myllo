# Gate di rilascio 0.0.4 (#68)

**Esito al 22 dicembre 2026: NON SUPERATO.** Build provato: `ffe87f3` (PR #196). Fonte dello stato: [`release-evidence/0.0.4.json`](release-evidence/0.0.4.json); le tabelle qui sotto ne sono un'istantanea.

```
npm run release:gate -- 0.0.4                                   # legge le issue della milestone 0.0.4 da GitHub
node scripts/release-gate.mjs 0.0.4 --offline issues.json       # senza rete
npm run release:gate                                            # senza argomento usa la versione di package.json
```

Il gate 0.0.4 si apre solo se:
1. `package.json` è alla 0.0.4 (oggi è 0.0.3: il passaggio spetta al proprietario);
2. nella milestone non ci sono issue P0 o P1 aperte (#68 e #76 si chiudono dopo);
3. tutti i controlli qui sotto sono `passed` con evidenza e data;
4. ogni criterio di ogni issue è `passed`, oppure `deferred` con destinazione, decisione e data.

| Stato | Significato |
|---|---|
| superato (`passed`) | provato con test (file e SHA) su dati sintetici, senza provider reali |
| attende il proprietario (`pending-owner`) | pannelli dei provider, migrazioni su Neon, testi legali o fiscali, dispositivi reali |
| rinviato (`deferred`) | fuori dalla 0.0.4 per decisione di Gabriele del 21/12/2026 (perimetro ridotto; #184 alla 0.0.5) |
| da fare (`planned`) | non fatto o non verificato: tiene chiuso il gate |

## Controlli di rilascio

| Controllo | Stato | Evidenza o motivo |
|---|---|---|
| Suite automatica completa (`automated-suite`) | **da fare** | In locale su ffe87f3: typecheck, lint (0 errori), npm test 864/864, build, bundle 240,1/250 KiB, test:migrations, test:compat 21/21, spec browser 0.0.4 su desktop. In CI su 8af62fb: visual verde, browser 1071 passati e 1 fallito (PWA, corretto in ffe87f3, 6/6 in locale). Manca la CI completa sul commit pubblicato |
| Scenari ICP nel browser (`e2e-icp-scenarios`) | superato | tests/browser/e2e-004-mount.spec.ts @ ffe87f3 (provider simulati; parti su dispositivi in devices-staging) |
| Migrazioni 0004–0012 in locale (`migrations-local`) | superato | npm run test:migrations ALL OK @ ffe87f3 |
| Matrice build e rollback (`build-rollback-matrix`) | superato | tests/compat-004 21/21 @ ffe87f3 |
| Revisione di sicurezza (`security-review`) | superato | docs/SECURITY-REVIEW-004.md, tests/security-004, database/tests/security_004_*.sql @ ffe87f3; aperto A-01 (rate limit WAF), A-08 (verifica su Neon) |
| Note di rilascio (`release-notes`) | superato | docs/RELEASE-NOTES-0.0.4.md |
| Piano di rollback (`rollback-plan`) | superato | docs/ROLLBACK.md, tests/compat-004 |
| Migrazioni su Neon (`neon-migrations`) | attende il proprietario | migrazioni su Neon (branch di prova, poi OK) |
| Pannelli Neon, Vercel, Resend (`provider-settings`) | attende il proprietario | Neon, Vercel, Resend |
| Testi legali e fiscali (`legal-fiscal-texts`) | attende il proprietario | consulente e commercialista |
| Dispositivi reali e staging (`devices-staging`) | attende il proprietario | Android, iPhone, due account |
| Prova di ripristino (`restore-drill`) | attende il proprietario | OK del proprietario (docs/BACKUP-RESTORE.md §5) |
| Versione 0.0.4 (`version-bump`) | attende il proprietario | 0.0.3.1 e package.json 0.0.4 |
| Approvazione finale (`owner-approval`) | attende il proprietario | Gabriele |

## Cosa manca, oltre al proprietario

- #57 C3 — Revoca del link, «Aperto il» ed elenco delle risposte nell’app: RPC e servizio presenti; nell’app si vede solo lo stato Accettato/Rifiutato: nessun comando di revoca, data di apertura, nome o messaggio del cliente.
- #57 C4 — PDF scaricabile dalla pagina cliente: la pagina mostra il contenuto, non offre il PDF.
- #58 C2 — Budget LCP/INP misurati: docs/PERF-004-indice.md misura richieste e dati in Node, non LCP/INP.
- #61 C3 — Cancellazione dei file eliminati dal server: job di purge non attivo (docs/RETENTION.md §3).
- #63 C4 — Cancellazione di allegati e dati derivati: coda presente, job di purge non attivo.
- #68 C2 — Test 0.0.3 e suite verdi in CI: visual verde in CI; unico test browser rosso su 8af62fb corretto in ffe87f3, CI da rieseguire.

Per ciascuno si può implementare prima del rilascio oppure il proprietario decide il rinvio (e il criterio diventa `deferred`).

## Criteri per issue

### #52 Ciclo commerciale

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Transizioni autorizzate e registrate; invio distinto da accettazione | superato | tests/lifecycle.test.mjs, database/tests/0005_revisions_status.sql @ ffe87f3 |
| C2 Scadenze esatte in ora italiana, revisioni compatibili | superato | tests/lifecycle.test.mjs, tests/revisions.test.mjs @ ffe87f3 |
| C3 Lista e Home coerenti con lo stato | superato | tests/commercial-stats.test.mjs, tests/browser/home-todo.spec.ts @ ffe87f3 |
| C4 Stato «Pronto» e riapertura con motivo per ruoli | rinviato | alla 0.0.5: decisione di Gabriele del 21/12/2026: perimetro ridotto |
| C5 Stati attivi in produzione (migrazione 0005) | attende il proprietario | migrazioni su Neon (branch di prova, poi OK) |

### #53 I miei prezzi

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Inserimento rapido e ricerca; il cambio prezzo non tocca i documenti | superato | tests/catalog.test.mjs, tests/browser/catalog.spec.ts @ ffe87f3 |
| C2 Import/export CSV del listino e disattivazione delle voci usate | superato | tests/catalog.test.mjs, tests/browser/catalog.spec.ts @ ffe87f3 |
| C3 Materiali e listini multipli | rinviato | alla 0.0.5: decisione di Gabriele del 21/12/2026: perimetro ridotto |
| C4 Listino attivo in produzione (migrazione 0007) | attende il proprietario | migrazioni su Neon (branch di prova, poi OK) |

### #54 Modelli

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Nuovo da modello e duplicazione; nessun dato del cliente copiato; moduli compatibili | superato | tests/templates.test.mjs, tests/browser/e2e-004-mount.spec.ts @ ffe87f3 |
| C2 Modelli preimpostati per mestiere | rinviato | alla 0.0.5: decisione di Gabriele del 21/12/2026: perimetro ridotto |
| C3 Modelli attivi in produzione (migrazione 0007) | attende il proprietario | migrazioni su Neon (branch di prova, poi OK) |

### #55 Impresa e ruoli

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Matrice ruoli e isolamento A/B (dati, storage, cache, export, API) in locale | superato | database/tests/security_004_isolation.sql, tests/roles-matrix.test.mjs, tests/workspace-scope.test.mjs, tests/attachments-api.test.mjs @ ffe87f3 |
| C2 Inviti con scadenza, revoca, cambio impresa; nessun ruolo elevato dal client | superato | tests/members.test.mjs, tests/browser/invite.spec.ts, database/tests/0004_workspaces.sql @ ffe87f3 |
| C3 Ruolo di sola lettura | rinviato | alla 0.0.5: decisione di Gabriele del 21/12/2026: perimetro ridotto |
| C4 Migrazione dello storico verificata sui dati di produzione (0004) | attende il proprietario | migrazioni su Neon (branch di prova, poi OK) (in locale: database/tests/0004_workspaces.sql @ ffe87f3) |
| C5 Prova con due account su dispositivi reali | attende il proprietario | dispositivi e account di prova |

### #56 Revisioni

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Modifica dopo invio crea una nuova revisione; importi storici conservati | superato | tests/revisions.test.mjs, database/tests/0005_revisions_status.sql @ ffe87f3 |
| C2 Numero univoco in concorrenza | superato | database/tests/0005_concurrency.sh @ ffe87f3 |
| C3 PDF precedente identico conservato sul server | attende il proprietario | bucket Object Storage e migrazioni 0005/0006 |
| C4 Differenze tra revisioni e formato anno/numero | rinviato | alla 0.0.5: decisione di Gabriele del 21/12/2026: perimetro ridotto |

### #57 Area cliente

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Link non enumerabile, scadenza, revoca e revisione superata lato server; dati limitati | superato | tests/public-quote.test.mjs, database/tests/0008_client_area.sql, database/tests/security_004_public.sql @ ffe87f3 |
| C2 Accetta, rifiuta, domanda con consenso e orario; nessuna promessa di firma | superato | tests/browser/client-area.spec.ts @ ffe87f3 |
| C3 Revoca del link, «Aperto il» ed elenco delle risposte nell’app | **da fare** | RPC e servizio presenti; nell’app si vede solo lo stato Accettato/Rifiutato: nessun comando di revoca, data di apertura, nome o messaggio del cliente |
| C4 PDF scaricabile dalla pagina cliente | **da fare** | la pagina mostra il contenuto, non offre il PDF |
| C5 Testi di accettazione e informativa, ruolo myllo_public, variabili, limite WAF | attende il proprietario | legale, Neon, Vercel |
| C6 Firma col dito | rinviato | alla 0.0.5: decisione di Gabriele del 21/12/2026: perimetro ridotto |

### #58 Indici

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 1.000 clienti / 10.000 preventivi senza caricare tutti i JSON; ricerca e offline | superato | tests/quote-index.test.mjs, database/tests/0010_quote_index.sql @ ffe87f3 |
| C2 Budget LCP/INP misurati | **da fare** | docs/PERF-004-indice.md misura richieste e dati in Node, non LCP/INP |
| C3 QuoteSummary nelle liste (58b) e cache con sfratto | rinviato | alla 0.0.5: decisione di Gabriele del 21/12/2026: perimetro ridotto |
| C4 Indice attivo in produzione (migrazione 0010) | attende il proprietario | migrazioni su Neon (branch di prova, poi OK) |

### #59 Prezzi e IVA

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Arrotondamenti al centesimo e combinazioni; PDF, editor e server identici; nessuna aliquota forzata | superato | tests/price-generative.test.mjs, tests/pricing-consistency.test.mjs @ ffe87f3 |
| C2 Voci facoltative distinguibili | superato | tests/browser/e2e-004-mount.spec.ts @ ffe87f3 |
| C3 IVA per riga e opzioni alternative complete | rinviato | alla 0.0.5: decisione di Gabriele del 21/12/2026: perimetro ridotto |
| C4 Revisione commerciale e fiscale delle diciture | attende il proprietario | commercialista |

### #60 Consegna email

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Webhook duplicato o fuori ordine, rimbalzo, timeout; nessun dato personale nei log; Reply-To aziendale | superato | tests/resend-webhook.test.mjs, tests/send-quote-email.test.mjs, tests/delivery-timeline.test.mjs, database/tests/0009_delivery_events.sql @ ffe87f3 |
| C2 Mittente verificato, tracciamento disattivato, eventi webhook | attende il proprietario | pannello Resend e migrazione 0009 |
| C3 Preferenze di notifica e verifica del Reply-To con codice | rinviato | alla 0.0.5: decisione di Gabriele del 21/12/2026: perimetro ridotto |

### #61 Foto e allegati

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Accesso tra imprese negato; formato e dimensione; rete interrotta; nessuna foto locale persa; PDF | superato | tests/attachments-api.test.mjs, tests/attachments-queue.test.mjs, tests/attachments-migration.test.mjs, tests/browser/attachments.spec.ts @ ffe87f3 |
| C2 Bucket privato, CORS, credenziali e prova di sincronizzazione tra due dispositivi | attende il proprietario | Neon Object Storage, Vercel, dispositivi |
| C3 Cancellazione dei file eliminati dal server | **da fare** | job di purge non attivo (docs/RETENTION.md §3) |
| C4 Planimetrie PDF e galleria prima/dopo | rinviato | alla 0.0.5: decisione di Gabriele del 21/12/2026: perimetro ridotto |

### #62 Luogo dei lavori

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Indirizzo del lavoro nel preventivo, nel PDF e in Mappe, disponibile offline | superato | tests/work-site.test.mjs, database/tests/0005_work_site.sql @ ffe87f3 |
| C2 Scheda cantiere, più cantieri per cliente, permessi e archiviazione | rinviato | alla 0.0.5: decisione di Gabriele del 21/12/2026: perimetro ridotto |

### #63 Privacy e backup

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Inventario dei flussi, export e chiusura account | superato | tests/import-export.test.mjs, database/tests/0012_export_delete.sql @ ffe87f3 |
| C2 Restore provato su ambiente isolato con RPO/RTO reali | attende il proprietario | OK del proprietario e branch Neon |
| C3 Informativa, DPA, retention | attende il proprietario | consulente |
| C4 Cancellazione di allegati e dati derivati | **da fare** | coda presente, job di purge non attivo |

### #64 Promemoria

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Promemoria senza duplicati, date corrette con ora legale, scaduti visibili, .ics | superato | tests/follow-up.test.mjs, tests/browser/home-todo.spec.ts, database/tests/0011_follow_up.sql @ ffe87f3 |
| C2 Attività, assegnatari, notifiche push e digest | rinviato | alla 0.0.5: decisione di Gabriele del 21/12/2026: perimetro ridotto |
| C3 Promemoria attivi in produzione (migrazione 0011) | attende il proprietario | migrazioni su Neon (branch di prova, poi OK) |

### #65 Import/export

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Anteprima, errori per riga, doppioni, file non valido senza effetti, CSV injection, round trip | superato | tests/csv.test.mjs, tests/import-export.test.mjs, tests/browser/import-export.spec.ts @ ffe87f3 |
| C2 Export autorizzato e registrato | superato | tests/import-export.test.mjs @ ffe87f3 |
| C3 Zip dei PDF | rinviato | alla 0.0.5: decisione di Gabriele del 21/12/2026: perimetro ridotto |
| C4 «Scegli dalla rubrica» dove il telefono lo consente | attende il proprietario | prova su un telefono Android reale (in locale: src/pages/ImportExportScreen.tsx, tests/browser/import-export.spec.ts (nascosto dove non supportato) @ ffe87f3) |
| C5 Export registrato in produzione (migrazione 0012) | attende il proprietario | migrazioni su Neon (branch di prova, poi OK) |

### #66 Numeri in Home

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Tre numeri calcolati su fixture, apribili, stato senza dati leggibile | superato | tests/commercial-stats.test.mjs, tests/browser/home-todo.spec.ts @ ffe87f3 |
| C2 Pagina Andamento, conversione, filtri per periodo | rinviato | alla 0.0.5: decisione di Gabriele del 21/12/2026: perimetro ridotto |

### #67 Etichette inglesi

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Etichette inglesi di PDF e pagina cliente; numeri e tag invariati | superato | tests/i18n-en-004.test.mjs, tests/browser/client-area.spec.ts @ ffe87f3 |
| C2 Estrazione delle stringhe dell’interfaccia | rinviato | alla 0.0.5: decisione di Gabriele del 21/12/2026: perimetro ridotto |

### #68 Gate

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Note di rilascio e procedura di rollback provata in locale | superato | docs/RELEASE-NOTES-0.0.4.md, tests/compat-004 @ ffe87f3 |
| C2 Test 0.0.3 e suite verdi in CI | **da fare** | visual verde in CI; unico test browser rosso su 8af62fb corretto in ffe87f3, CI da rieseguire |
| C3 Demo su staging con dati fittizi e scenari su dispositivi | attende il proprietario | dispositivi e staging |
| C4 Versione 0.0.4 in UI e approvazione | attende il proprietario | proprietario |

### #69 Costi

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Stima di costo per impresa e soglie proposte | superato | docs/CAPACITY-004.md @ ffe87f3 |
| C2 Dati di fatturazione e piani Neon/Vercel/Resend | attende il proprietario | proprietario |
| C3 Load test su 1.000 imprese e misure p50/p95 | rinviato | alla 0.0.5: decisione di Gabriele del 21/12/2026: perimetro ridotto |

### #70 PWA

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Apertura offline, aggiornamento con bozza o coda in attesa, nessuna cache di dati, kill switch | superato | tests/pwa.test.mjs, tests/browser/pwa.spec.ts, tests/offline-platform.test.mjs @ ffe87f3 |
| C2 Installazione e rientro online su iPhone e Android | attende il proprietario | dispositivi reali |
| C3 Rilascio 0.0.3.1 | attende il proprietario | decisione del proprietario (in locale: tests/compat-004/d-offline-rollback.test.mjs @ ffe87f3) |

### #184 Passkey

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Valutazione passkey su iOS e Android | rinviato | alla 0.0.5: #184 spostata alla 0.0.5 (21/12/2026) |

### #185 Revoca dispositivo

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Revoca di una sessione e degli altri dispositivi in produzione; avvisi email; nuova verifica | attende il proprietario | dispositivi e account di prova (in locale: tests/browser/account-security.spec.ts @ ffe87f3) |

### #186 Verifiche rimandate dalla 0.0.3

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Verifiche su staging, dispositivi, accessibilità manuale e pannelli rimandate dalla 0.0.3 | attende il proprietario | proprietario |

## Limiti delle evidenze

- I test browser usano provider simulati; i test DB un PostgreSQL 16 locale senza Data API né JWT. Nessuna migrazione è stata applicata a Neon.
- Sicurezza: restano aperti A-01 (limite di richieste davanti all'area cliente) e A-08 (verifica su un branch Neon reale), vedi [SECURITY-REVIEW-004.md](SECURITY-REVIEW-004.md).
- La durata «preventivo semplice sotto i 5 minuti» del piano non è stata misurata con persone.

## Ordine per aprire il gate

1. CI verde sul commit pubblicato.
2. Decisioni del proprietario su 0.0.3.1 e sui criteri «da fare».
3. Testi, variabili e pannelli; prova delle migrazioni su branch Neon, poi produzione una alla volta ([MIGRATION-RUNBOOK-004.md](MIGRATION-RUNBOOK-004.md)).
4. Scenari su dispositivi e prova di ripristino.
5. `package.json` a 0.0.4, chiusura delle issue verificate, approvazione finale.

Note di rilascio: [RELEASE-NOTES-0.0.4.md](RELEASE-NOTES-0.0.4.md). Rollback: [ROLLBACK.md](ROLLBACK.md).
