# Indice dei preventivi (#58, parte a) — nota tecnica e prestazioni

Pacchetto P2-F della 0.0.4. La parte b (#58b: `QuoteSummary` nei tipi delle liste) resta a P3-E.

## Cosa cambia

- **Server (migrazione 0010)**: colonne derivate su `quotes` (`subject`, `quote_date`, `doc_created_at`,
  `quote_type`, `schema_version`, `gross_cents`, `net_cents`, `updated_at`) scritte solo dal trigger
  `myllo_zy_quotes_index`. Un client non può falsarle: sono ricalcolate quando cambia `quote_data`,
  altrimenti ricopiate. Indici `(workspace_id, updated_at DESC, id DESC)`, `(workspace_id, client_id)`,
  trigram GIN su `lower(subject)` (fallback btree se `pg_trgm` manca).
- **Client**: con la 0010 l'archivio legge clienti + righe indice (pagine da 500, senza `quote_data`) e
  scarica i documenti solo quando servono. Senza la 0010 (o se torna 42703) resta la lettura completa di oggi.
- `Client.quotes` resta `Quote[]`: un preventivo noto solo dall'indice è una **riga d'elenco** ("shell") con
  numero, oggetto, totale, tipo e data, contenuto vuoto e il marcatore `__mylloIndexShell`.

## Totali: scelta

Nessuna formula di prezzo in SQL. `gross_cents` = `totalCost` memorizzato nel documento (lo stesso numero
che le liste mostravano leggendo tutto il JSON), arrotondato come `cents()` (jsonb conserva il decimale esatto,
`round` di PostgreSQL arrotonda la metà lontano da zero: stessi risultati, provati dagli stessi casi in
`database/tests/0010_quote_index.sql` e `tests/quote-index.test.mjs`). `net_cents` = totale quando non si
calcola IVA (documenti 0.0.3, «IVA esclusa», forfettario), `NULL` con un'aliquota: l'imponibile esatto lo
ricava solo il dominio (`api/_lib/quoteTotals.ts`); una divisione inversa darebbe centesimi sbagliati.
Totali "client-provided" scartati: le build vecchie non li manderebbero e una colonna in più nel payload
romperebbe le scritture sui server senza 0010 (PGRST204).

## Quali documenti stanno sul dispositivo

`planIndexSync` (src/domain/quoteIndex.ts), a ogni aggiornamento:

- copia locale della **stessa revisione** del server → tenuta, nessun download;
- copia locale di una revisione diversa → riletta;
- i **200 modificati più di recente** → letti e salvati (lavoro offline in cantiere);
- documenti di schema più nuovo → sempre letti (sola lettura con il JSON grezzo);
- al massimo **300** letture per aggiornamento; il resto resta riga d'elenco fino all'apertura.

Primo aggiornamento dopo l'installazione della 0010: le copie locali senza voce d'indice si tengono solo se
la riga del server non è cambiata dopo l'ultimo aggiornamento completo (margine 10 minuti per l'orologio).
Se l'orologio del dispositivo sbaglia di più, il rischio è una copia vecchia: la modifica viene comunque
fermata come conflitto al momento dell'invio (controllo della revisione in coda), mai sovrascritta.

## Garanzie sulla riga d'elenco

- L'editor si apre solo dopo `useQuoteDetail` = `ready` (App.tsx): mai su una riga d'elenco.
- `handleUpdateQuote` rifiuta una riga d'elenco; `offline.stageQuote` lancia `QUOTE_SHELL_WRITE`;
  `db.createQuote/updateQuote` rifiutano (errore permanente, la coda lo mostra).
- Eliminare un preventivo non scaricato: prima lo si legge (online); offline → messaggio chiaro.
- IndexedDB: le righe d'elenco non entrano mai nello store `quotes`; stanno in `quote_index` con
  `detail: false`. Un preventivo eliminato sul dispositivo (voce con `detail: true`) non ricompare.
- Apertura offline di un preventivo non salvato: «Questo preventivo non è salvato sul dispositivo.
  Collegati a internet per aprirlo.» con Riprova (riprova da solo al ritorno della rete).

## Misure (test sintetici, Node, `tests/quote-index.test.mjs`)

1 000 clienti / 10 000 preventivi (`tests/fixtures/synthetic-archive.mjs`, documenti ~1 KB, senza foto):

| | prima (lettura completa) | dopo (indice) |
| --- | --- | --- |
| richieste per l'archivio a freddo | 20 clienti + 200 preventivi (pagine da 50) | 2 clienti + 20 indice (pagine da 500) + 4 dettagli |
| JSON dei preventivi | 10,2 MB | 3,4 MB di indice + 200 documenti |
| mappatura in memoria | — | ~155 ms |

Con 3 000 preventivi: 2 + 6 + 4 richieste in sequenza. I documenti reali sono più grandi (stanze, note,
moduli), quindi il guadagno cresce. LCP/INP nel browser non sono misurati qui: servono il test perf
(`npm run test:perf`) con questo archivio e un branch Neon con la 0010 (vedi sotto).

## EXPLAIN

`database/tests/0010_quote_index.sql` crea 10 000 preventivi in 200 imprese e, come membro (RLS attiva),
verifica che pagina dell'indice, modifiche recenti, preventivi di un cliente e dettaglio usino un indice e
mai `Seq Scan on quotes`. La ricerca trigram su `lower(subject)` è verificata come proprietario: sotto RLS
l'operatore `LIKE` non è *leakproof*, quindi il planner può non usarla per il ruolo `authenticated`; oggi la
ricerca è fatta sul dispositivo e l'indice serve a future RPC di ricerca.

**Da fare dal proprietario**: applicare la 0010 su un branch Neon (runbook) e allegare `EXPLAIN (ANALYZE)`
della pagina indice con l'archivio sintetico.

## Ricerca offline

`searchLocalArchive` cerca su cliente (nome, città, indirizzo, telefono, email) e preventivo (numero,
oggetto, tipo) anche sulle righe d'elenco, e indica «Risultati solo dal dispositivo» quando non c'è rete.
Il montaggio dell'etichetta nella schermata dell'archivio spetta al pacchetto che possiede la lista (P3-A/P3-E).
