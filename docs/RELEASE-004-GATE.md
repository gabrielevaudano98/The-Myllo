# Gate di rilascio 0.0.4 (#68)

**Esito al 24 dicembre 2026: NON SUPERATO.** Build provato: `ffe87f3` (PR #196); PDF cliente e misure LCP/INP sui commit successivi; `main` è a `912638a` (PR #201–#204) senza una nuova CI. Produzione: migrazioni 0004–0013 applicate, foto sul server accese, inviti accesi e provati con due account il 23/12, pagina cliente in sola lettura accesa solo per prove interne. Fonte dello stato: [`release-evidence/0.0.4.json`](release-evidence/0.0.4.json); le tabelle qui sotto ne sono un'istantanea.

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
| Suite automatica completa (`automated-suite`) | da fare | CI verde solo su 5db83b2; `main` (912638a, PR #201–#204) e i rami successivi non hanno ancora una CI verde |
| Scenari ICP nel browser (`e2e-icp-scenarios`) | superato | tests/browser/e2e-004-mount.spec.ts @ ffe87f3 (provider simulati; parti su dispositivi in devices-staging) |
| Migrazioni 0004–0016 in locale (`migrations-local`) | superato | npm run test:migrations ALL OK con 0004–0013, 0015 e 0016 @ dbe9ca8, 24/12 |
| Matrice build e rollback (`build-rollback-matrix`) | superato | tests/compat-004 21/21 @ ffe87f3 |
| Revisione di sicurezza (`security-review`) | superato | docs/SECURITY-REVIEW-004.md, tests/security-004, database/tests/security_004_*.sql @ ffe87f3; aperto A-01 (rate limit WAF), A-08 (verifica su Neon) |
| Note di rilascio (`release-notes`) | superato | docs/RELEASE-NOTES-0.0.4.md, aggiornate al 24/12 |
| Piano di rollback (`rollback-plan`) | superato | docs/ROLLBACK.md, tests/compat-004 |
| Migrazioni su Neon (`neon-migrations`) | superato | 0004–0012 il 22/12, poi 0013 ([NEON-BRANCH-TEST-004.md](NEON-BRANCH-TEST-004.md)); **0015 da applicare** |
| Pannelli Neon, Vercel, Resend (`provider-settings`) | attende il proprietario | Neon, Vercel, Resend |
| Testi legali e fiscali (`legal-fiscal-texts`) | attende il proprietario | consulente e commercialista |
| Dispositivi reali e staging (`devices-staging`) | attende il proprietario | Android, iPhone, due account |
| Prova di ripristino (`restore-drill`) | attende il proprietario | OK del proprietario (docs/BACKUP-RESTORE.md §5) |
| Versione 0.0.4 (`version-bump`) | attende il proprietario | 0.0.3.1 e package.json 0.0.4 |
| Approvazione finale (`owner-approval`) | attende il proprietario | Gabriele |

## Cosa manca, oltre al proprietario

Restano «da fare»: CI verde sul commit da rilasciare (`automated-suite`, #68 C2), #56 C3 (PDF inviato conservato: codice pronto, manca il merge, la 0015 in produzione e una prova reale) e #57 C2 (accettazione online: la pagina cliente oggi è di sola lettura). Da sapere prima dell’approvazione:

- #58 C2 — in Fast 3G l’accesso è sceso a 2,25 s (era 4,1) e la Home riaperta con i dati sul dispositivo si mostra in 0,79 s, nei budget; la Home al primo avvio senza nulla sul dispositivo è scesa a 3,38 s (era 8,5) ma resta oltre i 2,5 s ([PERF-004-web-vitals.md](PERF-004-web-vitals.md)). Accettare questo residuo o chiedere il passo successivo è una decisione del proprietario.
- I commit dopo 5db83b2 vanno verificati in CI.
- #57 C2 non è più superato: dal PR #202 la pagina cliente è di sola lettura. Serve la fase 2 (dopo i testi legali) oppure un rinvio deciso dal proprietario.

## Criteri per issue

### #52 Ciclo commerciale

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Transizioni autorizzate e registrate; invio distinto da accettazione | superato | tests/lifecycle.test.mjs, database/tests/0005_revisions_status.sql @ ffe87f3 |
| C2 Scadenze esatte in ora italiana, revisioni compatibili | superato | tests/lifecycle.test.mjs, tests/revisions.test.mjs @ ffe87f3 |
| C3 Lista e Home coerenti con lo stato | superato | tests/commercial-stats.test.mjs, tests/browser/home-todo.spec.ts @ ffe87f3 |
| C4 Stato «Pronto» e riapertura con motivo per ruoli | rinviato | alla 0.0.5: decisione di Gabriele del 21/12/2026: perimetro ridotto |
| C5 Stati attivi in produzione (migrazione 0005) | superato | produzione, 22/12 20:06–20:12 UTC ([NEON-BRANCH-TEST-004.md](NEON-BRANCH-TEST-004.md) «Produzione») |

### #53 I miei prezzi

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Inserimento rapido e ricerca; il cambio prezzo non tocca i documenti | superato | tests/catalog.test.mjs, tests/browser/catalog.spec.ts @ ffe87f3 |
| C2 Import/export CSV del listino e disattivazione delle voci usate | superato | tests/catalog.test.mjs, tests/browser/catalog.spec.ts @ ffe87f3 |
| C3 Materiali e listini multipli | rinviato | alla 0.0.5: decisione di Gabriele del 21/12/2026: perimetro ridotto |
| C4 Listino attivo in produzione (migrazione 0007) | superato | produzione, 22/12 20:06–20:12 UTC ([NEON-BRANCH-TEST-004.md](NEON-BRANCH-TEST-004.md) «Produzione») |

### #54 Modelli

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Nuovo da modello e duplicazione; nessun dato del cliente copiato; moduli compatibili | superato | tests/templates.test.mjs, tests/browser/e2e-004-mount.spec.ts @ ffe87f3 |
| C2 Modelli preimpostati per mestiere | superato | tests/sites-004.test.mjs, tests/browser/template-starters.spec.ts @ dbe9ca8 (riportato nella 0.0.4 da Gabriele il 24/12) |
| C3 Modelli attivi in produzione (migrazione 0007) | superato | produzione, 22/12 20:06–20:12 UTC ([NEON-BRANCH-TEST-004.md](NEON-BRANCH-TEST-004.md) «Produzione») |

### #55 Impresa e ruoli

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Matrice ruoli e isolamento A/B (dati, storage, cache, export, API) in locale | superato | database/tests/security_004_isolation.sql, tests/roles-matrix.test.mjs, tests/workspace-scope.test.mjs, tests/attachments-api.test.mjs @ ffe87f3 |
| C2 Inviti con scadenza, revoca, cambio impresa; nessun ruolo elevato dal client | superato | tests/members.test.mjs, tests/browser/invite.spec.ts, database/tests/0004_workspaces.sql @ ffe87f3 |
| C3 Ruolo di sola lettura | rinviato | alla 0.0.5: decisione di Gabriele del 21/12/2026: perimetro ridotto |
| C4 Migrazione dello storico verificata sui dati di produzione (0004) | superato | produzione, 22/12 20:06–20:12 UTC ([NEON-BRANCH-TEST-004.md](NEON-BRANCH-TEST-004.md) «Produzione») |
| C5 Prova con due account su dispositivi reali | superato | inviti accesi in produzione e provati dal proprietario con due account il 23/12 (esito riferito; nessun registro nel repo) |

### #56 Revisioni

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Modifica dopo invio crea una nuova revisione; importi storici conservati | superato | tests/revisions.test.mjs, database/tests/0005_revisions_status.sql @ ffe87f3 |
| C2 Numero univoco in concorrenza | superato | database/tests/0005_concurrency.sh @ ffe87f3 |
| C3 PDF precedente identico conservato sul server | da fare | codice pronto fuori da main: coda allegati `revision_pdf` e migrazione 0015; tests/revision-pdf.test.mjs, database/tests/0015_revision_pdf.sql. Mancano merge, 0015 in produzione, aggancio in QuoteEditor e prova reale |
| C4 Differenze tra revisioni e formato anno/numero | rinviato | alla 0.0.5: decisione di Gabriele del 21/12/2026: perimetro ridotto |

### #57 Area cliente

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Link non enumerabile, scadenza, revoca e revisione superata lato server; dati limitati | superato | tests/public-quote.test.mjs, database/tests/0008_client_area.sql, database/tests/security_004_public.sql @ ffe87f3 |
| C2 Accetta, rifiuta, domanda con consenso e orario; nessuna promessa di firma | da fare | non più superato: dal PR #202 (fase 1 legale) la pagina è di sola lettura, accesa solo per prove interne; accetta/rifiuta online in fase 2 dopo i testi legali, o rinvio deciso dal proprietario |
| C3 Revoca del link, «Aperto il» ed elenco delle risposte nell’app | superato | tests/client-link.test.mjs, tests/browser/client-link.spec.ts @ 87f701e |
| C4 PDF scaricabile dalla pagina cliente | superato | tests/public-pdf.test.mjs, tests/browser/client-area.spec.ts @ 4c60995; il PDF nasce nel browser dai soli dati della pagina: senza indirizzo del cliente, luogo dei lavori e foto, testi dell’impresa non tradotti |
| C5 Testi di accettazione e informativa, ruolo myllo_public, variabili, limite WAF | attende il proprietario | ruolo `myllo_public` (0008) e accordo sui dati (0013) in produzione, pagina accesa per prove interne (PR #201–#204); mancano testi e limite WAF |
| C6 Firma col dito | rinviato | alla 0.0.5: decisione di Gabriele del 21/12/2026: perimetro ridotto |

### #58 Indici

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 1.000 clienti / 10.000 preventivi senza caricare tutti i JSON; ricerca e offline | superato | tests/quote-index.test.mjs, database/tests/0010_quote_index.sql @ ffe87f3 |
| C2 Budget LCP/INP misurati | superato | [PERF-004-web-vitals.md](PERF-004-web-vitals.md) @ 78f2971: accesso 2,25 s, Home riaperta 0,79 s, pagina cliente 2,05 s, INP nei limiti; **Home al primo avvio senza dati 3,38 s, oltre il budget** |
| C3 QuoteSummary nelle liste (58b) e cache con sfratto | rinviato | alla 0.0.5: decisione di Gabriele del 21/12/2026: perimetro ridotto |
| C4 Indice attivo in produzione (migrazione 0010) | superato | produzione, 22/12 20:06–20:12 UTC ([NEON-BRANCH-TEST-004.md](NEON-BRANCH-TEST-004.md) «Produzione») |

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
| C2 Mittente verificato, tracciamento disattivato, eventi webhook | attende il proprietario | pannello Resend (migrazione 0009 in produzione) |
| C3 Preferenze di notifica e verifica del Reply-To con codice | rinviato | alla 0.0.5: decisione di Gabriele del 21/12/2026: perimetro ridotto |

### #61 Foto e allegati

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Accesso tra imprese negato; formato e dimensione; rete interrotta; nessuna foto locale persa; PDF | superato | tests/attachments-api.test.mjs, tests/attachments-queue.test.mjs, tests/attachments-migration.test.mjs, tests/browser/attachments.spec.ts @ ffe87f3 |
| C2 Bucket privato, CORS, credenziali e prova di sincronizzazione tra due dispositivi | attende il proprietario | storage foto attivo in produzione; manca la prova tra due dispositivi reali |
| C3 Cancellazione dei file eliminati dal server | superato | tests/maintenance-purge.test.mjs, database/tests/0012_attachment_purge.sql @ 87f701e (storage simulato; in produzione servono le variabili; migrazione 0012 applicata) |
| C4 Galleria prima/dopo e pagina nel PDF | da fare | galleria, segni e dati della pagina PDF @ dbe9ca8 (tests/sites-004.test.mjs, tests/browser/before-after.spec.ts); pagina disegnata in pdfService dopo gli allegati (tests/pdf-before-after.test.mjs); manca il selettore nella foto della stanza (thread editor) |
| C5 Planimetrie PDF | rinviato | alla 0.0.5: decisione di Gabriele del 21/12/2026 (il 24/12 è rientrata solo la galleria) |

### #62 Luogo dei lavori

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Indirizzo del lavoro nel preventivo, nel PDF e in Mappe, disponibile offline | superato | tests/work-site.test.mjs, database/tests/0005_work_site.sql @ ffe87f3 |
| C2 Scheda cantiere, più cantieri per cliente, permessi e archiviazione | attende il proprietario | fatto @ dbe9ca8: migrazione 0016 (database/tests/0016_work_sites.sql, test:migrations ALL OK), tests/sites-004.test.mjs, tests/browser/work-sites.spec.ts; serve applicare la 0016 su Neon; sezione «Cantieri» in scheda cliente e scelta del cantiere nel preventivo da montare nei rispettivi thread |

### #63 Privacy e backup

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Inventario dei flussi, export e chiusura account | superato | tests/import-export.test.mjs, database/tests/0012_export_delete.sql @ ffe87f3 |
| C2 Restore provato su ambiente isolato con RPO/RTO reali | attende il proprietario | OK del proprietario e branch Neon |
| C3 Informativa, DPA, retention | attende il proprietario | consulente |
| C4 Cancellazione di allegati e dati derivati | superato | tests/maintenance-purge.test.mjs, database/tests/0012_attachment_purge.sql @ 87f701e (storage simulato; in produzione servono le variabili; migrazione 0012 applicata) |

### #64 Promemoria

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Promemoria senza duplicati, date corrette con ora legale, scaduti visibili, .ics | superato | tests/follow-up.test.mjs, tests/browser/home-todo.spec.ts, database/tests/0011_follow_up.sql @ ffe87f3 |
| C2 Attività, assegnatari, notifiche push e digest | rinviato | alla 0.0.5: decisione di Gabriele del 21/12/2026: perimetro ridotto |
| C3 Promemoria attivi in produzione (migrazione 0011) | superato | produzione, 22/12 20:06–20:12 UTC ([NEON-BRANCH-TEST-004.md](NEON-BRANCH-TEST-004.md) «Produzione») |

### #65 Import/export

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Anteprima, errori per riga, doppioni, file non valido senza effetti, CSV injection, round trip | superato | tests/csv.test.mjs, tests/import-export.test.mjs, tests/browser/import-export.spec.ts @ ffe87f3 |
| C2 Export autorizzato e registrato | superato | tests/import-export.test.mjs @ ffe87f3 |
| C3 Zip dei PDF | rinviato | alla 0.0.5: decisione di Gabriele del 21/12/2026: perimetro ridotto |
| C4 «Scegli dalla rubrica» dove il telefono lo consente | attende il proprietario | prova su un telefono Android reale (in locale: src/pages/ImportExportScreen.tsx, tests/browser/import-export.spec.ts (nascosto dove non supportato) @ ffe87f3) |
| C5 Export registrato in produzione (migrazione 0012) | superato | produzione, 22/12 20:06–20:12 UTC ([NEON-BRANCH-TEST-004.md](NEON-BRANCH-TEST-004.md) «Produzione») |

### #66 Numeri in Home

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Tre numeri calcolati su fixture, apribili, stato senza dati leggibile | superato | tests/commercial-stats.test.mjs, tests/browser/home-todo.spec.ts @ ffe87f3 |
| C2 Pagina Andamento, conversione, filtri per periodo | superato | tests/sites-004.test.mjs, tests/browser/andamento.spec.ts @ dbe9ca8 (route #/andamento, solo Titolare; link dalla Home da montare) |

### #67 Etichette inglesi

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Etichette inglesi di PDF e pagina cliente; numeri e tag invariati | superato | tests/i18n-en-004.test.mjs, tests/browser/client-area.spec.ts @ ffe87f3 |
| C2 Estrazione delle stringhe dell’interfaccia | rinviato | alla 0.0.5: decisione di Gabriele del 21/12/2026: perimetro ridotto |

### #68 Gate

| Criterio | Stato | Evidenza, motivo o destinazione |
|---|---|---|
| C1 Note di rilascio e procedura di rollback provata in locale | superato | docs/RELEASE-NOTES-0.0.4.md (24/12), docs/ROLLBACK.md, tests/compat-004 @ ffe87f3 |
| C2 Test 0.0.3 e suite verdi in CI | da fare | CI verde solo su 5db83b2: serve sul commit da rilasciare |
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

- I test browser usano provider simulati; i test DB un PostgreSQL 16 locale senza Data API né JWT. Data API e JWT reali solo nella prova su branch Neon ([NEON-BRANCH-TEST-004.md](NEON-BRANCH-TEST-004.md)).
- Sicurezza: restano aperti A-01 (limite di richieste davanti all'area cliente) e A-08 (verifica su un branch Neon reale), vedi [SECURITY-REVIEW-004.md](SECURITY-REVIEW-004.md).
- La durata «preventivo semplice sotto i 5 minuti» del piano non è stata misurata con persone.

## Ordine per aprire il gate

1. CI verde sul commit pubblicato.
2. Decisioni del proprietario su 0.0.3.1 e sull’LCP della Home al primo avvio senza dati.
3. Migrazione 0015 (con il merge del PDF inviato), testi, variabili e pannelli (0004–0013 sono già in produzione).
4. Scenari su dispositivi e prova di ripristino.
5. `package.json` a 0.0.4, chiusura delle issue verificate, approvazione finale.

Note di rilascio: [RELEASE-NOTES-0.0.4.md](RELEASE-NOTES-0.0.4.md). Rollback: [ROLLBACK.md](ROLLBACK.md).
