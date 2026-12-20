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
- Concorrenza (#30): revisione di contenuto per preventivo, conflitto esplicito fra schede (`stageQuote` con revisione attesa) e fra dispositivi (`base` nella voce `updateQuote`, verifica prima del replay, blocco `MYLLO_REVISION_CONFLICT`). Dettagli, limiti e migrazione necessaria: [CONCURRENCY.md](../CONCURRENCY.md).
- Il refresh dal server non sovrascrive documenti con operazioni pendenti. La sostituzione di clienti/preventivi è una sola transazione.
- `localStorage` non contiene mai dati di documento (solo ID e flag per account).
- Cambio schema: `onupgradeneeded` solo additivo (`createObjectStore` se mancante); mai cancellare il database. `onversionchange` chiude la connessione e blocca le scritture della scheda vecchia (`OFFLINE_DB_VERSION_CHANGED`).

## Compatibilità e rollback
Payload letti con contratto runtime (`archiveContract`); versione futura o incompatibile → originale conservato in sola lettura e recupero offerto. **Un rollback del codice non può riportare indietro la versione IndexedDB** (vedi `docs/ROLLBACK.md`): ogni bump di `DB_VERSION` deve restare leggibile dalla build precedente o essere dietro un flag.

## Conseguenze
+ Nessuna perdita dati offline. − Complessità di sync; revisioni applicate dal DB ancora da fare (rischio 1 in `docs/ARCHITECTURE.md`, schema proposto in `docs/CONCURRENCY.md`).

## Fonti
MDN, [IDBOpenDBRequest: upgradeneeded](https://developer.mozilla.org/en-US/docs/Web/API/IDBOpenDBRequest/upgradeneeded_event) e [IDBDatabase: versionchange](https://developer.mozilla.org/en-US/docs/Web/API/IDBDatabase/versionchange_event).
