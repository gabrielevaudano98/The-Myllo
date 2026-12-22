# Piano della milestone 0.0.4

Piano strutturato da pubblicare su #76. Base: studio Opus del 21 dicembre 2026 (`studio-004/01-architettura.md`, `02-icp.md`, `03-revisione-avversaria.md`, quest'ultimo autorevole per §4 e §5) e decisioni di Gabriele dello stesso giorno. Decisioni tecniche: [ADR 0011](adr/0011-impresa-e-ruoli.md), [ADR 0012](adr/0012-revisioni-e-stato.md), [ADR 0013](adr/0013-allegati-e-area-cliente.md). Contratto per il redesign: [UI-SLOTS-004](UI-SLOTS-004.md).

> Lo stato vivo è quello delle issue su GitHub (AGENTS.md). La colonna «Stato» qui sotto è un'istantanea al **22 dicembre 2026** (PR #196, build `ffe87f3`); il dettaglio per criterio è in [RELEASE-004-GATE.md](RELEASE-004-GATE.md). Le altre colonne restano il piano originale.

## Decisioni del proprietario (21 dicembre 2026)

- **Perimetro ridotto** approvato.
- **Due ruoli**: Titolare e Collaboratore; `viewer` riservato nel DB, non esposto.
- **#62** ridotta a «Indirizzo del lavoro» dentro il preventivo.
- **#64** ridotta a «Ricordami di richiamare».
- **#66** ridotta a 3 numeri in Home.
- **#67** ridotta alle sole etichette inglesi di PDF e link cliente.
- **#184** (passkey) spostata alla 0.0.5.

## Regole trasversali

- Nessuna migrazione in produzione senza OK esplicito di Gabriele, una alla volta, con branch Neon di protezione e conteggi prima/dopo. Prima: cluster locale con proprietario non superuser e branch Neon con Data API vero.
- Ogni pacchetto: worktree e branch propri, prenotazione nel registry `coordination/claims` con i path esatti, gate di AGENTS.md completo, `Refs #N` senza parole di chiusura per lavoro parziale, revisore separato (Opus) per DB, sicurezza e soldi.
- Nessun pacchetto tocca i file del thread di redesign (scheda cliente, editor, barra superiore) né quelli di PR #190 (Impostazioni) né le icone (#189) fino al loro merge. Le baseline PNG si rigenerano solo nel PR di integrazione di fine onda.
- Chi lavora da solo non deve vedere nulla di nuovo che riguardi l'impresa.

## Issue della milestone

