# Myllo · Architettura e revisione

## Ambito e stato

Decisioni e rilevazione del codice su `main` `9def36d172b44a4bbcbc589ea6b504abd48387d3` (dopo #159). I diagrammi descrivono il percorso **attuale**, non il collaudo di servizi esterni; le decisioni target e le tappe residue sono distinte sotto. #27 definisce l'architettura, non certifica automaticamente i ticket di implementazione, la 0.0.2 o la 0.0.3. GitHub resta la fonte dello stato delle issue.

Myllo è un monolite modulare React/TypeScript/Vite, con poche funzioni Vercel sullo stesso prodotto. SessionProvider → Workspace per identità → useClientData → IndexedDB e Neon Data API. Il browser usa la sessione Neon. Il server Vercel controlla la visibilità di cliente e preventivo con lo stesso token e ricava il destinatario dal cliente. La chiave Resend è solo server.

### Contesto (C4, livello 1)

```mermaid
flowchart LR
  P["Professionista / impresa"] -->|Web o app Capacitor| M["Myllo"]
  M -->|"Accesso, sessione"| A["Neon Auth"]
  M -->|"Archivio aziendale, RLS"| D["Neon Data API / PostgreSQL"]
  M -->|"Invio server-side"| R["Resend"]
  R -->|"Consegna email (esito distinto dall'accettazione)"| C["Cliente destinatario"]
  M -->|"PDF scaricato o condiviso"| C
  M -->|"Testi da tradurre, quando richiesto"| T["Servizio traduzione tramite API Vercel"]
```

Trust boundary: il cliente destinatario non accede al workspace del professionista. Il browser è un chiamante non fidato per le API; autorizzazione e segreti dei provider non dipendono da controlli React. Nessun nuovo provider di accesso viene introdotto qui.

### Container (C4, livello 2)

```mermaid
flowchart TD
  subgraph Device["Dispositivo / origine web"]
    UI["React: App, Workspace, feature UI"]
    State["SessionContext, useClientData, writer, router"]
    Domain["Domain puro e contratti dati"]
    Service["Services / adapter Neon"]
    IDB[("IndexedDB per identità: clienti, preventivi, impostazioni, foto, outbox")]
    PDF["Generatore locale PDF lazy-loaded"]
    UI --> State
    UI --> Domain
    State --> Domain
    State --> Service
    Service --> IDB
    UI --> PDF
    PDF --> Domain
  end
  subgraph Vercel["Vercel / myllo.tyave.com"]
    Static["Asset statici Vite"]
    Priv["API send-quote / translate / auth-email / auth-notice / auth-events"]
  end
  subgraph Neon["Neon"]
    Auth["Auth"]
    Data["Data API"]
    DB[("PostgreSQL: schema e policy RLS")]
    Data --> DB
  end
  Static --> UI
  Service --> Auth
  Service --> Data
  State -->|Bearer utente, richiesta invio| Priv
  Service -->|Richiesta traduzione| Priv
  Priv -->|Stesso Bearer, scope RLS| Data
  Priv -->|Credenziale server| Resend["Resend"]
```

I servizi mantengono gli effetti fuori da `src/domain`. La UI chiama API applicative o servizi, non importa client concreti Neon. Le dipendenze in codice sono controllate dal lint; il diagramma non pretende che il dominio sia un container di deploy autonomo. La persistenza IndexedDB è distinta dalle cache in memoria e dal database remoto.

### Sequenza 1 — accesso e cambio identità (0.0.2)

```mermaid
sequenceDiagram
  actor P as Professionista
  participant L as Login
  participant S as SessionProvider
  participant A as services/auth + Neon Auth
  participant W as Workspace
  participant O as Offline per identità
  P->>L: Accesso o ritorno da callback autorizzato
  L->>A: Flusso di accesso
  L->>S: refreshSession()
  S->>A: getSession() (timeout e generazione)
  alt Identità verificata dal risultato SDK
    A-->>S: sessione con user.id
    S->>W: monta Workspace key=userId
    W->>O: acquireUserScope + initDB
  else Nessuna sessione / errore
    A-->>S: assente o errore
    S-->>P: Login oppure banner di riprova
  end
  Note over S,W: Cambio identità smonta il workspace precedente
  P->>S: Esci
  S->>A: signOut()
  A-->>S: conferma
  S->>W: rimuove workspace e ricarica app
  Note over W,O: Bozze durevoli non cancellate al logout
```

`src/contexts/SessionContext.tsx` ignora risposte di generazioni superate e riprova alla ripresa; il controllo sessione fresco del replay è **separato** da questo ripristino UI. I flussi/provider e le verifiche account reali restano nel programma 0.0.2 e nei relativi rami, non vengono duplicati qui.

Rientro dopo la scadenza (#4): prima di togliere il workspace `SessionContext` emette `myllo:session-ended`; editor preventivo e scheda cliente salvano in IndexedDB, per account, solo ciò che l'archivio non ha ancora accettato (`useSessionDraft`, `services/sessionDrafts.ts`) e lo ritrovano al rientro dello stesso account. Se nel frattempo il preventivo è cambiato altrove decide l'utente (#30). La schermata da riaprire è nell'hash; per Google e link email viaggia nel parametro `return` del callback, accettato solo se è una rotta nota (`navigation/returnTo.ts`). `SIGNED_OUT` indica un'uscita volontaria, anche da un'altra scheda, e azzera l'hash.

### Sequenza 2 — creazione cliente e preventivo

```mermaid
sequenceDiagram
  actor P as Professionista
  participant UI as NewQuoteDialog / ClientForm
  participant APP as App / useClientData
  participant IDB as IndexedDB + outbox
  P->>UI: cliente esistente o nuovo, tipo ed oggetto
  opt Nuovo cliente
    UI->>APP: handleCreateClient(info con id del tentativo)
    APP->>APP: valida nome e normalizza
    APP->>IDB: stageClient(createClient) atomico
    IDB-->>APP: commit
  end
  UI->>APP: handleCreateQuote(clientId, tipo, oggetto)
  APP->>IDB: stageNewQuote (UUID, bozza + outbox)
  alt Commit riuscito
    IDB-->>APP: commit
    APP->>UI: bozza in archivio e navigazione editor
    Note over APP,IDB: Replay pianificato se online, numero definitivo da Neon
  else Commit fallito
    IDB-->>APP: errore
    APP-->>UI: non confermare creazione del preventivo
  end
```

La creazione inline di cliente e poi preventivo è una **sequenza di due commit**, non un'unica transazione composita. Il cliente può quindi esistere se il preventivo fallisce; il retry del cliente conserva l'identità del tentativo, non confonde gli omonimi.

### Sequenza 3 — modifica e salvataggio locale

```mermaid
sequenceDiagram
  actor P as Professionista
  participant E as QuoteEditor
  participant DM as domain / createLatestWriter
  participant H as useClientData
  participant O as IndexedDB / stageQuote
  P->>E: modifica stanza, lavoro, sconto o condizioni
  E->>DM: calcola e accoda ultima versione
  DM->>H: persisti documento intero
  H->>O: snapshot + comando in una transazione
  alt Commit locale
    O-->>H: completato
    H-->>DM: true e aggiorna archivio in memoria
    DM-->>E: ready (salvato localmente)
    opt Online
      H->>O: pianifica replay
    end
  else Errore locale
    O-->>H: rifiuto
    H-->>DM: false
    DM-->>E: failed, input mantenuto finché nell'editor
  end
  Note over E,DM: Reconcile incoming mantiene edit locale non scritto e riconcilia numero server
```

La versione del writer è **locale**, non una revisione DB. `stageSettings`, `stageClient` e cancellazioni adottano lo stesso principio transazionale, con outcome distinti (ADR 0006).

### Sequenza 4 — replay, errori e refresh archivio

```mermaid
sequenceDiagram
  participant H as useClientData / Header / resume
  participant R as offline.processQueue
  participant L as Web Locks per utente
  participant DB as services/db + Neon Data API
  participant I as IndexedDB
  H->>R: avvio, ritorno online, retry o timer
  R->>L: lock esclusivo origine + userId
  opt Lock acquisito
    R->>DB: verifica sessione fresca per quella identità
    DB-->>R: autorizzata, non autorizzata o incerta
  end
  alt Sessione non verificata o lock assente
    R-->>H: coda conservata, nessuna conferma
  else Lock e sessione verificata
    loop Passi limitati, ordine per chiavi di dipendenza
      R->>I: leggi coda commessa / planReplay
      R->>DB: invia comando ammesso
      alt Confermato
        DB-->>R: risposta (numero per nuova quote)
        R->>I: ack chiave originale + eventuale numero
      else Rifiuto definitivo / transitorio
        R->>I: marca blocco o backoff, trattieni dipendenti
        Note over R,I: Operazioni indipendenti possono proseguire
      else Sessione scaduta
        R-->>H: interrompe, lascia entry intatta
      end
    end
    R-->>H: outcome distinto da confermato se resta lavoro
    opt Confermato e schermata consente refresh
      H->>I: leggi snapshot token se coda vuota
      H->>DB: fetchCompleteArchive (tutte le pagine)
      H->>I: replaceClientsAndQuotes solo se token e scope correnti
      I-->>H: commit o rifiuto senza eliminare dati locali
    end
  end
```

Non esiste un lock tra dispositivi diversi: Web Locks coordina schede della stessa origine. Le revisioni server per modifiche concorrenti (#30) sono nella migrazione 0003 (`revision` incrementata da trigger, scritture condizionate `revision=eq.N`); finché non è applicata vale il controllo lettura-poi-scrittura lato client (docs/CONCURRENCY.md). L'assenza del lock non autorizza replay rischiosi.

### Sequenza 5 — generazione e invio PDF

```mermaid
sequenceDiagram
  actor P as Professionista
  participant E as QuoteEditor
  participant G as pdfLoader / pdfService
  participant V as useQuoteEmail / anteprima
  participant F as Vercel send-quote
  participant N as Neon Data API
  participant R as Resend
  P->>E: crea PDF (opzioni e lingua)
  E->>E: controlla stato writer, sconto e prezzi
  E->>G: snapshot quote, cliente, impostazioni
  G-->>E: PDF (oppure errore / annullamento)
  E->>E: verifica versione writer invariata
  E-->>V: anteprima della copia prodotta
  P->>V: conferma destinatario e allegato
  V->>F: Bearer, ID, numero/email attesi, PDF, chiave idempotenza
  F->>N: lettura cliente e quote con token utente, relazione e numero
  alt Dati non corrispondenti o non visibili
    F-->>V: nessun invio, correggere e riconfermare
  else Dati corrispondenti e trasporto autorizzato
    F->>F: verifica allegato e claim idempotenza
    alt Trasporto reale autorizzato
      F->>R: invio con chiave idempotenza
      R-->>F: accettazione o errore/incertezza
    else Preview / sviluppo in simulazione
      F->>F: simulateSend senza contattare provider
    end
    F-->>V: esito con riferimento documento / retry appropriato
  end
```

Negli ambienti riconosciuti come non-production il trasporto è simulato in assenza di allowlist, bloccato per indirizzi fuori lista, reale per quelli esplicitamente ammessi quando il simulatore non è attivo (ADR 0007); la configurazione effettiva non è verificata da questo diagramma. L'accettazione del provider non prova la consegna nella casella; il PDF è generato dal browser, non da una revisione persistita e ricalcolata dal server. Il client oggi non prova che tutti i contenuti del documento coincidano con l'ultima versione remota: i controlli server riguardano identità, relazione cliente/quote, destinatario, numero e formato/limiti del binario.

## Navigazione e home (#41, #42)
- Route hash senza dipendenze (`src/navigation/routes.ts`, puro e testato in `tests/navigation.test.mjs`; `useWorkspaceRouter.ts` per la cronologia): `#/`, `#/clienti`, `#/clienti/<id>`, `#/clienti/<id>/modifica`, `#/clienti/nuovo`, `#/preventivi`, `#/preventivi/<id>`, `#/preventivi/<id>/stanze/<id|nuova>`, `#/impostazioni`, `#/impostazioni/moduli`. L’URL contiene solo ID opachi, mai nomi o contatti.
- `history.state` conserva il contesto: schermata d’origine (nome del link indietro, «‹ Home», «‹ Maria Rossi»), scheda attiva, scroll e controllo con il focus. Indietro torna con la cronologia; senza pagina precedente (link diretto) va al genitore dell’archivio. Filtri e ordinamento dell’archivio vivono in App e sopravvivono all’apertura di un documento.
- Guardia bozze: una schermata con modifiche non salvate registra già `beforeunload`; il router invia un evento sintetico equivalente prima di ogni navigazione interna (anche Indietro del browser) e chiede «Uscire senza salvare?».
- ID inesistente, documento illeggibile o percorso sconosciuto → pagina recuperabile (`src/pages/NotFound.tsx`), mai pagina bianca. `document.title` segue la schermata.
- Navigazione principale (`src/components/AppNav.tsx`): quattro link fissi; sotto 600px barra inferiore 64px + safe area. `--app-bottom-nav-height` (0 su desktop e con tastiera aperta) serve alle barre sticky delle schermate per stare sopra la barra.
- Home (`src/pages/Home.tsx`, selettori puri in `src/domain/home.ts`): «Da fare», riprendi l’ultimo preventivo aperto su questo dispositivo se non è ancora inviato o se lo stato non è noto, preventivi recenti con stato, in attesa e accettati in sezioni affiancate (`HomeSections`), «Primi passi» per i nuovi account (`firstSteps`, #220), «Nuovo preventivo» in un passo (`NewQuoteDialog`: cliente esistente o solo nome, tipo, oggetto facoltativo). In localStorage solo ID e flag per account. Fixture senza autenticazione: `tests/visual/home.html?state=returning|empty|partial&theme=dark&dialog&dirty`.
- src/domain/quote.ts definisce importi e ricerca. Interni somma i costi per stanza, gli altri tipi moltiplicano prezzo per quantità. Ogni riga viene arrotondata ai centesimi prima dello sconto. Quantità assente vale uno, zero resta zero. Verificare anche la convenzione nei singoli editor di riga.
- Il PDF usa l'identità in Impostazioni. I nuovi account partono con anagrafica vuota e cinque modelli modificabili per il cantiere. Verificare e correggere manualmente eventuali dati ereditati negli account già inizializzati. Nessuna riscrittura dello storico.
- Per chi lavora da telefono, accesso diretto ai documenti per oggetto, numero o cliente. Le azioni distruttive sono separate dall'apertura. Riferimenti di progetto su GitHub: Nutlope/hallmark, midday-ai/midday, invoiceninja/web.

## Struttura del codice (#37, ADR 0001/0005)
Un solo albero per livello, nessun alias di re-export, nessun modulo senza importatori (garantito da `tests/architecture.test.mjs`).

| Percorso | Contenuto |
|---|---|
| `index.html` → `index.tsx` | unico entrypoint (provider, tema, toaster) → `src/App.tsx` (sessione e accesso; primo download piccolo, #58 C2) → `src/Workspace.tsx` (area di lavoro, chunk caricato dopo il primo disegno; registra le operazioni dell'outbox) |
| `src/pages/` | schermate (Home, archivi, editor, impostazioni, login) |
| `src/components/` (+ `room-form/`) | componenti di funzionalità: form cliente, stanza, editor esterni/generici, PDF, impostazioni, sicurezza account |
| `components/ui/` | primitivi del design system (ADR 0003), barrel `components/ui/index.ts`; resta alla radice in questa tranche per non spezzare #36 e i rami aperti, poi confluisce in `src/components/ui` |
| `src/hooks/`, `src/contexts/`, `src/navigation/` | stato React e routing |
| `src/services/` | adapter con effetti: `db.ts` (Neon Data API), `offline.ts` (IndexedDB e outbox), `auth.ts` (Neon Auth), `archiveSnapshot.ts`, `translation.ts`, PDF, log |
| `src/integrations/neon/client.ts` | client concreti `neonAuth` e `dataApi` (ex `supabase`: nome legacy rimosso); importato **solo** da `src/services` (errore ESLint per la UI) |
| `src/domain/` | funzioni pure (importi, validazioni, selettori) |
| `src/constants/` | `defaults.ts` (impostazioni) e `rooms.ts` (preset stanze e pitture, ex `constants.ts` alla radice) |
| `types.ts` (radice) | contratto dati unico (Quote, Client, CompanySettings…); l'alias `src/types.ts` e le dichiarazioni ambient `*.d.ts` duplicate sono stati rimossi. Resta alla radice perché lo importano ~80 file e i test Node (`../types.ts`): spostarlo è un codemod a parte quando i rami aperti sono integrati |

### Confini di feature e responsabilità (#37, ADR 0010)
Il raggruppamento per feature è **logico**: nessun file viene spostato (evita conflitti con i rami aperti e con `types.ts`, usato da ~80 file). La mappa autorevole è `docs/feature-map.json`; `tests/architecture.test.mjs` fallisce se un file sotto `src/{components,pages,hooks,domain,services,navigation,contexts,integrations}` non appartiene esattamente a una feature, o se un pattern non corrisponde più a nulla.

| Feature | Perimetro | Responsabile |
|---|---|---|
| auth | `services/auth.ts`, `SessionContext`, `useAuth`, `Login`, `AccountSecurity`, `integrations/neon` | Sol |
| clients | `ClientForm`, `ClientDetails`, `Dashboard`, `useClientData`, `domain/{clientSort,customer,deferredDeletion,deleteConfirmation}`, `archiveSnapshot/archiveContract`, `services/contracts` | Terra + Sol |
| quotes | wizard/editor/stanze/PDF/email, `QuoteEditor`, `QuotesArchive`, `Home`, domini di calcolo e invio, `pdfService`, `translation` | Terra + Luna |
| catalog | `ModulesSettings*`, `domain/modules`, `domain/moduleEditor` | Terra |
| settings | `SettingsPage`, `StoragePanel`, `SettingsScreen`, `domain/settings*`, `preferences` | Terra + Sol |
| shared | layout, navigazione, errori, `offline`/`db` (adapter trasversali), `syncRetry`, formattazione | Astra |

Regole di confine: (1) la UI raggiunge Neon solo tramite `src/services` (ESLint + test); (2) ogni dato che entra da Data API, IndexedDB o JSON salvato passa dai validatori di `src/services/contracts` (ADR 0009); (3) le richieste ai endpoint `api/` sono validate lato server (tipi, formato id/email/PDF, dimensioni, idempotenza: `tests/api-boundary-security.test.mjs`).

## Roadmap incrementale e rischi aperti

Ordine logico dei confini, non un nuovo elenco di prenotazioni. Le parti già integrate **non vanno rifatte**: i residui sono distinti dai checkpoint. Vedi anche ADR 0005, 0006–0008.

| Tappa | Integrato nel codice rilevato | Residuo / criterio prima della tappa successiva |
|---|---|---|
| 1 · Dominio prezzi e contratti (#28, #27) | `domain/quote.ts`, righe, centesimi/sconto; fixture golden/generative; contratti runtime `src/services/contracts` (ADR 0009) con fixture legacy/annidate/future in `tests/fixtures/quote-payloads.json` | Campi sconosciuti dei record leggibili conservati anche in scrittura (`tests/unknown-fields-write.test.mjs`); non trasformare dati incompatibili in bozza editable; ricalcolo autorevole server dove richiesto |
| 2 · Comandi e repository (#29, #104/#105, #72) | stage atomico per entità, ID tentativo, settings command, Web Locks, dipendenze, quarantena, snapshot token e paginazione | Esito remoto incerto e riconciliazione verificata anche su staging; verifica contenuto/identità dell'operazione; completare repository tipizzati e policy retry (incluso limite server quando disponibile) |
| 3 · Revisioni (#30) e schema (#32) | Revisione writer per editor e token di sostituzione cache locale | Revisioni remote con controllo concorrente, migrazioni SQL versionate e restore verificati su PostgreSQL isolato (`scripts/verify-migrations.sh`, include CRUD cross-account negativi, atomicità e numeri documento mai riusati); da ripetere su branch Neon prima di ogni migrazione di produzione. Compatibilità lettori/scrittori prima di attivare |
| 4 · Proiezioni UI/PDF (#71, #46) | stessi totali di dominio, snapshot PDF e rifiuto versione writer cambiata; test golden | Revisione immutabile end-to-end legata al contenuto remoto e verificabile da API, non solo il numero di preventivo; tenere storico e prezzi originali |
| 5 · Confine privilegiato (#31, #34, #50) | bearer, RLS da schema, controllo destinatario/numero, validazione formato, idempotenza client/provider e memoria istanza | autorizzazione verificata su due identità (`tests/api-boundary-security.test.mjs`: anonimo, token scaduto, account estraneo, payload invalido, rate limit 429, nessun dato sensibile nei log); limiti di costo/tempo in `api/_lib/limits.ts` (rate limit per utente su `send-quote` e `translate`, timeout su data API e provider); rate limit, invio/tracciamento durevole, revisione/hash autorevoli; soft delete/restore e revisioni DB pronti in 0003 ma da applicare (docs/DELETION.md). Non eseguire migrazioni o attivare provider senza autorizzazione esplicita |
| 6 · Consolidamento (#37, #35, #47, #49) | lint confini, rimozione duplicati, qualità CI, error classifier e boundary, log redatti | tipizzazione/contratti rimanenti, dipendenze vulnerabili e gate obbligatori, sync/error view e prove reali, osservabilità; nessun refactor cosmetico che cambi dati o comportamento |

Scalabilità: `fetchCompleteArchive` pagina le righe (clienti e preventivi), ma carica anche i dettagli JSON, non ancora un indice paginato a richiesta. Separare indice/dettaglio solo con misurazioni; valutare storage privato per foto con controllo di proprietà e URL temporanei. Capacitor: mantenere gli identificatori di pacchetto nativi fino alla decisione sulla distribuzione; binari hanno verifica/rollback distinti.

### Integrazione e compatibilità

- Le operazioni stage scrivono record e outbox nello stesso commit; coalescenza sul documento e riconciliazione dei numeri conservano la versione in corso. Il replay pianificato parte normalmente dopo 400 ms, serializzato anche tra schede tramite Web Locks. Un rifiuto definitivo tiene i dipendenti, non tutte le operazioni indipendenti. La barra di stato espone riprova e blocchi.
- Prima della sostituzione del cache locale, il refresh verifica la sessione e lo svuotamento confermato della coda, lo scope, il token persistito e la completezza di tutte le pagine. Le foto di riferimento sono locali e riassociate per ID; rendering e note sono in `quote_data`.
- Versioni incompatibili o forme non valide riconosciute dal guard restano come `UnreadableQuote.raw`; l'utente può copiarle dalla scheda cliente senza aprire l'editor. Il guard è parziale (non valida ogni elemento annidato o ogni record locale); il contratto di archivio attesta completezza delle pagine, non uno schema JSON completo (ADR 0008).
- `useQuoteEmail` controlla sessione/numero/allegato; se la copia server differisce per destinatario o numero chiede riconferma e refresh. Non basta per attestare l'uguaglianza di tutta la revisione del PDF.
- Per le anteprime usare l'alias di ramo autorizzato in Neon; le URL temporanee delle build non sono autorizzate automaticamente. Un ambiente di anteprima non equivale a un DB isolato verificato.

### Controlli prima del rilascio e rollback

Per ogni passo: fixture sintetica di lettura pre/post, test dominio e servizio interessato, regressione browser, review indipendente, CI exact head, preview e verifiche sulla distribuzione se applicabili. La matrice funzionale include accesso/cambio utente con due aziende sintetiche autorizzate, ricerca da telefono, i tre tipi, aggiunta/rimozione stanza, quantità zero, sconto oltre il totale, riapertura offline, confronto PDF/riepilogo, invio a casella controllata, contrasto e tastiera anche in tema scuro. Non confondere fixture con test account/dispositivi reali.

Nessuna migrazione o modifica distruttiva in produzione senza backup verificato; preparare in ambiente isolato: schema iniziale, fixture e regressioni di lettura/scrittura, controllo RLS, ripristino provato e compatibilità con build precedente. App rollback tramite deploy/revert, **non** rollback automatico dei dati; seguire [ROLLBACK.md](ROLLBACK.md) e ADR 0008. Non cancellare cache/outbox come rimedio.

### Mappa delle evidenze automatiche da verificare

| Confine | Test già presenti nel baseline | Evidenza ancora da ottenere |
|---|---|---|
| Confini / input | `architecture.test.mjs`, `navigation.test.mjs`, `customer.test.mjs`, `browser/customer-form.spec.ts` | non valida provider/sessione reale |
| Dominio e snapshot | `price-generative.test.mjs`, `pricing-consistency.test.mjs`, `quote-editor-state.test.mjs`, `browser/quote-save-race.spec.ts`, `pdf-golden.test.mjs`, `pdf-totals.test.mjs` | revisione server/PDF autorevole |
| Persistenza/replay | `offline.test.mjs`, `offline-photos.test.mjs`, `db-retry.test.mjs`, `archive-snapshot.test.mjs`, `browser/offline-recovery.spec.ts`, `browser/sync-resume.spec.ts`, `browser/sync-status.spec.ts` | esito incerto e isolamento su backend reale autorizzato |
| Compatibilità | fixture future-version e invalid-shape in `db-retry.test.mjs`; rollback coda e schema change sintetici in `offline.test.mjs` e `browser/offline-recovery.spec.ts` | `tests/quote-payload-fixtures.test.mjs` (legacy/incomplete/annidate/future sui lettori) e `scripts/verify-migrations.sh` (migrazioni, RLS a due account, down, restore); campi sconosciuti in scrittura: `unknown-fields-write.test.mjs` |
| API/errore/qualità | `send-quote.test.mjs`, `send-quote-staging.test.mjs`, `quote-email-outcome.test.mjs`, `errors.test.mjs`, `browser/error-boundary.spec.ts`, `browser/pdf-delivery.spec.ts` | invio/delivery provider isolato, ACL reale, audit dipendenze e alert |

I nomi indicano test disponibili, non il loro esito in una nuova esecuzione. Verifiche e chiusure sono registrate nelle rispettive issue e PR.

## Milestone 0.0.4: decisioni e contratti

Piano e decisioni della 0.0.4 (perimetro ridotto approvato il 21 dicembre 2026). Nessuna delle migrazioni descritte è applicata finché il proprietario non dà l'OK.

- [ADR 0011 — Impresa, ruoli e inviti](adr/0011-impresa-e-ruoli.md): impresa creata in automatico e condivisibile, migrazione unica 0004 che sostituisce le policy, Titolare/Collaboratore, inviti con token cifrato con hash, scope IndexedDB per impresa.
- [ADR 0012 — Revisioni inviate, stato e numerazione](adr/0012-revisioni-e-stato.md): revisione = verbale di ciò che è stato inviato, stato in tabella separata, Scaduto calcolato in ora italiana, numerazione per impresa su `quote_number`, `schemaVersion: 2` in sola lettura per le build vecchie.
- [ADR 0013 — Allegati, area cliente e WhatsApp](adr/0013-allegati-e-area-cliente.md): Neon Object Storage dopo lo spike, URL firmati da funzione Vercel, link cliente tramite funzione con ruolo dedicato, nessuna promessa di firma qualificata.
- [UI-SLOTS-004](UI-SLOTS-004.md): contratto di slot per il redesign di scheda cliente, editor e barra superiore.
- [PLAN-004](PLAN-004.md): issue, ambito, onde, dipendenze e richieste al proprietario.

## Qualità automatica e confini (#35, #27)

- Gate CI «checks» (`.github/workflows/quality.yml`): `npm run lint` (ESLint flat config), typecheck, scansione segreti (`scripts/secret-scan.mjs`, testata in `tests/secret-scan.test.mjs`), `npm audit --audit-level=high --omit=dev` (informativo finché restano advisory runtime, vedi ADR 0005), test, build con manifest, `check-bundle`, Playwright. Il job `visual` è separato.
- I confini tra livelli sono errori ESLint (`no-restricted-imports`): il dominio non importa React, UI, hook o servizi; `components/ui` non importa pagine, servizi o adapter; i servizi non importano UI; pagine, componenti, hook e contesti non importano `integrations/*` (solo tramite `src/services`). `react-hooks/rules-of-hooks` è errore ovunque (#37: `QuoteEditor` diviso in guardia + editor). Il debito noto resta in `warn` e non deve crescere.
- Decisioni: [0001 livelli](adr/0001-layered-architecture.md), [0002 offline/outbox](adr/0002-offline-outbox.md), [0003 design system](adr/0003-design-system.md), [0004 routing](adr/0004-routing.md), [0005 inventario e piano di migrazione](adr/0005-dependency-inventory.md), [0006 stato ed errori](adr/0006-state-and-errors.md), [0007 sicurezza e consegna](adr/0007-security-and-delivery.md), [0008 contratti dati e compatibilità](adr/0008-data-compatibility.md). Rollback: [ROLLBACK.md](ROLLBACK.md).
- Protezione del ramo `main` (check obbligatori) e DB di test per le anteprime Vercel sono impostazioni esterne al repository: non ancora configurate da qui.
