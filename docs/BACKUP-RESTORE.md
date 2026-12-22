# Backup, ripristino e prova di ripristino (0.0.4, #63)

Stato: **documento operativo con proposte**, pacchetto P3-F. La prova di ripristino (restore drill) **non è ancora stata eseguita**: questo documento descrive la procedura, i punti di controllo e i valori RPO/RTO proposti. Quando la prova sarà eseguita, i tempi reali sostituiranno le stime e la data e l'esito saranno annotati in fondo.

Progetto Neon di produzione: `the-myllo`. Non è stato eseguito alcun comando di scrittura su Neon per preparare questo documento.

## 1. Cosa esiste oggi

| Meccanismo | Stato | Copertura | Fonte |
| --- | --- | --- | --- |
| Recupero puntuale (PITR) | attivo sul progetto `the-myllo` | `history_retention_seconds = 21600`, cioè **6 ore** | `docs/MIGRATION-RUNBOOK-004.md`, `docs/SPIKE-004-provider.md` §4.3 |
| Branch di protezione prima di ogni migrazione | regola in vigore (runbook) | nome `pre-NNNN-AAAAMMGG`, creato subito prima della migrazione, conservato 14 giorni | `docs/MIGRATION-RUNBOOK-004.md` |
| Snapshot schedulati | **non attivi** (decisione del proprietario) | — | `docs/PLAN-004.md` (#63) |
| Copia di Object Storage | nessun backup dedicato; i branch ereditano gli oggetti del padre al momento della creazione | vedi §4 | `docs/SPIKE-004-provider.md` §2.5 |
| Copia sul dispositivo | IndexedDB per impresa, con la coda non ancora inviata | solo dei dispositivi che hanno sincronizzato | `docs/adr/0011-impresa-e-ruoli.md` |
| Piano Neon | organizzazione su piano **free** secondo lo spike (5 GB, egress condiviso) | da decidere: il piano definisce la finestra di PITR e la disponibilità degli snapshot | `docs/SPIKE-004-provider.md` §2.6 |

Il codice (instant rollback Vercel) non tocca i dati: vedi `docs/ROLLBACK.md`.

## 2. Snapshot schedulati (proposta, da decidere)

Neon offre snapshot e una pianificazione degli snapshot (strumenti `create_snapshot`, `set_snapshot_schedule`, `list_snapshots`). La disponibilità dipende dal piano: verificarla prima di decidere.

Proposta:

| Voce | Valore proposto | Motivo |
| --- | --- | --- |
| Frequenza | uno al giorno, di notte (ora italiana fuori dall'orario d'uso) | coerente con il cron di manutenzione delle 03:00 UTC |
| Conservazione | 14 giorni (ultimi 14 snapshot giornalieri) | copre una contestazione o un errore scoperto dopo qualche giorno, oltre le 6 ore del PITR |
| Snapshot prima di ogni migrazione | manuale, già previsto dal runbook (branch `pre-NNNN`) | nessuna modifica alla regola esistente |
| Cifratura e accesso | stessi accessi del progetto Neon; nessuna copia esportata fuori da Neon | minimizzazione |
| Costo | da stimare con il listino del piano: lo snapshot occupa spazio di storage nel progetto (vedi `docs/CAPACITY-004.md`) | — |

Gli snapshot contengono dati reali dei clienti: stessi vincoli di accesso della produzione, mai usati per test.

## 3. Obiettivi di ripristino (RPO/RTO proposti, non misurati)

| Scenario | RPO proposto (perdita massima di dati) | RTO proposto (tempo di ripristino) | Stato |
| --- | --- | --- | --- |
| Errore umano o di codice entro 6 ore | pochi minuti (PITR) | 1 ora: branch dal PITR, verifica, riconnessione | proposta, da provare |
| Errore scoperto dopo 6 ore, entro 14 giorni | 24 ore (ultimo snapshot giornaliero) | 2 ore | proposta, dipende dagli snapshot |
| Perdita del progetto o dell'account Neon | 24 ore | 1 giorno lavorativo (ricreazione del progetto dal backup e reimpostazione di Auth, Data API, storage, variabili) | proposta; da scrivere nel runbook separato |
| Perdita di un singolo cliente o preventivo | minuti | 30 minuti: ripristino delle sole righe, non del progetto | proposta |

Le stime sono ipotesi di lavoro: vanno sostituite con i tempi della prima prova.

## 4. Oggetti (Object Storage) e coerenza con il database

- Il ripristino del database **non è provato** per gli oggetti. Lo spike ha provato che un branch vede gli oggetti del padre al momento della prova (`docs/SPIKE-004-provider.md` §2.5); non ha provato cosa succede per un ripristino da un punto nel tempo. Il rischio da escludere: una riga in `public.attachments` senza file, o un file senza riga.
- Controllo obbligatorio dopo ogni ripristino: per un campione di righe `attachments` e per tutte quelle delle revisioni inviate (`pinned`), eseguire HEAD sull'`object_key` e confrontare dimensione e `sha256` con la riga.
- Una riga senza oggetto va segnalata (non cancellata) e riportata nella nota dell'incidente.
- Il job di purge degli allegati (`docs/RETENTION.md` §3) deve essere sospeso durante un ripristino, altrimenti cancella oggetti che il ripristino riattiva.

## 5. Procedura di prova di ripristino (snapshot → branch)

Obiettivo: dimostrare che un backup si ripristina su un branch separato, che i conteggi e gli hash coincidono e che l'app funziona su quel branch. **Non si sovrascrive mai la produzione.**

Prerequisiti: OK del proprietario; orario con poco traffico; account di test sintetici; credenziali del branch con scadenza (mai quelle di produzione, vedi `docs/SPIKE-004-provider.md` §2.5).

1. **Fotografia di riferimento.** Sul progetto `the-myllo`, eseguire la query di sola lettura del runbook (clienti, preventivi, impostazioni, hash dei preventivi) e registrare anche `count(*)` di `quote_revisions`, `quote_responses`, `attachments` (attivi), `workspaces`, `workspace_members`. Annotare ora e fuso orario.
2. **Creare lo snapshot** (o scegliere il punto PITR) e annotarne l'identificatore e l'ora.
3. **Ripristinare su un branch nuovo** (non sul branch `main`). Nome: `restore-drill-AAAAMMGG`.
4. **Ripetere le stesse query sul branch** e confrontare con il riferimento del punto 1 **alla stessa ora** (o con lo snapshot): le differenze possono essere solo le scritture successive al punto di ripristino, da elencare.
5. **Verifiche strutturali** sul branch: RLS attiva su tutte le tabelle di `public`, nessuna funzione `SECURITY DEFINER` eseguibile da `PUBLIC` (le due query del runbook di migrazione), grant dei ruoli `myllo_public` e `myllo_maintenance`.
6. **Verifica oggetti**: HEAD su un campione (almeno 20 oggetti, incluse tutte le revisioni `pinned` del cliente di prova) con la credenziale del branch.
7. **App su preview**: puntare una preview alla Data API del branch (variabili di staging, non di produzione); login con account di test; apertura di un preventivo; anteprima PDF; nessun errore nei log.
8. **Misure**: annotare il tempo di ogni passo (per RTO) e la differenza di ora tra il punto scelto e l'ultima scrittura (per RPO).
9. **Chiusura**: eliminare il branch di prova e le credenziali temporanee; verificare con l'elenco dei branch che sia sparito. Annotare la data e l'esito in fondo a questo documento.

Esito atteso: conteggi e hash uguali al riferimento (salvo le scritture successive, elencate), zero violazioni delle verifiche strutturali, HEAD coerenti per il campione. Qualunque scarto blocca la proposta RPO/RTO e apre una nota.

## 6. Ripristino reale (in caso di incidente)

1. Fermare le scritture se possibile (disattivare la funzione o mettere l'app in manutenzione; vedi `docs/ROLLBACK.md`).
2. Decidere con il proprietario: ripristino delle **sole righe** interessate dal branch di prova, oppure ripristino dell'intero progetto (perde le scritture successive).
3. Ripristinare prima su un branch, verificare con la procedura del §5, poi applicare solo le righe mancanti.
4. Verificare gli oggetti (§4).
5. Registrare nella issue o nella nota dell'incidente: cause, punto di ripristino, scritture perse, tempi.

## 7. Prova pianificata

- Prima prova: prima della release 0.0.4 (con esito annotato qui sotto).
- Poi: ogni trimestre, e dopo ogni migrazione che aggiunge tabelle con dati utente.

## 8. Esiti delle prove

| Data | Operatore | Punto di ripristino | Conteggi/hash | Oggetti | Tempo RTO | Scritture perse (RPO) | Esito |
| --- | --- | --- | --- | --- | --- | --- | --- |
| da eseguire | — | — | — | — | — | — | non eseguita |

Restano da decidere col proprietario: piano Neon (PITR e snapshot), orario e frequenza degli snapshot, conservazione (vedi `docs/RETENTION.md`, D4).
