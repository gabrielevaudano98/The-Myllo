# Eliminazione sicura e archivio recuperabile (#50)

Stato: cestino recuperabile ("Eliminati") implementato lato client e lato server nella migrazione
`database/migrations/0003_trash_and_revisions.sql` (**non ancora applicata**: serve l'approvazione del
proprietario, procedura sotto). Il codice funziona con entrambi gli schemi: finché la migrazione non è
applicata il comportamento resta quello descritto in «Cosa fa oggi il client» (eliminazione definitiva dopo
la finestra di annullamento).

## Cosa fa oggi il client

| Aspetto | Comportamento |
| --- | --- |
| Conferma cliente | `deleteClientConfirmation` (src/domain/deleteConfirmation.ts): nome del cliente, numero e elenco (max 5, poi "e altri N") dei preventivi eliminati con lui, alternativa "Rivedi i preventivi" se ce ne sono. Il focus parte su "Annulla". |
| Conferma preventivo | Numero, oggetto e cliente; avvisa che si può annullare per qualche secondo. |
| Finestra di annullamento | `UNDO_WINDOW_MS` = 8 s (src/domain/deferredDeletion.ts). Dopo la conferma l'elemento sparisce dall'interfaccia e compare il toast "Annulla". Nulla viene scritto in IndexedDB né nell'outbox finché la finestra è aperta. |
| Annulla | Toglie solo la marcatura "nascosto": i record non sono mai stati toccati, quindi lo stato precedente è ripristinato esattamente e non esiste alcuna voce in coda. |
| Fine finestra | `stageDeleteClient` / `stageDeleteQuote`: una sola transazione IndexedDB cancella la copia locale (cliente + tutti i preventivi figli) e accoda `deleteClient` / `deleteQuote`. |
| Pagina nascosta o chiusa | `pagehide` e `visibilitychange: hidden` eseguono subito il commit di tutte le eliminazioni in attesa. Motivo: l'utente le ha già confermate esplicitamente; lasciarle solo in memoria e perdere il timer con la scheda sospesa renderebbe l'esito ambiguo. Se il browser uccide la pagina prima che la transazione finisca, il record è ancora salvato e ricompare al riavvio: l'intento si può ritardare o perdere, mai applicare a metà. Conseguenza: passando in un'altra app l'annullamento non è più disponibile. |
| Swipe | Nessuna azione di eliminazione è collegata a un gesto. Si elimina solo da menu "Elimina cliente" o dalla voce del preventivo, sempre con conferma (test `deletion.spec.ts`). |

### Nessun figlio orfano

