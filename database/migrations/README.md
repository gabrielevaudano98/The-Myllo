# Migrazioni del database

Base: `database/schema.sql`. Sopra, le migrazioni di questa cartella in ordine numerico.
In produzione si applicano seguendo [docs/MIGRATION-RUNBOOK-004.md](../../docs/MIGRATION-RUNBOOK-004.md).

## Numerazione

| N. | Nome | Contenuto | Onda | Stato |
| --- | --- | --- | --- | --- |
| 0002 | `0002_quote_deliveries` | registro invii | - | esistente |
| 0003 | `0003_trash_and_revisions` | cestino e revisioni tecniche | - | esistente |
| 0004 | `0004_workspaces` | imprese, membri, inviti, `workspace_id` con backfill, policy sostituite | 1 | applicata in produzione il 22/12/2026 |
| 0005 | `0005_revisions_status` | numerazione per impresa, stato del preventivo, revisioni immutabili | 1 | applicata in produzione il 22/12/2026 |
| 0006 | `0006_attachments` | allegati | 1 | applicata in produzione il 22/12/2026 |
| 0007 | `0007_catalog_templates` | listino e modelli | 2 | applicata in produzione il 22/12/2026 |
| 0008 | `0008_client_area_delivery` | area cliente pubblica (link, risposte, limite persistente, ruolo `myllo_public`) | 2 | applicata in produzione il 22/12/2026 |
| 0009 | `0009_delivery_events` | eventi di consegna deduplicati, limite invii persistente per impresa | 2 | applicata in produzione il 22/12/2026 |
| 0010 | `0010_quote_index` | colonne derivate (trigger) e indici per liste e ricerca | 2 | applicata in produzione il 22/12/2026 |
| 0011 | `0011_follow_up` | «Ricordami di richiamare» (`quote_status.follow_up_on`, RPC `myllo_set_follow_up`, chiusura automatica) | 3 | applicata in produzione il 22/12/2026 |
| 0012 | `0012_export_delete` | «Chiudi account»: RPC `myllo_delete_workspace`, coda dei file da cancellare e funzioni di pulizia per `myllo_maintenance` | 3 | applicata in produzione il 22/12/2026 |
| 0013 | `0013_client_link_requirements` | accordo sui dati accettato dal Titolare (`workspace_agreements`, RPC `myllo_accept_agreement`), condizioni per creare un link del cliente, `clientKind` nella pagina | fase 1 legale | applicata in produzione |
| 0014 | `0014_client_pdf_style` | la pagina del cliente riceve l'aspetto dei documenti scelto dall'impresa (`pdfStyle`) | aspetto del PDF | applicata in produzione il 24/12/2026 |
| 0015 | `0015_revision_pdf` | PDF davvero inviato: RPC `myllo_attach_revision_pdf` scrive `pdf_object_key`/`pdf_sha256` sulla revisione una volta sola (unica eccezione all'immutabilità) | #56 | applicata in produzione il 24/12/2026 |
| 0016 | `0016_work_sites` | cantieri (#62): tabella `work_sites` per impresa (cliente, indirizzo, note, stato attivo/archiviato), RLS come i clienti (solo il Titolare elimina), backfill una tantum dagli indirizzi del lavoro dei preventivi (id deterministico, quote_data intatto) | 0.0.4 rientro | applicata in produzione il 24/12/2026 |
| 0017 | `0017_client_notes` | note su clienti, cantieri e preventivi: tabella `client_notes` per impresa (una pagina di righe: testo, titoli, elenchi, attività con scadenza e persona), RLS come i clienti (Titolare e Collaboratore scrivono ed eliminano). Senza, l'app non mostra il riquadro «Note» | vista clienti, #134 | applicata in produzione il 26/12/2026, protezione `pre-0017-20261226` |
| 0018 | `0018_notifications` | notifiche sul dispositivo: `push_devices` e `notification_log` (nessun accesso diretto), RPC `myllo_push_save`/`myllo_push_remove`, funzioni per il ruolo `myllo_maintenance` usate da `api/cron/notifications.ts`, `quote_status.follow_up_assignee` con `myllo_assign_follow_up`. Senza, l'app non accende le notifiche e non propone a chi assegnare un richiamo | vista clienti, #134 | applicata in produzione il 26/12/2026, protezione `pre-0018-20261226` |
| 0019 | `0019_quote_numbering` | numerazione dei preventivi scelta dall'impresa: `quotes.quote_number` diventa testo (stessa colonna), formato e ripartenza in `workspace_counters`, RPC `myllo_quote_numbering` e `myllo_set_quote_numbering`. Senza, l'app dice che la scelta non è ancora disponibile e i numeri restano 1, 2, 3 | Impostazioni › Numerazione | applicata in produzione il 01/01/2027, dopo la 0020, branch `pre-0019-20270101` |
| 0020 | `0020_change_status` | «Cambia stato»: `myllo_apply_transition` accetta `send` e `draft` e lascia all'impresa ogni passaggio di stato (il cliente dal link resta vincolato), eventi `status_changed`. Il numero 0019 è della PR #233, da cui non dipende. Va applicata **prima** di pubblicare l'app: senza, i nuovi passaggi sono rifiutati | #134 | applicata in produzione il 29/12/2026, protezione: snapshot `pre-0020-20261229` |

Un numero non si riusa e non si salta avanti senza aggiornare questa tabella. Le policy sono già state
sostituite dalla 0004: non serve una migrazione "contract".

## Convenzioni

- File: `NNNN_nome.sql` e `NNNN_nome.down.sql` (obbligatorio, il test fallisce se manca).
- **Idempotente**: il test applica ogni migrazione due volte. Usare `IF NOT EXISTS`, `CREATE OR REPLACE`,
  `DROP ... IF EXISTS` prima di `CREATE POLICY`/`TRIGGER`. Una transazione sola (`BEGIN; ... COMMIT;`).
- Non modifica i dati esistenti dei documenti (il test confronta `quote_data` e `quote_number`).
- **Distruttivo**: un file (di solito il `.down.sql`) che elimina dati scritti dagli utenti inizia con
  `-- DISTRUTTIVO: <cosa si perde>`. Dopo che la funzione ha scritto dati si va solo avanti (roll-forward).
- Applicabile da un proprietario **non superuser** (`neondb_owner`).
- Ogni tabella di `public` ha RLS abilitata; le viste usano `security_invoker = true`.
- Funzioni `SECURITY DEFINER`: `SET search_path = pg_catalog, public`, nomi qualificati,
  `REVOKE EXECUTE ... FROM PUBLIC`, `GRANT` solo ai ruoli necessari, controllo esplicito del chiamante.
- Ogni migrazione ha i suoi test in `database/tests/`.

## Test

`npm run test:migrations` usa un PostgreSQL locale usa-e-getta (versione 16 o superiore; binari `initdb`, `pg_ctl`, `psql`, `pg_dump`;
`PG_BIN` per indicarli; da root passa all'utente `postgres`). Exit 3 se PostgreSQL manca: non è un successo.
Emula di Neon: proprietario `neondb_owner` non superuser, ruoli `authenticated` e `anonymous`,
`auth.user_id()` (legge `app.uid`). Non emula il Data API né JWT: per quelli
`scripts/neon-branch-check.mjs` su un branch Neon.

Controlli che fanno fallire il test: funzione `SECURITY DEFINER` eseguibile da `PUBLIC` o `anonymous`,
tabella di `public` senza RLS, vista senza `security_invoker`.

File `database/tests/NNNN_nome.sql` (`000_baseline.sql` copre lo stato attuale): SQL con `DO`/`ASSERT`,
eseguito da `neondb_owner` sul database già migrato, in una transazione annullata dal runner (non scrivere
`COMMIT`). Il database contiene altri dati sintetici: usare id propri (es. `t004-...`) e filtrare su quelli.
Per i controlli RLS: `SET ROLE authenticated; SET app.uid = '...';`.
