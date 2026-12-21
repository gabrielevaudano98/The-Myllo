# ADR 0011 — Impresa, ruoli e inviti (#55, #185)

Stato: accettata come piano per la milestone 0.0.4, con il perimetro ridotto deciso da Gabriele il 21 dicembre 2026. **Nessuna migrazione eseguita**: la 0004 va provata nel cluster locale e su un branch Neon con Data API vero, poi applicata in produzione solo con OK esplicito del proprietario. Fonti: `studio-004/01-architettura.md` (§2 #55), `02-icp.md` (#55, principio 1), `03-revisione-avversaria.md` (R-01, R-02, R-11, R-21, R-22, R-26, R-28, R-29, R-45; §4 e §5, autorevoli).

## Contesto

Oggi «un utente = un archivio». In `database/schema.sql` clienti, preventivi e impostazioni hanno policy `*_owner_all` (`FOR ALL … USING/WITH CHECK user_id = auth.user_id()`), i preventivi hanno la FK composta `quotes(client_id, user_id) → clients(id, user_id)`, `company_settings` ha chiave `user_id`, la cascata del cestino della 0003 lavora per `user_id`, la policy di `quote_deliveries` controlla `q.user_id`, e `api/send-quote.ts` registra l'invio con l'`user_id` dell'autore del preventivo. IndexedDB è un database per utente (`the_myllo_offline_<userId>`, ADR 0002).

Le imprese con più persone (P2 Marco e Laura, P3 Totò) hanno bisogno di lavorare sugli stessi clienti e preventivi; chi lavora da solo (P1 Franco, P4 Giulia) non deve accorgersi di nulla.

Il piano iniziale (ARCH) prevedeva una migrazione «expand» (0004) con policy di membership **accanto** a quelle esistenti e una «contract» (0013) a fine milestone. La revisione avversaria ha dimostrato che:

- **R-01 (BLOCKER)**: le policy permissive sono in OR. Con `*_owner_all` ancora presenti, il `WITH CHECK` passa per qualsiasi `workspace_id` purché `user_id` sia il chiamante: l'utente B può inserire e modificare righe dentro l'impresa di A.
- **R-02 (BLOCKER)**: finché la 0013 non c'è, il multi-utente non funziona comunque (FK composta, cestino, impostazioni, invii legati a `user_id`).

## Decisione

### 1. Tabelle nostre in `public`, nessun nuovo provider

Impresa, membri e inviti sono tabelle dello schema `public`, non il plugin Organizations di Neon Auth: il JWT del Data API espone solo `auth.user_id()`, le tabelle del plugin vivono in `neon_auth` (accoppiamento al provider) e non sono riproducibili nel cluster di `scripts/verify-migrations.sh`. Gli inviti usano RPC PostgREST; l'email d'invito è facoltativa e passa da Resend, già in uso.

### 2. Modello dati

| Tabella | Contenuto essenziale |
|---|---|
| `workspaces` | `id text` PK, `name`, `auto_created boolean`, `created_by`, `created_at`. Indice unico su `created_by` dove `auto_created`. |
| `workspace_members` | `(workspace_id, user_id)` PK, `role text CHECK (role IN ('owner','member','viewer'))`, `created_at`. Nessun grant di scrittura ad `authenticated`. |
| `workspace_invites` | `id uuid`, `workspace_id`, `role` (in 0.0.4 solo `member`), `token_sha256 bytea UNIQUE`, `label`, `expires_at`, `revoked_at`, `accepted_by`, `accepted_at`, `created_by`. |
| `workspace_audit` | sola INSERT tramite funzioni: chi, cosa, quando (inviti, ingressi, rimozioni, cambi di ruolo, export). |

`clients`, `quotes`, `company_settings` e `quote_deliveries` ricevono `workspace_id` con backfill.

### 3. L'impresa creata in automatico è quella condivisibile

Ogni account esistente o nuovo ha **una** impresa creata in automatico (`auto_created = true`, nome = ragione sociale delle Impostazioni, altrimenti vuoto). Non esiste un «workspace personale invisibile» separato da un'impresa condivisa: gli inviti entrano proprio lì (R-22). Marco non deve quindi «spostare» i suoi clienti: spostare dati fra imprese non è supportato e non serve in 0.0.4.

L'ID dell'impresa creata in automatico resta deterministico (`'ws_' || user_id`), perché lo calcolano offline il client e il trigger di default. La sicurezza **non** dipende dalla segretezza dell'ID (punto 4); le chiavi degli oggetti nello storage sono comunque opache (ADR 0013, R-29).

### 4. Una sola migrazione, 0004, che sostituisce le policy

Nella **stessa transazione** della 0004:

1. crea le tabelle del punto 2 e la funzione `myllo_schema_info()` (elenco delle migrazioni applicate, usata dal client al posto di una sonda per funzione, R-35);
2. aggiunge `workspace_id`, crea un'impresa `auto_created` e un membro `owner` per ogni `user_id` distinto, fa il backfill;
3. **elimina** `clients_owner_all`, `quotes_owner_all`, `settings_owner_all` e crea policy **per comando** basate solo sulla membership, nella forma `workspace_id IN (SELECT myllo_my_workspaces(<ruolo minimo>))` (initplan valutato una volta per query, R-26) con indici `(workspace_id, …)`;
4. trigger `BEFORE INSERT` (`SECURITY DEFINER`): se `workspace_id` è NULL lo imposta all'impresa creata in automatico del chiamante, creandola se manca. In PostgreSQL i trigger `BEFORE ROW` girano prima del `WITH CHECK` di RLS: le **build vecchie** e le **operazioni già in coda in IndexedDB**, che non mandano `workspace_id`, continuano a funzionare;
5. difesa in profondità: trigger `BEFORE INSERT/UPDATE` che rifiuta un `workspace_id` di cui il chiamante non è membro con ruolo di scrittura; `user_id` (autore) e `workspace_id` (impresa) immutabili dopo l'inserimento;
6. FK `quotes(client_id, workspace_id) → clients(id, workspace_id)` aggiunta `NOT VALID`, poi `VALIDATE`, poi rimozione della vecchia FK su `user_id`;
7. trigger del cestino della 0003 riscritti su `workspace_id`;
8. `company_settings.workspace_id` UNIQUE, mantenendo la PK `user_id` così che l'`upsert … onConflict: 'user_id'` delle build vecchie continui a funzionare per il Titolare;
9. policy di `quote_deliveries` su membership; `api/send-quote.ts` (pacchetto P1-B) registra `user_id` = **mittente** dal JWT e `workspace_id`;
10. RPC `SECURITY DEFINER` per inviti e membri (`myllo_create_invite`, `myllo_accept_invite`, `myllo_revoke_invite`, `myllo_remove_member`, `myllo_leave_workspace`), ciascuna con controllo esplicito del ruolo, `SET search_path = pg_catalog, public`, nomi qualificati, `REVOKE EXECUTE … FROM PUBLIC` e `GRANT EXECUTE … TO authenticated`;
11. flag server `invites_enabled = false`: gli inviti si abilitano con il flag **e** una versione minima del client, non con un'altra migrazione.

La migrazione «contract» 0013 è eliminata dal piano. La `.down.sql` è valida solo entro la finestra di verifica e va marcata `-- DISTRUTTIVO` se elimina dati scritti dagli utenti; dopo, si procede solo in avanti (roll-forward) con branch Neon di protezione creato prima dell'applicazione (runbook di P0-C).

### 5. Due ruoli visibili, un terzo riservato

| Azione | Titolare (`owner`) | Collaboratore (`member`) | `viewer` (riservato) |
|---|---|---|---|
| Vedere clienti, preventivi, revisioni, allegati | ✓ | ✓ | ✓ |
| Creare e modificare clienti e preventivi, caricare foto | ✓ | ✓ | — |
| Inviare, condividere, creare il link cliente, cambiare stato | ✓ | ✓ | — |
| Cestinare e ripristinare (anche elementi creati da altri) | ✓ | ✓ | — |
| Usare «I miei prezzi» e salvarvi una voce dalla riga | ✓ | ✓ | — |
| Eliminazione definitiva, import ed export massivi | ✓ | — | — |
| Impostazioni aziendali (logo, IBAN, condizioni predefinite) | ✓ | lettura | lettura |
| Invitare, togliere accesso, revocare inviti | ✓ | — | — |
| Rinominare o eliminare l'impresa | ✓ | — | — |

- In UI esistono solo **Titolare** e **Collaboratore** (R-21). `viewer` esiste nel vincolo del DB per non dover migrare di nuovo in 0.0.5 («sola lettura senza prezzi»), ma non è esposto e `myllo_create_invite` lo rifiuta.
- Un Titolare non può lasciare l'impresa né essere rimosso se è l'ultimo Titolare.
- Il client legge il ruolo (`useRole()`) solo per **nascondere** azioni; l'autorità è sempre il server.
- Onestà: RLS non impedisce a chi legge di copiarsi i dati. «Export solo per il Titolare» è UI più audit, non una barriera crittografica.

### 6. Inviti come link con token cifrato con hash

- `myllo_create_invite(workspace, label, ttl)` genera 32 byte casuali, salva solo lo SHA-256 e restituisce il token **una sola volta**. Scadenza predefinita 7 giorni (massimo 168 ore), monouso, revocabile, massimo 20 inviti attivi per impresa.
- Link: `https://myllo.tyave.com/#/invito/<token>`. Il token sta nel fragment: non finisce nei log di Vercel né nel Referer.
- Il link di accesso via email di Neon Auth riapre spesso l'app senza il fragment, magari in un altro browser (R-28). Prima del login il token viene salvato in `sessionStorage` e `localStorage` (solo il token, TTL 1 ora, cancellato all'uso) e ripreso dopo; se manca, la schermata dice «Apri di nuovo il link dell'invito».
- Prima di accettare, l'invitato vede il nome dell'impresa e l'etichetta dell'invito. Dopo l'ingresso il Titolare vede «Laura è entrata nell'impresa» con «Togli accesso» a un tocco.
- Il link è un bearer: chiunque lo apra per primo entra. Lo si dichiara nella UI («Mandalo solo alla persona che vuoi invitare») e lo si mitiga con monouso, scadenza breve e notifica al Titolare.
- Condivisione: WhatsApp, Copia link, Email con la stessa evidenza, tramite lo stesso `src/services/shareLinks.ts` dell'area cliente (ADR 0013).