- Locale: `stageDeleteClientRecords` cancella cliente e preventivi nella stessa transazione, insieme alla voce `deleteClient`.
- Locale, altra scheda: `stageNewQuote` ora verifica nella stessa transazione che il cliente esista; altrimenti rifiuta con `ClientMissingError` ("Il cliente è stato eliminato in un'altra scheda"). Una modifica di un preventivo del cliente eliminato è già rifiutata da `stageQuote` con `QuoteConflictError(deleted)` (#30).
- Remoto, schema attuale: `db.deleteClient` cancella prima i preventivi e poi il cliente, e non procede se la prima richiesta ha esito incerto (resta in coda e si ritenta). Lo schema (`quotes_client_owner_fk ... ON DELETE CASCADE`) rende comunque atomica la cancellazione dei figli a livello database: la cancellazione preventiva è ridondante ma innocua. Con 0003 la cascata nel cestino è fatta dal trigger del database nella stessa istruzione.
- Ordine di replay: la coda è ordinata e le chiavi di dipendenza (`client:<id>`) fanno sì che `createQuote`/`updateQuote` pendenti del cliente vengano inviati prima di `deleteClient`.

### Conflitti e offline

- Eliminazione offline: la voce resta in coda e viene riprodotta al ritorno della rete (stesso motore #29/#30).
- Preventivo già eliminato su un altro dispositivo e modifica offline in coda: la modifica è bloccata come "non trovato", mai ricreata.
- Preventivo eliminato in un'altra scheda con editor aperto: `QuoteConflictError(deleted)` mostra lo stato esplicito "eliminato altrove".
- Un'eliminazione in attesa nella finestra è visibile solo in questa scheda: l'altra scheda vede ancora il record fino al commit; se lo modifica nel frattempo, la cancellazione confermata prevale (l'utente ha confermato di eliminare il cliente con i suoi preventivi).

## Cestino recuperabile, "Eliminati" (migrazione 0003)

### Schema
- `clients.deleted_at`, `quotes.deleted_at` (timestamptz, NULL = attivo) e `quotes.deleted_with_client`
  (boolean, default false). Righe esistenti: attive, nessun valore cambiato.
- Trigger (tutti `SECURITY INVOKER`: valgono le RLS del proprietario, nessuna nuova policy o grant):
  - `myllo_*_trash_stamp`: la data di eliminazione è quella del server (`now()`), una riga già nel cestino
    conserva la sua; un preventivo non può tornare attivo se il suo cliente è nel cestino (errore `23503`).
  - `myllo_clients_trash_cascade`: spostare un cliente nel cestino sposta, **nella stessa istruzione**, i suoi
    preventivi attivi (`deleted_with_client = true`); ripristinarlo riporta esattamente quelli. Un preventivo
    eliminato da solo prima resta nel cestino. Nessun orfano, nessuno stato parziale.
- Eliminazione definitiva = `DELETE` della riga **solo se è nel cestino**; i preventivi seguono il cliente
  (`ON DELETE CASCADE`, anche `quote_deliveries`).
- Conservazione: `TRASH_RETENTION_DAYS = 30` (`src/domain/trash.ts`). Gli elementi più vecchi sono eliminati
  definitivamente quando la schermata Eliminati legge il cestino dal server (`purgeExpiredTrash`, solo righe
  dell'account). Facoltativo lato server con pg_cron: vedi «Pulizia pianificata».

### Comportamento dell'app
| Caso | Schema con 0003 | Schema attuale (senza 0003) |
| --- | --- | --- |
| Conferma | "Andrà negli Eliminati: potrai ripristinarlo per 30 giorni" | come prima: definitiva dopo qualche secondo |
| Fine finestra di 8 s | `deleteClient`/`deleteQuote` in coda; il record passa nel cestino locale (stessa transazione IDB) | `deleteClient`/`deleteQuote` in coda, nessun cestino |
| Replay | `PATCH deleted_at` (soft delete, filtro `deleted_at=is.null`, ed eventuale `revision=eq.N`) | `DELETE` come prima |
| Archivio | letture con `deleted_at=is.null` | invariato |
| Eliminati (Impostazioni › Eliminati, `#/impostazioni/eliminati`) | elenco clienti (con i preventivi eliminati insieme) e preventivi; Ripristina, Elimina definitivamente, Svuota Eliminati | avviso «Eliminati non ancora attivo» |

- **Rilevamento dello schema** (`db.getServerFeatures`): una lettura `select=id,revision,deleted_at&limit=1`
  limitata all'account. `42703` (colonna inesistente) o `PGRST204` = schema attuale; qualsiasi altro errore
  è lanciato (transitorio: la voce resta in coda, **mai** un ripiego distruttivo indovinato). Lo schema attuale
  viene ricontrollato dopo 5 minuti, così una migrazione applicata dopo il deploy è vista senza ricaricare.
  Se uno schema migrato risponde poi `42703`/`PGRST204` (rollback), l'operazione è ripetuta subito nel modo
  attuale. Il risultato è ricordato in `localStorage` (`myllo:server-schema`, solo un flag, nessun dato).
- **Offline**: il cestino del dispositivo è un record dello store `settings` (`__myllo_trash`, nessun cambio di
  schema IndexedDB) con le righe locali complete (foto comprese: `sweepBlobs` le considera in uso). Ogni
  passaggio dentro/fuori dal cestino avviene nella stessa transazione che scrive la coda:
  - Ripristina: righe rimesse in `clients`/`quotes`, eventuale `deleteClient`/`deleteQuote` ancora in coda
    annullato, `restoreClient`/`restoreQuote` accodato (idempotente: riga già attiva = confermato).
  - Elimina definitivamente / Svuota: rimosso dal cestino locale, `purgeClient`/`purgeQuote` accodati dopo
    l'eventuale eliminazione ancora in coda.
  - Con rete e coda senza operazioni di cestino, la schermata sostituisce la copia locale con quella del
    server (tenendo le copie locali con le foto).
- **Nuovi tipi di coda** (`restoreClient`, `restoreQuote`, `purgeClient`, `purgeQuote`): le build precedenti li
  mettono in quarantena e li conservano (#101), formato coda invariato.
- **Conflitti**: ripristino di un elemento già eliminato definitivamente altrove → bloccato «elemento non più
  presente sul server». Eliminazione definitiva di un elemento ripristinato su un altro dispositivo → conflitto
  esplicito con **Elimina comunque** / **Mantieni il ripristino** (mai cancellato in silenzio). Un preventivo
  non si ripristina finché il suo cliente è negli Eliminati (UI disabilitata, server `23503`). Eliminazione di
  un record modificato altrove: conflitto di revisione come in docs/CONCURRENCY.md.

### Procedura per il proprietario: applicare, verificare, ripristinare
Ordine consigliato: **1) backup/branch → 2) prova sul branch → 3) deploy del codice (anche prima, funziona
senza migrazione) → 4) migrazione in produzione → 5) verifica**. Nessun agente l'ha applicata.

