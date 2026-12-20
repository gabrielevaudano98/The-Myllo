# ADR 0008 — Accesso dati, schema e compatibilità (#27, #28–#32)

Stato: accettata come piano; contratto attuale parziale e rollout incrementale. Non è una migrazione eseguita.

## Modello e confini attuali

- `types.ts` è il contratto TypeScript condiviso; non è una validazione runtime di JSON esterno. `src/domain` contiene funzioni pure per importi, sconti, validazioni e selettori. Il codice non deve rivalutare automaticamente lo storico con un nuovo listino.
- UI → servizi tipizzati → adapter concreto `src/integrations/neon/client.ts` e IndexedDB. ESLint vieta UI → integrations (ADR 0001); completare contratti runtime e repository applicativi senza introdurre dipendenze dalla rete nel dominio.
- `database/schema.sql` è la definizione SQL di base (clienti, preventivi con numero generato dal DB, impostazioni; RLS owner). Non è un sistema di migrazioni versionate; il JSON della quote vive in `quote_data`, con ID e riferimento proprietario in colonne. `db.ts` mappa i record, `sanitizeQuoteForDb` scrive `schemaVersion: 1` e limita le reference photo al riferimento.
- `archiveContract.ts` prova completezza e unicità delle pagine; `archiveSnapshot.ts` usa tale contratto e mappa righe. Non è un validatore completo del payload JSON. La lettura non paginata in `db.getClientsWithQuotes` contiene un mapping parallelo: consolidarlo in un unico decoder senza cambiare interpretazione dei record.
- `inspectQuoteRecord` scarta forme top-level incompatibili (null/non-object/array, versione non numerica/finita o futura, liste top-level non array e campi numerici indicati non finiti). Se mancano alcuni campi, il mapping applica default legacy, ma non controlla tutti i campi annidati, tipi quote, compatibilità semantica degli importi o le estensioni sconosciute. Una shape ammessa non garantisce ancora che sia editabile senza perdita.
- Un record riconosciuto come incompatibile viene isolato in `UnreadableQuote.raw`; `UnreadableQuoteRow` nella scheda cliente offre copia dei dati senza aprirlo/modificarlo, e gli altri record restano consultabili. È un percorso di recupero per **i casi riconosciuti**, non la prova che tutte le incompatibilità siano rilevate o che tutti gli unknown field dei record noti siano preservati in round trip. Il delete di un cliente può comunque coinvolgere le quote collegate: vedi #50.
- IndexedDB `DB_VERSION=2` per utente, formato coda `QUEUE_FORMAT_VERSION=1`; apertura additiva e versionchange, quarantena di operazioni non interpretabili con dipendenze trattenute, token persistito per sostituzione cache. Le transazioni stage e l'ack per chiave originale evitano metà commit e sostituzione da risposte obsolete. Un upload in esito incerto deve riconciliare ID e proprietario invece di creare un nuovo record; attualmente `db.createClient/createQuote` riconoscono conflitti ID tramite lettura scoping, non provano il contenuto/comando identico. Aggiornamento quote remoto usa ID+owner, non ancora revisione CAS. Separare i problemi #29 e #30.

## Decisione: migrazione strangler in ordine