### 7. «Togli accesso» toglie davvero l'accesso

- La rimozione cancella la membership: RLS nega subito ogni lettura e scrittura, anche sulle righe che il collaboratore ha creato. I preventivi che ha creato **restano** all'impresa.
- Quando il client rileva la perdita di membership (l'impresa attiva non è più nell'elenco, oppure 401/403 coerenti), mostra quante modifiche locali andranno perse e poi **cancella il database IndexedDB di quello scope** (R-11).
- Testo onesto: «L'accesso ai dati si chiude subito; la sessione sul suo dispositivo si chiude alla prossima connessione». Chiudere le sessioni Neon Auth di un altro utente non è possibile dal client: è dichiarato e collegato alla verifica di #185.

### 8. Scope IndexedDB per (utente, impresa)

- Per l'impresa creata in automatico lo scope resta `encodeURIComponent(userId)`: **stesso database di oggi, nessuna migrazione locale**. Per un'impresa a cui si è stati invitati lo scope è `userId~workspaceId`.
- Web Locks e BroadcastChannel includono lo scope; la coda di un'impresa si rigioca solo quando quell'impresa è attiva; `Workspace` è montato con `key = userId + ':' + workspaceId` (stesso meccanismo del cambio identità in `SessionContext`).
- Il bump IndexedDB v3 con store generici (`entities`, `uploads`, `quote_index`) è del pacchetto P0-B e viene rilasciato da solo come 0.0.3.1, bersaglio di rollback sicuro della milestone (R-18).
- Export, cache locale e chiavi degli allegati sono filtrati per impresa; due imprese nello stesso browser non condividono cache.