1. **Backup**: in Neon creare un branch dalla produzione (es. `pre-0003-AAAAMMGG`) o uno snapshot; annotare
   il punto di ripristino. In locale `npm run test:migrations` (PostgreSQL usa-e-getta, dati sintetici) deve
   finire con `ALL OK`.
2. **Prova sul branch**: eseguire `database/migrations/0003_trash_and_revisions.sql` (una transazione,
   idempotente) sul branch, poi la verifica SQL qui sotto. Facoltativo: una preview puntata al Data API del
   branch, eliminare/ripristinare un cliente sintetico.
3. **Produzione**: eseguire lo stesso file sul branch di produzione. Se il Data API non vede subito le colonne:
   `NOTIFY pgrst, 'reload schema';` (innocuo).
4. **Verifica SQL** (sola lettura, tranne il blocco con ROLLBACK):
   ```sql
   -- 6 righe: revision su clients/quotes/company_settings, deleted_at su clients/quotes, deleted_with_client su quotes
   SELECT table_name, column_name, data_type, is_nullable, column_default
     FROM information_schema.columns
    WHERE table_schema = 'public' AND column_name IN ('revision', 'deleted_at', 'deleted_with_client')
    ORDER BY 1, 2;
   -- 6 trigger myllo_*
   SELECT tgrelid::regclass, tgname FROM pg_trigger WHERE tgname LIKE 'myllo\_%' AND NOT tgisinternal ORDER BY 1, 2;
   -- RLS ancora attiva (t, t, t) e policy invariate
   SELECT relname, relrowsecurity FROM pg_class WHERE oid IN ('public.clients'::regclass, 'public.quotes'::regclass, 'public.company_settings'::regclass);
   SELECT tablename, policyname FROM pg_policies WHERE schemaname = 'public' ORDER BY 1, 2;
   -- Subito dopo l'applicazione: 0 righe nel cestino, nessuna revisione diversa da 1
   SELECT (SELECT count(*) FROM public.clients WHERE deleted_at IS NOT NULL OR revision <> 1) AS clients,
          (SELECT count(*) FROM public.quotes  WHERE deleted_at IS NOT NULL OR revision <> 1) AS quotes;
   -- Il server incrementa la revisione (nessuna modifica resta: ROLLBACK)
   BEGIN;
   UPDATE public.clients SET name = name WHERE id = (SELECT id FROM public.clients LIMIT 1) RETURNING revision; -- 2
   ROLLBACK;
   ```
   Nell'app (dopo un ricaricamento o entro 5 minuti): Impostazioni › Eliminati non mostra più «non ancora attivo»,
   la conferma di eliminazione parla degli Eliminati.
