# Concorrenza, revisioni e isolamento locale (#30)

Stato: implementato lato client; la garanzia lato server richiede la migrazione descritta sotto (da coordinare con #32, nessuna migrazione in questo ramo).

## Problema
Lo stesso preventivo può essere modificato da due schede dello stesso browser o da due dispositivi. Senza controllo, l’ultimo salvataggio sovrascrive l’altro in silenzio (lost update), sia nella copia locale (IndexedDB condiviso fra schede) sia sul server (`quotes.quote_data` sostituito per intero dal replay).

## Revisione di contenuto
Le tabelle remote non hanno colonne di revisione. La revisione di un preventivo è quindi un’impronta deterministica del contenuto (`src/domain/quoteRevision.ts`):
- campi modificabili del preventivo con gli stessi default della lettura dell’archivio;
- esclusi: byte delle foto (`dataUrl`/`blobRef`), numero assegnato dal server, `schemaVersion`, `createdAt` e `date` (fissati alla creazione, completati dal server per i documenti legacy);
- foto di riferimento ridotte a `id`/`name` come fa `sanitizeQuoteForDb`; JSON con chiavi ordinate (indipendente dall’ordine jsonb).

La stessa versione dà la stessa revisione in memoria, in IndexedDB e sul server.

## Due schede (stesso account, stesso IndexedDB)
- `useClientData` ricorda la revisione di ogni preventivo così come la scheda l’ha caricato o salvato. `offline.stageQuote(..., expected)` confronta, **nella stessa transazione** che scrive documento e coda, la revisione salvata con quella attesa. Se sono diverse (o il preventivo è stato eliminato) la scrittura è annullata con `QuoteConflictError`: niente documento, niente voce in coda.
- L’editor mostra «Preventivo modificato altrove.» con due scelte esplicite: **Sovrascrivi con la mia versione** (il salvataggio successivo presenta la revisione attuale) oppure **Usa l’altra versione** (ricarica; il browser chiede conferma perché le modifiche della pagina vanno perse). Per un preventivo eliminato c’è solo «Ricarica». Fino alla scelta, gli altri salvataggi automatici dello stesso preventivo sono rifiutati senza scrivere.
- Ogni scrittura locale (stage di clienti/preventivi, eliminazioni, sostituzione dall’archivio) invia sul `BroadcastChannel` dell’account `{kind:'records'}`. Le altre schede ricaricano la propria copia da IndexedDB solo quando nessun editor/form occupa lo schermo; altrimenti lo fanno alla chiusura. Il messaggio non contiene dati.
- Il replay resta serializzato da un Web Lock esclusivo per account (ADR 0002).

## Due dispositivi (server)
- La riga locale di un preventivo conserva `synced`: la revisione dell’ultima copia nota sul server (archivio completo, creazione o aggiornamento confermati). È accanto a `quote_data`, non nel documento.
- Ogni voce `updateQuote` registra `base` = revisione `synced` su cui è stata costruita (una catena unita in coda mantiene la base della prima modifica). Al conferma di un upload, le modifiche successive dello stesso preventivo già in coda vengono ribasate sulla copia appena inviata.
- Prima di inviare una voce con `base`, il replay legge la copia remota (`db.getQuoteForRevisionCheck`): se coincide con la base, o con ciò che sta inviando (conferma persa), procede; se è cambiata, la voce è **bloccata** con motivo `conflict` e codice `MYLLO_REVISION_CONFLICT`; se il preventivo non esiste più, bloccata come `not-found`. Il lavoro indipendente prosegue.
- La barra di sincronizzazione mostra «modificato anche su un altro dispositivo dopo l’ultima sincronizzazione» con **Sovrascrivi con la mia versione** (toglie la base e reinvia) e **Usa la versione del server** (scarta le modifiche in coda di quel preventivo; la copia locale viene sostituita dal successivo aggiornamento dell’archivio, che parte a coda vuota).
- Voci senza `base` (scritte da build precedenti, preventivi creati e non ancora confermati, sovrascritture esplicite) si comportano come prima.

### Limite noto: finestra di gara lato server
Lettura e scrittura sono due richieste PostgREST distinte: un altro dispositivo può scrivere fra le due. La finestra si riduce a pochi millisecondi ma non si chiude. Serve una revisione applicata dal database.

### Modifica di schema necessaria (da fare in #32, non qui)
```sql
ALTER TABLE public.quotes  ADD COLUMN IF NOT EXISTS revision bigint NOT NULL DEFAULT 1;
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS revision bigint NOT NULL DEFAULT 1;
-- trigger BEFORE UPDATE: NEW.revision := OLD.revision + 1 (il client non può impostarla)
```
Il client invierebbe `update(...).match({ id, user_id, revision: base })` con `select()`: zero righe = conflitto, senza finestra di gara. Il campo `base` in coda e `synced` locale passerebbero dall’impronta al numero di revisione (formato coda invariato: campo opzionale ignorato dalle build precedenti). Rollback: colonna additiva con default, le build attuali la ignorano.

## Cambio account, offline, sessione scaduta
- IndexedDB per utente (`the_myllo_offline_<userId>`), canale e lock per account, generazione di scope: un replay avviato per A si interrompe se lo scope cambia (anche durante la lettura della copia remota) e non scrive nulla; la voce di A resta intatta e non bloccata. `Workspace` è ricreato per identità e le scelte di conflitto in memoria vengono azzerate allo smontaggio.
- Offline: nessuna lettura remota, la voce resta in coda. Sessione scaduta durante la lettura remota (401): replay `unauthorized`, voce non marcata come conflitto, base conservata.

## Fuori ambito / residui
- Clienti e impostazioni aziendali: nessun controllo di revisione (ultimo salvataggio vince); stesso schema applicabile dopo la migrazione.
- Eliminazione di un preventivo modificato da un altro dispositivo: non verificata prima dell’eliminazione.
- Merge automatico campo per campo: non implementato; il conflitto è sempre una scelta esplicita.
- Verifica con due dispositivi reali in staging: da fare.

## Test
- `tests/concurrency.test.mjs` (Node, fake IndexedDB, due istanze del modulo come due schede): revisioni, conflitto fra schede, preventivo eliminato, conflitto fra dispositivi con sovrascrittura e scarto, conferma persa, ribasamento, preventivo eliminato sul server, cambio account durante il replay, offline e sessione scaduta.
- `tests/browser/quote-conflict.spec.ts` (fixture editor) e `tests/browser/sync-resume.spec.ts` «#30 two tabs…» (app completa, due schede, endpoint sintetici).
