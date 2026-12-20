# ADR 0002 — Persistenza offline e outbox in IndexedDB (#27, #29)

Stato: accettata (descrive l'implementazione esistente in `src/services/offline.ts`).

## Contesto
Chi lavora in cantiere perde la rete. Un preventivo non deve andare perso né essere sovrascritto da un refresh.

## Decisione
- IndexedDB `the_myllo_offline_<userId>` (un database per utente: isolamento account). Store: `clients`, `quotes`, `settings`, `queue` (autoIncrement), `blobs` (foto, chiave = hash del contenuto). `DB_VERSION = 2`.
- **Outbox transazionale**: `stageQuote`/`stageClient`/`stageSettings` scrivono documento e operazione di coda nello stesso commit IndexedDB. Operazioni consecutive sullo stesso documento sostituiscono la coda precedente.
- Il replay è serializzato nella scheda (BroadcastChannel tra schede) e parte dopo 400 ms di inattività; backoff e classificazione errori sono funzioni pure in `domain/syncRetry`. Una prima operazione bloccata ferma le successive finché non è diagnosticata.
- Il refresh dal server non sovrascrive documenti con operazioni pendenti. La sostituzione di clienti/preventivi è una sola transazione.
- `localStorage` non contiene mai dati di documento (solo ID e flag per account).
- Cambio schema: `onupgradeneeded` solo additivo (`createObjectStore` se mancante); mai cancellare il database. `onversionchange` chiude la connessione e blocca le scritture della scheda vecchia (`OFFLINE_DB_VERSION_CHANGED`).

## Compatibilità e rollback
Payload letti con contratto runtime (`archiveContract`); versione futura o incompatibile → originale conservato in sola lettura e recupero offerto. **Un rollback del codice non può riportare indietro la versione IndexedDB** (vedi `docs/ROLLBACK.md`): ogni bump di `DB_VERSION` deve restare leggibile dalla build precedente o essere dietro un flag.

## Conseguenze
+ Nessuna perdita dati offline. − Complessità di sync; serializzazione per documento e revisioni lato DB sono ancora da fare (rischio 1 in `docs/ARCHITECTURE.md`).

## Fonti
MDN, [IDBOpenDBRequest: upgradeneeded](https://developer.mozilla.org/en-US/docs/Web/API/IDBOpenDBRequest/upgradeneeded_event) e [IDBDatabase: versionchange](https://developer.mozilla.org/en-US/docs/Web/API/IDBDatabase/versionchange_event).