5. **Rollback**:
   - Codice: non serve (funziona con e senza migrazione).
   - Schema: decidere prima cosa fare degli elementi nel cestino. `0003_trash_and_revisions.down.sql` **non**
     li cancella: tornano attivi nell'archivio. Per eliminarli invece, prima del down (tutti gli account!):
     `DELETE FROM public.quotes WHERE deleted_at IS NOT NULL; DELETE FROM public.clients WHERE deleted_at IS NOT NULL;`.
     Poi eseguire `0003_trash_and_revisions.down.sql` (una transazione), oppure ripristinare il branch del punto 1
     (perde le scritture successive). Le app aperte se ne accorgono al primo `42703` e tornano al comportamento attuale.

### Pulizia pianificata (facoltativa)
Se pg_cron è disponibile, un job giornaliero come proprietario del database:
`DELETE FROM public.quotes WHERE deleted_at < now() - interval '30 days'; DELETE FROM public.clients WHERE deleted_at < now() - interval '30 days';`
Senza job, la pulizia avviene per account all'apertura di Eliminati. Una richiesta di cancellazione privacy non
aspetta la conservazione: Svuota Eliminati (o `DELETE` per `user_id` da parte del proprietario).

## Residuo

- La finestra di annullamento di 8 s resta per sessione di pagina (vedi sopra); dopo, con 0003, l'elemento è
  negli Eliminati.
- Senza la migrazione applicata in produzione il cestino persistente non è attivo: è una decisione del
  proprietario (procedura sopra).
- Le foto di riferimento restano solo sul dispositivo (come per ogni documento): un elemento ripristinato da un
  altro dispositivo torna senza i byte delle foto.

## Verifica (#50)

| Criterio | Copertura |
| --- | --- |
| Cliente con preventivi, nessun figlio orfano | `tests/deletion.test.mjs`; `tests/trash-outbox.test.mjs` (cestino, ripristino, eliminazione definitiva: nessun preventivo orfano); `scripts/verify-migrations.sh` (cascata atomica su PostgreSQL reale) |
| Ripristino entro la finestra | `tests/deletion.test.mjs` (undo), `tests/browser/deletion.spec.ts` |
| Ripristino dopo la finestra (cestino) | `tests/trash-revisions-repository.test.mjs`, `tests/trash-outbox.test.mjs`, `tests/browser/trash.spec.ts` |
| Eliminazione offline, ripristino offline, conflitto | `tests/deletion.test.mjs`; `tests/trash-outbox.test.mjs` (ripristino offline, annullamento della cancellazione in coda, conflitto su eliminazione definitiva); `tests/browser/trash.spec.ts` (ripristino offline dall'UI) |
| Eliminazione definitiva controllata, Svuota | `tests/trash-domain.test.mjs` (testi), `tests/browser/trash.spec.ts` |
| Schema attuale (senza 0003) | `tests/trash-revisions-repository.test.mjs`, `tests/trash-outbox.test.mjs`, `tests/browser/trash.spec.ts` «baseline» |
| Migrazione: additiva, RLS, down | `tests/trash-domain.test.mjs`, `npm run test:migrations` |
| Nessuna eliminazione per swipe | `tests/browser/deletion.spec.ts` (swipe) |
| Conferma con oggetto, impatto, alternative | `tests/deletion.test.mjs`, `deletion.spec.ts`, `trash.spec.ts` |