Legenda stato: **In PR** (codice in PR #196 con test; resta aperta fino alla verifica del proprietario), **In PR, con lacune** (almeno un criterio non soddisfatto), **Verifica manuale** (solo prove con persone o dispositivi), **Rinviata** (spostata per decisione esplicita), **Chiusa**.

| Issue | MVP 0.0.4 (dopo la riduzione) | Rinviato alla 0.0.5 | Onda / pacchetto | Dipende da | Stato | Serve il proprietario |
|---|---|---|---|---|---|---|
| #52 Ciclo commerciale | 4 stati (Bozza, Inviato, Accettato, Rifiutato) in tabella separata; Scaduto calcolato in ora italiana; «Togli dalla lista»; motivo di rifiuto rapido; stato automatico da invio, condivisione e link | stato «Pronto», riapertura con motivo per ruoli | 1 · P1-C (dominio, DB, componenti); 3 · P3-A (montaggio) | P0-B, P1-A | In PR | OK migrazione 0005 |
| #53 Listino | «I miei prezzi»: salva dalla riga, ricerca all'inserimento, unità m²/ml/ora/cad./a corpo, costo interno facoltativo, disattiva se usato, import CSV del listino (Excel italiano) | materiali, listini multipli | 2 · P2-C; 3 · P3-A | P1-A, P1-D | In PR | OK migrazione 0007 |
| #54 Modelli | Duplica preventivo (stesso o altro cliente), Duplica stanza scopribile, Salva come modello / Nuovo da modello con anteprima «cosa verrà copiato», nessun dato del cliente copiato | modelli preimpostati per mestiere | 2 · P2-C | P1-A, P1-D | In PR | — |
| #55 Impresa e ruoli | Impresa creata in automatico e condivisibile; migrazione unica 0004 con policy sostituite; Titolare/Collaboratore; inviti con link monouso; Togli accesso con pulizia locale; scope IndexedDB per impresa; invisibile per chi lavora da solo | ruolo «sola lettura senza prezzi», cambio impresa visibile | 0 · P0-C, P0-D; 1 · P1-A (DB), P1-B (client); 2 · P2-D (UI); 3 · P3-A; 4 · P4-A | P0-C, P0-B | In PR | OK migrazione 0004; prove con due account su dispositivi reali |
| #56 Revisioni | Revisione = verbale di ciò che è stato inviato (anche offline, con `diverged`); snapshot senza byte; numerazione per impresa sulla colonna `quote_number` esistente, numeri esistenti invariati; PDF caricato e fissato; guardia anti-downgrade `schemaVersion` | differenze tra revisioni, formato «anno/numero» | 0 · P0-D; 1 · P1-C; 3 · P3-A | P0-B, P1-A | In PR | OK migrazione 0005; consulente: retention delle revisioni inviate |
| #57 Area cliente | Link per revisione; Accetto / Rifiuto / Ho una domanda; «Aperto il» senza falsi positivi; revisione superata; WhatsApp · Copia link · Email; funzione con ruolo dedicato e schema non esposto; limite persistente; nessuna promessa di firma qualificata | firma col dito | 0 · P0-D, P0-E; 2 · P2-A; 3 · P3-A; 4 · P4-A | P1-C, P1-E | In PR, con lacune | ruolo `myllo_public`, variabili Vercel, piano Vercel (WAF), testi legali di accettazione e informativa |
| #58 Indici | 58a: colonne indice (`net_cents`, `gross_cents`, oggetto, `updated_at`) e liste senza `quote_data`, ricerca per cliente/oggetto/numero/indirizzo/telefono; 58b: `QuoteSummary` nelle liste dopo il redesign | cache dei dettagli con sfratto | 2 · P2-F (58a); 3 · P3-E (58b, slitta alla 0.0.5 se il redesign tarda) | P1-B, P1-C, P1-D; P3-A per 58b | In PR, con lacune (LCP/INP) | OK migrazione 0009 |
| #59 Prezzi e IVA | IVA per preventivo (esclusa, aliquota 22/10/4/altra, forfettario con dicitura), sconto €/%, arrotonda, validità, acconto/saldo calcolati al centesimo, voci facoltative, unità `per_m`/`per_piece`; stesso dominio in editor, PDF e server; preventivi 0.0.3 identici | IVA per riga, opzioni A/B complete | 1 · P1-D; 3 · P3-A; 4 · P4-C (etichette EN) | P0-A | In PR | commercialista: diciture IVA e forfettario |
| #60 Consegna email | Cronologia «Inviato → Consegnato / Non consegnato»; webhook con deduplica; link + PDF; mittente «Impresa X tramite Myllo»; Reply-To aziendale; limite persistente per impresa; tracciamento disattivato | preferenze di notifica, verifica Reply-To con codice | 2 · P2-B; 3 · P3-A | P2-A, P1-C | In PR | configurazione Resend (mittente, eventi) |
| #61 Allegati | Neon Object Storage dopo lo spike; foto fuori dal JSON; coda di upload visibile; didascalia; «Visibile al cliente / Solo per te»; migrazione lato client senza perdita; foto remote nel PDF | planimetrie PDF, galleria prima/dopo | 0 · P0-E; 1 · P1-E; 2 · P2-E; 3 · P3-A | P0-B, P0-E, P1-A | In PR, con lacune (purge) | abilitare Object Storage e bucket, credenziali su Vercel, costi |
| #62 Cantieri | **Ridotta**: «Indirizzo del lavoro» e note pratiche dentro il preventivo, «Luogo dei lavori» nel PDF, «Apri in Mappe»; nessuna tabella | scheda Cantiere, tabella `sites`, lavori da fare | 3 · P3-C | P1-D (proprietà di `pdfService.ts`) | In PR | — |
| #63 Privacy e backup | «I tuoi dati» (export, dove sono, chiudi account spiegato); inventario dei flussi; retention; restore provato snapshot → branch con RPO/RTO reali | DPA e informativa definitivi | 3 · P3-D (UI), P3-F (documenti, drill) | P1-A…P2-A | In PR, con lacune (purge) | snapshot schedulati o PITR più lungo; consulente per DPA, informativa e retention |
| #64 Promemoria | **Ridotta**: «Ricordami di richiamare tra 3/7 giorni» all'invio (`follow_up_on` su `quote_status`), Rimanda, lista «Da fare» in Home, scadenze entro 3 giorni, chiusura automatica ad Accettato/Rifiutato, `.ics` | tabella attività, assegnatari, push, digest | 3 · P3-B | P1-C, P2-B, P2-F | In PR | OK migrazione 0010 |
| #65 Import/export | Import clienti CSV con anteprima e duplicati; «Scegli dalla rubrica» dove disponibile; export CSV (escape corretto, numeri come numeri) e JSON completo; audit | zip dei PDF | 2 · P2-C (`csv.ts`, listino); 3 · P3-D | P2-C, P3-B | In PR | — |
| #66 Dashboard | **Ridotta**: 3 numeri tappabili in Home (Da inviare, In attesa, Accettati del mese IVA esclusa) | pagina «Andamento», conversione | 3 · P3-B | P1-C, P2-F | In PR | — |
| #67 Localizzazione | **Ridotta**: etichette inglesi corrette (IVA, acconto, validità, totale) in PDF e link cliente, con test | estrazione stringhe UI | 4 · P4-C | P1-D, P2-A | In PR | — |
| #68 Gate 0.0.4 | 4 scenari ICP end-to-end: (1) Android, offline a metà, WhatsApp; (2) due utenti, listino importato, cantiere → PC; (3) 60 righe, IVA 10%, acconto, 3 revisioni, accettazione dal link giusto; (4) forfettario, voce facoltativa, link da iPhone. Preventivo semplice < 5 minuti; matrice build; rollback provato | — | 4 · P4-B, P4-D | tutte | In corso: gate non superato | approvazione finale, dispositivi reali, demo su staging |
| #69 Costi | **Ridotta**: stima del costo per impresa attiva (foto, email, storage) in un documento | load test su 1.000 imprese | 3 · P3-F | P1-E, P2-A | In PR (stima dei costi) | dati di fatturazione Neon/Vercel/Resend |
| #70 PWA | Service worker scritto a mano con kill switch; `sw.js` senza cache; aggiornamento mai durante una modifica o con coda pendente; guida d'installazione dopo il primo preventivo; nessuna registrazione in Capacitor; IndexedDB v3 rilasciato prima come 0.0.3.1 | notifiche push | 0 · P0-B; 1 · P1-F | P0-B | In PR | OK al rilascio 0.0.3.1; prove su iPhone e Android |
| #184 Passkey | — | valutazione passkey («Accedi con impronta o volto») | — | — | Rinviata alla 0.0.5 | — |
| #185 Revoca dispositivo | Verifica manuale in produzione di revoca singola, uscita dagli altri dispositivi, avvisi; collegamento con «Togli accesso» | avvisi avanzati | verifica nel gate (P4-D) | P1-B | Verifica manuale | dispositivi reali e account di prova |
| #186 Verifiche rimandate dalla 0.0.3 | Staging, dispositivi, accessibilità manuale, pannelli dei provider | — | fuori dai pacchetti, in parallelo | — | Verifica manuale | tutte le voci (persone, dispositivi, pannelli) |
| #188 Impostazioni | Thread dedicato (PR #190); dopo il merge un solo pacchetto monta le sezioni 0.0.4 (Collaboratori, Documento e condizioni, Invio email, I miei prezzi, I tuoi dati) | — | thread separato; montaggio in P3-A | — | Chiusa (PR #190) | revisione e merge di PR #190 |
| #189 Logo | Thread dedicato; possiede icone e `manifest.webmanifest › icons` | — | thread separato | — | Chiusa (PR #193) | scelta del marchio |
| #76 Master plan | Questo piano, ADR 0011–0013, contratto di slot | — | 0 · P0-D | — | In corso | accettazione del piano e del contratto di slot |

Nota: #187 è il PR del gate 0.0.3 (già in main), non una issue della milestone.

## Onde e pacchetti

Massimo 6 pacchetti paralleli per onda. Ordine di merge dentro l'onda indicato dove conta.

### Onda 0 — Contratti, piattaforma e spike

| Pacchetto | Issue | Contenuto | Modello |
|---|---|---|---|
| P0-A Tipi e rotte | #76 | solo aggiunte a `types.ts` (nessun cambio a `Client.quotes`), rotte `catalog`, `invite`, `import-export`, pagine segnaposto | Sonnet (rev. Opus) |
| P0-B Piattaforma offline | #70, #61 | IndexedDB v3 con store generici, registro operazioni, `localStore`, compatibilità coda v1; rilascio 0.0.3.1 | Opus |
| P0-C Toolchain DB | #55, #56 | cluster di verifica con proprietario non superuser, test SQL, README migrazioni, runbook branch di protezione e roll-forward, prova su branch Neon | Sonnet |
| P0-D Contratto di slot e ADR | #76, #55, #56, #57, #61 | ADR 0011–0013, `UI-SLOTS-004.md`, questo piano | Opus |
| P0-E Spike provider | #61, #57, #69 | Object Storage (PUT/POST firmati, CORS, HEAD, branch), RPC e grant via Data API, limiti Vercel, host CSP | Sonnet |

Uscita: 0.0.3.1 in produzione (solo IndexedDB v3), contratti in main, proprietario interpellato sui punti della sezione «Cosa serve dal proprietario».

### Onda 1 — Fondazioni e valore economico

P1-A Impresa DB (0004, #55) → P1-B Impresa client (#55) → P1-C Revisioni e stato (0005, #56 #52) → P1-E Storage (0006, #61, solo se lo spike è verde); in parallelo e indipendenti: P1-D Prezzi e IVA (#59), P1-F PWA (#70). Prova d'integrazione 0004+0005+0006 su branch Neon con Data API vero prima di chiedere l'OK di produzione.

### Onda 2 — Funzioni commerciali

P2-A Area cliente (0008, #57), P2-B Consegna email (#60), P2-C Listino e modelli (0007, #53 #54 #65-listino), P2-D Collaboratori UI (#55), P2-E Foto (#61), P2-F Indice server (0009, #58a).

### Onda 3 — Montaggio e operatività (dopo il merge del redesign e di PR #190)

P3-A Montaggio negli slot (editor, scheda cliente, Impostazioni), P3-B Home «Da fare» e 3 numeri (0010, #64 #66), P3-C Indirizzo del lavoro (#62), P3-D Import/export e «I tuoi dati» (#65 #63), P3-E Indice client (#58b, dopo P3-A), P3-F Privacy, backup, costi (#63 #69).

### Onda 4 — Qualità e gate

P4-A Revisione di sicurezza (autore diverso), P4-B Matrice build e rollback, P4-C Etichette EN (#67), poi P4-D Gate 0.0.4 (#68) con evidenze, release notes e versione.

## Migrazioni

Numerazione prevista il 21 dicembre; quella effettiva (0004–0012) è in [database/migrations/README.md](../database/migrations/README.md).

| N. | Contenuto | Onda |
|---|---|---|
| 0004 | imprese, membri (`owner/member/viewer`), inviti, audit; `workspace_id` + backfill; **policy sostituite** nella stessa transazione; FK e cestino su impresa; `company_settings.workspace_id`; invii su membership; RPC inviti; `myllo_schema_info()`; flag inviti spento | 1 |
| 0005 | numerazione per impresa su `quote_number`; `quote_status`; `quote_revisions` senza byte; `quote_events`; RPC registra/transizione/purge; guardia anti-downgrade | 1 |
| 0006 | `attachments` (chiave opaca, `pinned`), `myllo_attachment_ready`, ruolo `myllo_maintenance` | 1 |
| 0007 | listino e modelli | 2 |
| 0008 | schema `myllo_public_api` non esposto, share, risposte, throttle, ruolo `myllo_public`, eventi di consegna | 2 |
| 0009 | colonne indice e indici | 2 |
| 0010 | `follow_up_on`, eventi di export, RPC elimina impresa | 3 |

La migrazione «contract» 0013 del piano iniziale è eliminata (ADR 0011).

## Cosa serve dal proprietario

Da chiedere prima dell'onda 1, salvo dove indicato.

1. **Prodotto e legale**: retention delle revisioni inviate e delle risposte del cliente dopo l'eliminazione (consulente); testo «Accetto il preventivo» e informativa per il link cliente («Aperto il» è un trattamento); diciture IVA e forfettario predefinite (commercialista).
2. **Neon**: OK alle migrazioni 0004–0010 in produzione una per volta con branch di protezione; snapshot schedulati o PITR più lungo (oggi 6 ore); abilitazione Object Storage e bucket dopo lo spike; ruoli `myllo_public` e `myllo_maintenance`; configurazione del Data API (schemi esposti, ruolo anonimo disattivato).
3. **Vercel**: variabili `AWS_*`, `ATTACHMENTS_BUCKET`, `PUBLIC_DATABASE_URL`, `MAINTENANCE_DATABASE_URL`, `PUBLIC_IP_HMAC_SECRET`; verifica del piano (numero di funzioni, Cron, WAF).
4. **Resend**: mittente «X tramite Myllo», tracciamento disattivato, eventi webhook aggiuntivi.
5. **Coordinamento**: data di merge di PR #190 e del redesign di scheda cliente, editor e barra superiore; accettazione del contratto di slot sulla issue #76.
6. **Dispositivi e account**: Android di fascia media, iPhone, due account di prova su branch per gli scenari del gate, #185 e #186.

## Rischi principali e mitigazioni

| Rischio | Mitigazione |
|---|---|
| Iniezione fra imprese durante la migrazione (R-01) | policy sostituite nella stessa transazione della 0004, guardia di membership, test ostili |
| Due numeri per lo stesso preventivo (R-04) | numerazione per impresa sulla colonna esistente |
| Purge bloccato dalle revisioni immutabili (R-03) | DELETE solo via RPC di purge, dipendenti in cascata |
| Downgrade silenzioso v2 → v1 da build vecchie (R-10) | guardia nel DB, `schemaVersion` mai abbassato, `min_client_version` |
| Rollback che lascia l'archivio locale illeggibile (R-18) | IndexedDB v3 rilasciato da solo come 0.0.3.1 |
| Conflitti di file con redesign e Impostazioni (R-05, R-19, R-20) | contratto di slot, montaggio unico in P3-A, #58 spezzata |
| Storage non conforme alle ipotesi (R-14) | spike prima del codice, adapter sostituibile |
| Endpoint pubblico senza limiti reali (R-15) | schema non esposto, ruolo dedicato, limite persistente in DB |
