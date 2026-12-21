# Concorrenza, revisioni e isolamento locale (#30)

Stato: implementato lato client per preventivi, clienti, impostazioni aziendali ed eliminazioni; la garanzia lato server senza finestra di gara richiede la migrazione descritta sotto (da coordinare con #32, nessuna migrazione in questo ramo). Le prove che richiedono Neon reale sono elencate in «Verifiche manuali in staging».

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
- Stesso schema per **clienti** (`clientRevision`: colonne del Data API con i default dell'archivio), **impostazioni aziendali** (`settingsRevision`: tutto il JSON tranne `schemaVersion`) ed **eliminazioni** di preventivi e clienti: la riga locale conserva `synced` (archivio, cache impostazioni o upload confermato), `updateClient`, `upsertCompanySettings`, `deleteQuote` e `deleteClient` registrano `base`, il replay legge la copia remota (`db.getClientForRevisionCheck`, `db.getCompanySettings`) prima di scrivere. Un'eliminazione di un record già eliminato altrove è confermata; un record modificato altrove blocca l'eliminazione con **Elimina comunque** / **Mantieni la versione del server**. Impostazioni assenti sul server: nessun conflitto (niente da sovrascrivere).
- Più voci dello stesso record nello stesso passaggio di replay: dopo la conferma della prima, le successive sono confrontate con la copia appena inviata (non con la base letta prima del passaggio), quindi niente falso conflitto.

### Limite noto: finestra di gara lato server
Lettura e scrittura sono due richieste PostgREST distinte: un altro dispositivo può scrivere fra le due. La finestra si riduce a pochi millisecondi ma non si chiude. Serve una revisione applicata dal database.

### Modifica di schema necessaria (da fare in #32, non qui)
```sql
ALTER TABLE public.quotes  ADD COLUMN IF NOT EXISTS revision bigint NOT NULL DEFAULT 1;
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS revision bigint NOT NULL DEFAULT 1;
-- trigger BEFORE UPDATE: NEW.revision := OLD.revision + 1 (il client non può impostarla)
```
Il client invierebbe `update(...).match({ id, user_id, revision: base })` con `select()`: zero righe = conflitto, senza finestra di gara. Il campo `base` in coda e `synced` locale passerebbero dall’impronta al numero di revisione (formato coda invariato: campo opzionale ignorato dalle build precedenti). Rollback: colonna additiva con default, le build attuali la ignorano.

## Creazione con esito remoto incerto (#29, seconda revisione)
- Identità dell'operazione: l'UUID del record (cliente o preventivo) è generato una sola volta quando la creazione viene messa in coda e la voce di coda non viene mai fusa con modifiche successive. Ogni nuovo tentativo della stessa voce, anche dopo riavvio o da un'altra scheda, presenta lo stesso id: l'id del record **è** l'identificatore dell'operazione di creazione. Non esiste una colonna remota per un id di operazione separato; aggiungerla richiede una migrazione (#32).
- Se l'insert risponde `23505`, `db.createQuote`/`db.createClient` rileggono la riga filtrando per id, `user_id` (proprietario) e, per i preventivi, `client_id`, e confrontano il contenuto (`sameCreatedPayload`). Uguale: confermata col `quote_number` già assegnato dal server (nessuna seconda numerazione). Riga di un altro account o non visibile: resta il conflitto originale, mai confermato, senza scelta di sovrascrittura. Rilettura fallita in modo transitorio: riprova, non conflitto.
- Stesso id e proprietario ma **contenuto diverso** (il primo tentativo è arrivato e il record è poi cambiato altrove): voce bloccata con codice dedicato `MYLLO_CREATE_CONTENT_CONFLICT`. La barra mostra «un salvataggio precedente è arrivato sul server senza conferma e lì il contenuto ora è diverso» con **Sovrascrivi con la mia versione** (`retryQueueEntry` marca la voce `overwrite`: aggiornamento della stessa riga verificando id, proprietario e cliente, numero invariato) e **Usa la versione del server** (`discardConflictingEdit` toglie la creazione e le operazioni successive dello stesso record; l'archivio successivo sostituisce la copia locale). Le modifiche dipendenti restano in coda, in ordine, finché l'utente sceglie; il lavoro indipendente prosegue.
- Riprova selettiva e dipendenze: un rifiuto definitivo di A blocca solo A e le voci che condividono una chiave con A (in ordine); B indipendente viene inviato. Un'altra scheda che modifica la coda condivisa (riprova, scelta di conflitto) fa ripartire il replay nelle schede che mostrano un errore, così lo stato visibile resta vero in tutte le schede.

## Campi sconosciuti in scrittura (#27)
- Le tre mappature di lettura (`db.getClientsWithQuotes`, `archiveSnapshot.mapArchiveRows`, `contracts/records.parseQuoteRow`) copiano nel `Quote` in memoria anche i campi top-level che questa build non conosce (escluso `schemaVersion`, ristampato in scrittura). L'editor modifica per spread, quindi il salvataggio li riscrive invariati.
- `sanitizeQuoteForDb` toglie dalle foto di riferimento solo i byte (`dataUrl`, `blobRef`) e conserva ogni altro campo; campi sconosciuti di stanze e moduli passano invariati.
- La revisione (`quoteProjection`) copre solo i campi che questa build modifica: un campo sconosciuto cambiato da un'altra build non genera conflitto (ma non viene perso, perché la scrittura riporta quello letto). Documenti di versione futura restano in sola lettura come prima.

## Cambio account, offline, sessione scaduta
- IndexedDB per utente (`the_myllo_offline_<userId>`), canale e lock per account, generazione di scope: un replay avviato per A si interrompe se lo scope cambia (anche durante la lettura della copia remota) e non scrive nulla; la voce di A resta intatta e non bloccata. `Workspace` è ricreato per identità e le scelte di conflitto in memoria vengono azzerate allo smontaggio.
- Offline: nessuna lettura remota, la voce resta in coda. Sessione scaduta durante la lettura remota (401): replay `unauthorized`, voce non marcata come conflitto, base conservata.

## Fuori ambito / residui
- Fra schede dello stesso browser il controllo con revisione attesa nella stessa transazione vale per i preventivi (editor). Clienti e impostazioni fra schede: la seconda scheda ricarica dalla copia locale condivisa al messaggio `records`; fra dispositivi vale il controllo di replay descritto sopra.
- Merge automatico campo per campo: non implementato; il conflitto è sempre una scelta esplicita.
- Eliminazione di un cliente: il controllo riguarda il cliente; i preventivi collegati sono eliminati come da conferma dell'utente (#50).

## Verifiche manuali in staging (non simulabili qui)
Da eseguire su un branch Neon isolato con due account sintetici autorizzati e due browser/dispositivi reali; registrare data, build e esito su #29/#30.
1. **Retry-After reale**: provocare un 429/503 dal Data API e verificare in DevTools che la risposta abbia `Retry-After` e `Access-Control-Expose-Headers: Retry-After`; oggi l'SDK fissato (0.10.3) non espone gli header (ADR 0002), quindi l'attesa usa il backoff locale. Esito atteso: nessuna perdita, nessun tentativo prima del termine se l'header viene esposto.
2. **CORS** del Data API per `PATCH`/`POST`/`DELETE` dall'origine di preview (preflight 204 con gli header usati dal client Neon).
3. **Commit seguito da timeout**: con throttling di rete, interrompere la connessione subito dopo l'invio di una creazione (o chiudere la scheda), riaprire: un solo record, stesso numero, coda vuota.
4. **Due dispositivi**: modificare lo stesso preventivo, cliente e impostazioni offline su A e online su B; riconnettere A: conflitto mostrato, entrambe le scelte funzionano, nessuna sovrascrittura silenziosa. Ripetere con eliminazione su A e modifica su B.
5. **Cambio account con coda pendente** e **sessione scaduta** su build di preview: nessun dato di A visibile o scritto per B; con token scaduto la coda resta intatta e riparte dopo il login.

## Test
- `tests/concurrency.test.mjs` (Node, fake IndexedDB, due istanze del modulo come due schede): revisioni, conflitto fra schede, preventivo eliminato, conflitto fra dispositivi con sovrascrittura e scarto, conferma persa, ribasamento, preventivo eliminato sul server, cambio account durante il replay, offline e sessione scaduta; clienti (conflitto, sovrascrittura, scarto, ribasamento nello stesso passaggio), impostazioni, eliminazione di preventivo e cliente modificati altrove.
- `tests/sync-uncertain-commit.test.mjs` (outbox reale + adapter Data API reale su server in memoria con visibilità per proprietario): commit seguito da timeout e riavvio, un solo record e stesso numero, modifica successiva applicata dopo la creazione; conflitto di contenuto con codice dedicato, dipendente in attesa e indipendente sincronizzato, «Sovrascrivi» sulla stessa riga con lo stesso numero, «Usa la versione del server»; riga di un altro account mai confermata.
- `tests/unknown-fields-write.test.mjs` e `tests/quote-payload-fixtures.test.mjs`: campi sconosciuti conservati in lettura e riscritti in aggiornamento e creazione.
- `tests/browser/sync-resume.spec.ts` «#29 two tabs…»: due schede, rifiuto di A con riprova selettiva dalla seconda scheda, dipendente inviato dopo A, B indipendente inviato subito, testo dedicato del conflitto di contenuto, stato «Sincronizzato» in entrambe le schede. Schermata: `docs/sync-evidence/queue-blocked-selective-320.png`.
- `tests/browser/quote-conflict.spec.ts` (fixture editor) e `tests/browser/sync-resume.spec.ts` «#30 two tabs…» (app completa, due schede, endpoint sintetici).