1. Stabilizzare dominio puro e decoder dei confini (`unknown` → contratto tipizzato oppure risultato incompatibile). Definire una sola interpretazione storico/corrente, con fixture vecchie, incomplete, corrotte, future, valori zero, null, estensioni e versioni sconosciute. Preservare originale e offrire recupero read-only quando incompatibile. Unknown non equivale a record vuoto; distinguere omissione legittima da invalidità. Nessuna riscrittura al solo read. Provare round-trip di tutti i campi conservati, prezzi storici/lingua/foto e gli stessi decoder per archivio paginato, percorso locale e replay.
2. Estrarre comandi applicativi e repository locali/remoti con esiti espliciti. La coda rappresenta operazioni idempotenti con scope e dipendenze; introdurre identificatore di operazione/revisione e confronto sul server prima di considerare confermato un esito dubbio. Mantenere compatibilità con coda preesistente, non alterare numerazioni in retry.
3. Preparare schema remoto additivo e versionato (migrazioni #32). Revisione/CAS e conflitti leggibili (#30), RLS/ownership e fixture a due account; nessun overwrite silenzioso di modifiche concorrenti tra dispositivi.
4. Proiettare UI e PDF dalla stessa revisione deterministica; invio lega contenuto alla revisione autorizzata. Funzionalità di restore/delete e tracking email dipendono dal confine dati verificato (#34/#50).

Ogni fase è piccola, testata e rilasciabile senza big-bang. La UI nuova legge ciò che scrive la precedente, la precedente tollera quanto scritto dalla nuova oppure l'attivazione è impedita. Non cambiare simultaneamente formato documento, formato outbox, migrazione DB e frontend senza un test isolato per ciascun confine.

## Checklist obbligatoria per una futura migrazione dati

| Fase | Artefatto/prova da aggiungere a ogni PR di migrazione |
|---|---|
| Prima del cambiamento | Inventario versioni, invarianti di identità/importi/numero/foto/coda, snapshot sintetici pre-migrazione; pianificare rollback code/data distinto. |
| Espansione | Migrazione numerata e controlli schema su branch Neon isolato, test applicazione da schema precedente e idempotenza secondo contratto, RLS con due account non reali, FK, index e query. Nessun cambiamento distruttivo senza backup verificato e restore provato. |
| Compatibilità | Matrice lettore vecchio/nuovo × writer vecchio/nuovo, fixture versioni vecchie/incomplete/future, read-only/recovery e assenza di write in lettura; transazione interrotta, replay dopo timeout, due schede. |
| Attivazione | Deploy compatibile prima delle scritture nuove; canary/test isolato e log senza payload. Nessuna migrazione di produzione o configurazione non autorizzata. |
| Stabilizzazione / eventuale contract | Confrontare invarianti, verificare non esistenza di scrittori/lettori incompatibili; nuova PR e nuova prova backup/restore prima di rimuovere vecchi dati/colonne. |

Rollback web tramite Vercel e revert PR. Un cambio di schema DB non è annullato dal rollback web. IndexedDB non permette di aprire con un numero di versione inferiore: un semplice cambio additivo **non** rende eseguibile una build che apre esplicitamente la vecchia versione. Prima di ogni bump, rilasciare e verificare un lettore compatibile con il futuro schema o pianificare un forward-fix (non cancellare DB/coda); separare anche la revisione del formato logico della coda. Vedi `docs/ROLLBACK.md` per procedura e limiti.

## Evidenze e lacune verificate sul baseline

- `tests/db-retry.test.mjs`: fixture di dieci record schema 1, record futuro (versione 99) e record null nel lettore non paginato; il record futuro mantiene raw, nessun update/upsert. Non copre l'intero contratto storico/annidato né il percorso paginato + IndexedDB.
- `tests/archive-snapshot.test.mjs`: lettura paginata completa, pagina interrotta, forma parziale rifiutata, persistenza lingua. `tests/offline.test.mjs`: atomicità, snapshot token, future-format queue, downgrade/reopen/upgrade, blocchi e dipendenze; `tests/browser/offline-recovery.spec.ts`: upgrade sintetico e versionchange con due schede, draft/foto/coda preservati.
- `tests/architecture.test.mjs` e lint verificano dipendenze verso adapter; `tests/price-generative.test.mjs`, `pricing-consistency.test.mjs`, `pdf-golden.test.mjs` e `pdf-totals.test.mjs` sono regressioni del dominio/proiezione.
- La policy "ogni migrazione ha fixture e test" è un requisito del piano; non esiste ancora qui una suite di migrazioni SQL versionata e provata. Manca una prova completa di compatibilità runtime sui payload vecchi/incompleti/futuri, inclusi nested e conservazione originale su tutti i lettori. #27 non va dichiarata interamente soddisfatta finché i relativi criteri di prova rimangono senza evidenza.
