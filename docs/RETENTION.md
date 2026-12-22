# Conservazione dei dati (retention) 0.0.4

Stato: **proposta**, pacchetto P3-F (#63). Ogni voce distingue ciò che il codice fa oggi da ciò che è proposto. Le voci marcate **da confermare con il consulente** non sono ancora decisioni: servono al proprietario per decidere con il consulente prima di pubblicare l'informativa. Le durate proposte sono numeri di lavoro, non valori legali.

Principio guida: conservare il minimo necessario per la prova commerciale e per il ripristino, cancellare il resto a una scadenza dichiarata, non copiare i dati fuori dai fornitori già elencati in `docs/PRIVACY-INVENTARIO.md`.

## 1. Tabella

| Dato | Oggi (codice di questo ramo) | Proposta | Stato della proposta | Riferimento |
| --- | --- | --- | --- | --- |
| Cestino («Eliminati») di clienti e preventivi | 30 giorni (`TRASH_RETENTION_DAYS = 30`). La pulizia avviene quando si apre Eliminati (`purgeExpiredTrash`) o con un job pg_cron facoltativo. Il cron di manutenzione oggi **non** lo fa. | 30 giorni, con job giornaliero che non dipende dall'apertura della schermata | confermata nel codice; il job è da attivare | `src/domain/trash.ts`, `docs/DELETION.md`, migrazione 0005 (`myllo_purge_expired_trash`) |
| Preventivi attivi | fino a cancellazione | invariato | confermata | — |
| Revisioni inviate (snapshot immutabile del preventivo inviato) | cascata: con l'eliminazione definitiva del preventivo, le revisioni vanno via (`ON DELETE CASCADE`, purge di 0005) | conservare le revisioni inviate per un periodo più lungo del preventivo, perché un documento consegnato a terzi può servire come prova. Periodo da stabilire (ipotesi: 5 anni dall'invio, come termine fiscale generico) | **da confermare con il consulente** (ADR 0012, conseguenze: risposta del consulente richiesta) | `docs/adr/0012-revisioni-e-stato.md`, migrazione 0005 |
| PDF della revisione e logo nello snapshot | oggetto in Object Storage, marcato `pinned` alla finalizzazione | come le revisioni: non si cancellano finché la revisione esiste | proposta coerente con R-42 | migrazione 0006 (`pinned`) |
| Risposte del cliente (`quote_responses`: accetta, rifiuta, domanda, nome, messaggio, versione del testo) | con il preventivo; cascata alla cancellazione | conservate come le revisioni inviate, perché sono la prova dell'accettazione | **da confermare con il consulente** | migrazione 0008 |
| Indirizzo IP (in forma HMAC) nelle risposte | azzerato dopo 90 giorni dal cron giornaliero (`myllo_public_maintenance`) | 90 giorni (ipotesi: il tempo di una contestazione o di un abuso) | confermata nel codice; durata da confermare con il consulente | `api/cron/maintenance.ts`, migrazione 0008 |
| Accordi sui dati (`workspace_agreements`) | finché esiste l'impresa; cascata con «Chiudi account» | conservati per un periodo dopo la chiusura, come prova dell'accordo | **da confermare con il consulente** | migrazione 0013 |
| Chiavi di frequenza (`public_throttle`, hash del token e HMAC dell'IP) | eliminate dopo 2 giorni dal cron | 2 giorni | confermata nel codice | migrazione 0008 |
| Condivisioni (`quote_shares`, hash del token, primo e ultimo accesso) | scadenza del link: 30 giorni di default, massimo 90 giorni | invariato; alla scadenza il link non apre più, la riga resta come traccia fino alla cancellazione del preventivo | confermata nel codice; cancellazione della riga da decidere | migrazione 0008 |
| Allegati (foto dei lavori, planimetrie) | soft delete con `deleted_at`; il cron giornaliero elimina riga e file dopo 30 giorni, i caricamenti `pending` dopo 24 ore e i file di preventivi o clienti eliminati definitivamente; oggetti `pinned` mai | 30 giorni dopo `deleted_at`; oggetti `pending` non completati dopo 24 ore; oggetti `pinned` mai | implementata (migrazione 0012, a lotti di 100 al giorno); attiva dopo migrazione e variabili | `docs/adr/0013-allegati-e-area-cliente.md`, `api/cron/maintenance.ts` |
| Coda di cancellazione degli oggetti (`attachment_purge_queue`) | riempita da «Chiudi account» e dalla pulizia; svuotata dal cron giornaliero solo dopo la conferma dello storage (204 o 404) | cancellazione degli oggetti entro 7 giorni dalla richiesta | implementata (100 oggetti al giorno: con code più lunghe il tempo cresce) | migrazione 0012 |
| Foto e dati sul dispositivo (IndexedDB) | restano finché l'utente non elimina o non esce dall'account; se la membership cade, il DB locale di quell'impresa è cancellato (ADR 0011) | invariato; cancellazione alla perdita di accesso | confermata nel codice | `docs/adr/0011-impresa-e-ruoli.md` |
| Registro invii (`quote_deliveries`, ID provider, stato, SHA-256 del documento) | con il preventivo | conservato come la revisione inviata | **da confermare con il consulente** | migrazione 0002 |
| Eventi di consegna (`quote_delivery_events`) | con il preventivo | 12 mesi dopo l'evento, poi cancellazione (sufficienti per «Non consegnato») | proposta; cancellazione da implementare | migrazione 0009 |
| Email di invio e log del provider (Resend) | 30 giorni (durata indicata in `docs/RUNBOOK-OBSERVABILITY.md`, da verificare nel pannello) | 30 giorni | da verificare nel pannello Resend | `docs/RUNBOOK-OBSERVABILITY.md` |
| Log runtime di Vercel | quelli del piano attivo (1 ora sul piano Hobby, secondo lo spike); nessun log drain | invariato; nessuna esportazione fuori da Vercel senza decisione | confermata; piano da decidere | `docs/SPIKE-004-provider.md` §5 |
| Report CSP | non esistono (nessun endpoint) | 30 giorni se attivati | proposta | `docs/RUNBOOK-OBSERVABILITY.md` |
| Registro delle attività dell'impresa (`workspace_audit`) | conservato; senza nomi e dettagli nelle voci di cancellazione (0012) | 24 mesi, poi cancellazione; alla chiusura dell'impresa resta solo il conteggio | **da confermare con il consulente** | migrazione 0004 e 0012 |
| Dati dell'impresa dopo «Chiudi account» | eliminati dal database con la RPC `myllo_delete_workspace`; file in coda di cancellazione | cancellazione immediata dal database; oggetti entro 7 giorni; copie di backup entro la finestra di cui a `docs/BACKUP-RESTORE.md` (6 ore di PITR, snapshot secondo la proposta) | proposta; la finestra dei backup va spiegata nell'informativa | `docs/BACKUP-RESTORE.md` |
| Branch di protezione e snapshot di backup | branch `pre-NNNN-AAAAMMGG` conservato 14 giorni (runbook migrazioni) | 14 giorni per i branch di protezione; snapshot schedulati come in `docs/BACKUP-RESTORE.md` | runbook in vigore; snapshot da decidere | `docs/MIGRATION-RUNBOOK-004.md`, `docs/BACKUP-RESTORE.md` |
| Esportazioni CSV/JSON scaricate | solo sul dispositivo dell'utente | non conservate dal server | confermata (nessun invio) | `docs/PRIVACY-INVENTARIO.md` F10 |
| Testo tradotto dal servizio esterno | non conservato da Myllo | non conservato | confermata nel codice; condizioni del fornitore da verificare | `api/translate.ts` |

## 2. Effetti sulla cancellazione richiesta dal cliente finale

- Il cliente può chiedere la cancellazione alla sua impresa, che è titolare o responsabile del dato (da confermare). L'impresa usa **Svuota Eliminati** o la cancellazione definitiva: la conservazione del cestino non attende la scadenza.
- Dopo la cancellazione definitiva restano nei backup fino alla scadenza della finestra di ripristino (vedi `docs/BACKUP-RESTORE.md`). Questo va scritto nell'informativa.
- Revisioni inviate e risposte del cliente sono in conflitto potenziale con la cancellazione: la decisione va presa con il consulente prima di esporre un tasto «cancella» per le revisioni inviate.

## 3. Implementazione

1. ~~Job di purge degli allegati~~: fatto (cron di manutenzione, funzioni `myllo_attachment_purge_claim`/`_done`).
2. Job per `myllo_purge_expired_trash` senza dipendere dall'apertura di Eliminati (pg_cron se disponibile, altrimenti il cron giornaliero già esistente).
3. Eventi di consegna: cancellazione dopo 12 mesi.
4. Test: un test di database per ogni job, con dati sintetici e con `pinned` a `true` (`database/tests/`).

Ogni nuova scadenza va riportata in questo documento e nell'informativa prima del rilascio.

## 4. Decisioni richieste (per il proprietario, con il consulente)

| # | Decisione | Opzioni |
| --- | --- | --- |
| D1 | Durata delle revisioni inviate e delle risposte del cliente | a) come il preventivo; b) anni fissi dall'invio |
| D2 | Durata del registro attività (`workspace_audit`) | 12, 24 o 60 mesi |
| D3 | Durata degli IP in forma HMAC | 90 giorni (proposta) o meno |
| D4 | Finestra dei backup per la cancellazione | 6 ore PITR + 14 giorni snapshot (proposta) o altro |
| D5 | Attivazione del job di purge degli allegati | si attiva con la migrazione 0012 e le variabili dello storage su Vercel |
