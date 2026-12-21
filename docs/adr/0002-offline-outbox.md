# ADR 0002 — Persistenza offline e outbox in IndexedDB (#27, #29)

Stato: accettata (descrive l'implementazione esistente in `src/services/offline.ts`).

## Contesto
Chi lavora in cantiere perde la rete. Un preventivo non deve andare perso né essere sovrascritto da un refresh.

## Decisione
- IndexedDB `the_myllo_offline_<userId>` (un database per utente: isolamento account). Store: `clients`, `quotes`, `settings`, `queue` (autoIncrement), `blobs` (foto, chiave = hash del contenuto). `DB_VERSION = 2`.
- **Outbox transazionale**: `stageQuote`/`stageClient`/`stageSettings` scrivono documento e operazione di coda nello stesso commit IndexedDB. Aggiornamenti consecutivi dello stesso preventivo possono sostituire l’ultima voce della coda, con una nuova chiave: l’ack della versione precedente non cancella mai la nuova.
- Il replay usa un Web Lock esclusivo per account (anche tra schede; BroadcastChannel invalida le letture della coda) e parte dopo 400 ms di inattività, previa verifica della sessione remota. Backoff e classificazione errori sono funzioni in `domain/syncRetry`. Le operazioni permanentemente rifiutate sono isolate e riprovabili selettivamente; le dipendenze condivise aspettano, le operazioni indipendenti proseguono.
- Gli errori HTTP del Data API mantengono lo `status` restituito dal client Neon anche quando il payload di errore non contiene un codice Postgres. Se il trasporto fornisce un `Retry-After` leggibile (secondi interi o data HTTP valida), il termine minimo viene conservato in `retryAfterAt`, anche quando un aggiornamento sostituisce un preventivo già in coda/in volo. Il backoff esponenziale usa almeno quel termine; la riprova manuale può saltare il solo jitter locale, non il termine del server. La UI spiega l’attesa e non offre una riprova anticipata se non ci sono lavori indipendenti. Nessuna riscrittura dello schema locale.
- **Limite integrazione #29**: la versione Neon SDK 0.10.3/PostgREST fissata dal lockfile non espone gli header HTTP della risposta nell’oggetto `error`/risultato. `tests/db-retry.test.mjs` lo dimostra usando il trasporto SDK reale con risposte sintetiche; `tests/offline.test.mjs` prova le scadenze con metadata/header leggibili. Per rispettare un vero header Data API serve un adattatore fetch esplicito, da coordinare con il lavoro auth #137 sul client condiviso, e una prova CORS in staging (`Access-Control-Expose-Headers: Retry-After`); non dichiarare l’header end-to-end implementato prima di tale verifica.
- Il refresh dal server non sovrascrive documenti con operazioni pendenti. La sostituzione di clienti/preventivi è una sola transazione.
- `localStorage` non contiene mai dati di documento (solo ID e flag per account).
- Cambio schema: `onupgradeneeded` solo additivo (`createObjectStore` se mancante); mai cancellare il database. `onversionchange` chiude la connessione e blocca le scritture della scheda vecchia (`OFFLINE_DB_VERSION_CHANGED`).

## Compatibilità e rollback
Payload letti con contratto runtime (`archiveContract`); versione futura o incompatibile → originale conservato in sola lettura e recupero offerto. **Un rollback del codice non può riportare indietro la versione IndexedDB** (vedi `docs/ROLLBACK.md`): ogni bump di `DB_VERSION` deve restare leggibile dalla build precedente o essere dietro un flag.

## Conseguenze
+ Nessuna perdita dati offline. − Complessità di sync; revisioni lato DB sono ancora da fare (rischio 1 in `docs/ARCHITECTURE.md`).

## Fonti
MDN, [IDBOpenDBRequest: upgradeneeded](https://developer.mozilla.org/en-US/docs/Web/API/IDBOpenDBRequest/upgradeneeded_event) e [IDBDatabase: versionchange](https://developer.mozilla.org/en-US/docs/Web/API/IDBDatabase/versionchange_event).

## Addendum 0.0.4 — Piattaforma offline (P0-B, rilascio previsto come 0.0.3.1)

- **Un solo bump `DB_VERSION` 2 → 3 per tutta la 0.0.4**, solo additivo: nuovi store generici `entities` (chiave `[kind, id]`, indici `by_kind`, `by_kind_parent` su `[kind, parent]`), `uploads` (chiave `id`, indici `by_status`, `by_blob`), `quote_index` (chiave `id`, indici `by_client`, `by_updated`, `by_status`). Store, righe e voci di coda esistenti restano identici (chiavi e ordine compresi). Le funzionalità successive non creano store tipizzati: usano `entities` con un proprio `kind`.
- **Registro operazioni** `src/services/outbox/registry.ts`: `registerOperation({ type, keys, run, payloadVersion?, ackStores?, onAcknowledged?, record?, label? })`. Le 11 operazioni di base sono registrate da `offline.ts` e mantengono la loro logica di revisione e conferma; ogni altro tipo arriva dal registro. Registrazione esclusiva (doppione → errore), tipi validati, `ackStores` limitati agli store generici. `keys` = chiavi di dipendenza `<kind>:<id>`; `payloadVersion` (campo `pv` della voce) permette di far evolvere un payload senza alzare `QUEUE_FORMAT_VERSION`. Le operazioni vanno registrate all'avvio dell'app (import con effetto collaterale), non in un chunk lazy: una voce il cui tipo non è registrato al momento del replay è messa in quarantena.
- **Voci sconosciute**: tipo non registrato, formato o `pv` più recenti o payload senza chiavi leggibili → conservate senza modifiche, mai inviate, mai cancellate; trattengono le voci successive con chiavi in comune (o tutte, se le chiavi non sono leggibili); la pulizia dei blob è sospesa finché esistono.
- **`src/services/localStore.ts`**: `stageEntity`/`stageEntityRemoval` scrivono riga e voce di coda nella stessa transazione e rifiutano (senza scrivere) un'operazione non registrata; `cacheEntities` non sovrascrive né cancella righe con lavoro in coda, neanche se la voce è sconosciuta; primitive per `uploads` (i byte restano in `blobs` fino a `finishUpload`) e `quote_index` (cache ricostruibile). La pulizia dei blob considera anche `uploads` ed `entities`.
- **Compatibilità**: fixture `tests/fixtures/queue-0.0.3/` (coda scritta da 0.0.3, incluse voci legacy senza versione, in backoff, bloccate, sconosciute e di formato futuro) rigiocata dopo l'upgrade (`tests/offline-platform.test.mjs`).

### Rollback
- **0.0.3 (o precedenti) su un DB v3**: `indexedDB.open(nome, 2)` fallisce con `VersionError`; l'app mostra «aggiornamento richiesto» e non usa l'archivio locale. Nessun dato viene cancellato né modificato: tornando a una build ≥ 0.0.3.1 archivio e coda ripartono. È una perdita di servizio offline, non di dati, ma va evitata: **non fare rollback web oltre 0.0.3.1** una volta che 0.0.3.1 è in produzione. Se servisse il comportamento 0.0.3, si ripristina con una correzione in avanti su base ≥ 0.0.3.1, non con il deployment 0.0.3.
- **Da 0.0.3.1 in poi** la build apre anche un DB di versione superiore (es. v4 creato da una 0.0.4.x successiva): su `VersionError` riapre alla versione corrente se contiene tutti gli store che usa (upgrade additivi per contratto), altrimenti rifiuta l'apertura. Un DB alla versione attesa ma privo di uno store viene completato con un ulteriore upgrade additivo. Le operazioni che non conosce restano in quarantena. Per questo 0.0.3.1 (solo questo pacchetto: bump + store vuoti + registro, nessuna funzione visibile) è il bersaglio di rollback sicuro della 0.0.4 e va rilasciato e verificato in produzione prima delle onde successive. `docs/ROLLBACK.md` (riga IndexedDB «ora 2») va aggiornato dal proprietario del documento al rilascio di 0.0.3.1.