### 9. Invisibile per chi lavora da solo

- Nessun selettore d'impresa nella barra superiore. «Cambia impresa» compare solo nel menu del profilo e solo con almeno due imprese (R-45).
- «Creato da» e «Inviato da» compaiono solo quando l'impresa ha almeno due membri.
- In Impostazioni, dopo il merge di PR #190, una sola voce «La tua impresa › Collaboratori» (contratto in `docs/UI-SLOTS-004.md`).
- Vocabolario: Impresa, Collaboratori, Titolare, Collaboratore, Invita, Togli accesso. Mai «workspace», «tenant», «ruolo admin», «RLS».

## Alternative scartate

- **Plugin Organizations di Neon Auth**: accoppiamento al provider, nessun test locale, JWT senza claim di organizzazione.
- **Expand/contract (0004 + 0013)**: insicuro durante l'expand (R-01) e inutilizzabile fino alla contract (R-02).
- **Quattro ruoli** (owner/admin/operator/viewer): il target ragiona in Titolare/Collaboratore; la matrice di test diventa 4×N senza valore percepito.
- **Workspace personale invisibile più impresa condivisa separata**: obbliga a spostare i dati, cosa non supportata.

## Conseguenze e test obbligatori

- Cluster locale con proprietario **non superuser** (P0-C): B non inserisce, aggiorna né cancella con il `workspace_id` di A; insert senza `workspace_id` (build vecchia) finisce nell'impresa del chiamante; membro rimosso non vede nulla; Laura crea preventivi per i clienti di Marco; cascata del cestino per impresa; funzioni `SECURITY DEFINER` non eseguibili da `PUBLIC`; invito scaduto, revocato, riusato; ultimo Titolare non rimovibile.
- Branch Neon con Data API vero e due utenti di test: isolamento A/B e inviti; `EXPLAIN (ANALYZE, BUFFERS)` su 10.000 righe allegato.
- Matrice build: 0.0.3 e 0.0.3.1 contro lo schema 0004 (lettura, scrittura, coda vecchia rigiocata).
- Client: scope IDB, perdita di membership con pulizia locale, due imprese nello stesso browser.

## Serve il proprietario

OK alla 0004 in produzione (con branch di protezione e conteggi prima/dopo); conferma che non esistono altri scrittori del DB; account di test sul branch; prove su dispositivi reali con due account (gate #68 e #185).
