# Eliminazione sicura e archivio recuperabile (#50)

Stato: lato client implementato; lato server (soft-delete) solo proposto, perché
lo schema remoto non ha `deleted_at` e `database/` appartiene a un'altra sessione.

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
- Remoto: `db.deleteClient` cancella prima i preventivi e poi il cliente, e non procede se la prima richiesta ha esito incerto (resta in coda e si ritenta). Lo schema (`quotes_client_owner_fk ... ON DELETE CASCADE`) rende comunque atomica la cancellazione dei figli a livello database: la cancellazione preventiva è ridondante ma innocua.
- Ordine di replay: la coda è ordinata e le chiavi di dipendenza (`client:<id>`) fanno sì che `createQuote`/`updateQuote` pendenti del cliente vengano inviati prima di `deleteClient`.

### Conflitti e offline

- Eliminazione offline: la voce resta in coda e viene riprodotta al ritorno della rete (stesso motore #29/#30).
- Preventivo già eliminato su un altro dispositivo e modifica offline in coda: la modifica è bloccata come "non trovato", mai ricreata.
- Preventivo eliminato in un'altra scheda con editor aperto: `QuoteConflictError(deleted)` mostra lo stato esplicito "eliminato altrove".
- Un'eliminazione in attesa nella finestra è visibile solo in questa scheda: l'altra scheda vede ancora il record fino al commit; se lo modifica nel frattempo, la cancellazione confermata prevale (l'utente ha confermato di eliminare il cliente con i suoi preventivi).

## Proposta lato server (non implementata)

Migrazione da realizzare dalla sessione che possiede `database/`:

```sql
ALTER TABLE public.clients ADD COLUMN deleted_at timestamptz;
ALTER TABLE public.quotes  ADD COLUMN deleted_at timestamptz,
                           ADD COLUMN deleted_with_client boolean NOT NULL DEFAULT false;
CREATE INDEX clients_user_live_idx ON public.clients (user_id, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX quotes_user_live_idx  ON public.quotes  (user_id, created_at DESC) WHERE deleted_at IS NULL;
```

- `soft_delete_client(id)` (funzione SECURITY INVOKER, una transazione): imposta `deleted_at = now()` sul cliente e, sui preventivi attivi, `deleted_at = now(), deleted_with_client = true`. `restore_client(id)` annulla solo i preventivi con `deleted_with_client` e lo stesso istante. Le RLS esistenti per `user_id` restano valide.
- Le letture dell'archivio (`fetchCompleteArchive`) filtrano `deleted_at IS NULL`; una vista "Eliminati di recente" legge il resto.
- Eliminazione definitiva: job pianificato (retention 30 giorni, da allineare al modello privacy) e azione esplicita "Elimina definitivamente" dal cestino, con la stessa conferma di impatto. Le richieste di cancellazione privacy bypassano la retention.
- Il client passerebbe da `deleteClient`/`deleteQuote` a due operazioni di coda `archiveClient`/`restoreClient`; il formato di coda (`QUEUE_FORMAT_VERSION`) va incrementato e la vecchia operazione resta interpretabile per le voci già in coda.
- Una transazione unica server-side (funzione RPC) sostituirebbe la sequenza "preventivi poi cliente" della Data API.

## Residuo

- Cestino persistente e ripristino dopo la finestra di 8 s: richiede la migrazione sopra.
- Eliminazione definitiva controllata e allineamento al modello privacy: richiede lo stesso schema.
- La finestra di annullamento è per sessione di pagina: non sopravvive a un ricaricamento (vedi sopra, comportamento fail-safe).

## Verifica (#50)

| Criterio | Copertura |
| --- | --- |
| Cliente con preventivi, nessun figlio orfano | `tests/deletion.test.mjs` (transazione unica, replay con cliente per ultimo) |
| Ripristino entro la finestra | `tests/deletion.test.mjs` (undo), `tests/browser/deletion.spec.ts` |
| Eliminazione offline e conflitto | `tests/deletion.test.mjs` (offline + modifica bloccata, altra scheda) |
| Nessuna eliminazione per swipe | `tests/browser/deletion.spec.ts` (swipe) |
| Conferma con oggetto, impatto, alternative | `tests/deletion.test.mjs`, `deletion.spec.ts` |
| Cestino persistente, ripristino dopo la finestra, eliminazione definitiva controllata | NON implementato: richiede la migrazione `deleted_at` descritta sopra (proprietà di `database/`). |
