# Prova delle migrazioni 0004–0012 su un branch Neon temporaneo (22/12/2026)

**Aggiornamento: le migrazioni sono poi state applicate in produzione, vedi [Produzione](#produzione).** Il resto descrive le prove precedenti.

**Esito: non ancora pronte per la produzione.** La 0006 ha un difetto bloccante: su Neon nessun allegato si può
inserire. Il resto è passato. La produzione non è stata modificata (dopo la prova non ha né `workspaces` né
`myllo_migrations`).

Ambiente: progetto `the-myllo`, branch `test-004-20261222` (`br-flat-snow-bgakaco5`), figlio di `main` con copia
dei dati, database `the_myllo`, PostgreSQL 17, Data API e Neon Auth reali, due account sintetici
`@example.com`. Autorizzazione del proprietario: creare il branch, applicare 0004–0012, provare, cancellare.
Migrazioni del commit `d4e6ba5`.

## 1. Difetto bloccante: 0006, inserimento allegati

`POST /attachments` risponde **403 `42501 permission denied for schema auth`**, anche per il proprietario dei dati.

- Causa: `public.myllo_attachments_insert()` è `SECURITY INVOKER` e chiama `auth.user_id()`; `authenticated` non ha
  `USAGE` sullo schema `auth` (verificato). Era il rischio segnalato in SPIKE-004 §4.1. È l'unica funzione
  `SECURITY INVOKER` di `public` che usa `auth.`; le policy non sono toccate.
- Perché il test locale non lo vede: l'emulazione di `scripts/verify-migrations.sh` non riproduce questa mancanza
  di privilegio (deduzione dal fatto che i test locali passano).
- Correzione, provata sul branch e **ora applicata al repository** (0006, `.down.sql` e allow-list in `verify-migrations.sh`): una funzione
  `public.myllo_uid()` (`SQL STABLE SECURITY DEFINER`, `search_path` fisso, restituisce `auth.user_id()`;
  `REVOKE` da `PUBLIC, anonymous`, `GRANT` ad `authenticated`) usata nel trigger al posto di `auth.user_id()`.
  Con la correzione 12/12 controlli sugli allegati passano (inserimento, lettura, isolamento A/B, membro, rimozione,
  logo, coda di cancellazione). La 0006 non è in produzione, quindi il file è stato corretto. Da ripetere: la prova allegati su un
  nuovo branch con il file corretto, prima della produzione.

## 2. Migrazioni

Righe presenti sul branch: 2 clienti, 3 preventivi, 2 impostazioni, 2 invii, 2 account, `max(quote_number)` = 4.

| Migrazione | Su | Tempo nel database (ms) | Con la rete (ms) | Giù, con la rete (ms) |
| --- | --- | --- | --- | --- |
| 0004 | ok | 428 | 1348 | 198 |
| 0005 | ok | 168 | 979 | 157 |
| 0006 | ok (difetto in uso, §1) | 80 | 240 | 154 |
| 0007 | ok | 94 | 225 | 142 |
| 0008 | ok | 188 | 395 | 168 |
| 0009 | ok | 68 | 205 | 131 |
| 0010 | ok | 127 | 255 | 131 |
| 0011 | ok | 30 | 151 | 721 |
| 0012 | ok | 40 | 170 | 700 |

Con così poche righe i tempi non dicono nulla su volumi grandi. Ogni file è stato eseguito in una sola
transazione, con il ruolo proprietario `the_myllo_app` (i test locali usano il nome `neondb_owner`).

Dopo l'applicazione:

| Controllo | Esito |
| --- | --- |
| Conteggi e `max(quote_number)` invariati | passato |
| Hash di preventivi (numero, revisione tecnica, `quote_data`), clienti, impostazioni, invii invariati | passato |
| Ogni riga esistente ha `workspace_id = ws_<user_id>` | passato |
| Contatori per impresa = massimo + 1 | passato |
| RLS su tutte le tabelle; nessuna `SECURITY DEFINER` eseguibile da `PUBLIC` | passato |
| Seconda esecuzione di 0004–0012 senza errori e senza cambiare i dati | passato |

## 3. Prove con il Data API (due JWT reali)

Prima passata: 157 controlli, 150 passati, 7 falliti (5 per il difetto del §1, 2 per il §4). In più
`scripts/neon-branch-check.mjs`: `ALL OK` (la porta 5432 non era raggiungibile: le sue query `psql` sono passate
da un sostituto temporaneo via SQL-over-HTTP).

| Controllo | Esito |
| --- | --- |
| B non legge, modifica, elimina, inserisce righe di A: clienti, preventivi, impostazioni, invii, listino, modelli, stato, revisioni, eventi, link, imprese, membri | passato; dati di A invariati |
| Lo stesso per gli allegati | passato solo con la correzione del §1 |
| Inserimenti «vecchia build» senza `workspace_id` (clienti, preventivi, upsert impostazioni) nell'impresa giusta | passato |
| Numerazione per impresa: 1, 2 per ciascun account; il membro che scrive in A ottiene 3 | passato |
| RPC per `authenticated`: `ensure_workspace`, `list_my_workspaces`, `schema_info`, `record_revision`, `transition_quote`, `create_share`, `set_follow_up`, `delete_workspace` | passato (vedi §4) |
| B non usa le RPC sui dati di A | passato |
| Funzioni interne di `public` e funzioni di `myllo_public_api` non chiamabili dal Data API | passato |
| `TRUNCATE` non concesso su 23 tabelle; rifiutato con ruolo `authenticated` | passato |
| Senza token e con token anonimo (viene ancora rilasciato): nessuna lettura, scrittura o RPC | passato |
| Inviti: spenti di default; con il flag acceso solo sul branch: A invita, B accetta e vede A, non elimina né cambia impostazioni, rimosso non vede più nulla | passato (allegati: con la correzione) |
| Il Data API vede tabelle e funzioni nuove senza ricarica manuale dello schema | osservato |

## 4. Errore intermittente di autenticazione (non riprodotto)

- Nella prima passata la prima `myllo_ensure_workspace` di un account appena registrato ha risposto
  403 `myllo:not_authenticated` (`auth.user_id()` nullo); la chiamata successiva a `list_my_workspaces` era vuota
  perché l'impresa non era stata creata. Poco dopo le scritture dello stesso account funzionavano.
- In una prova successiva, raffiche di 20 chiamate parallele hanno avuto 1, 17 e 1 risposte non riuscite
  (testo dell'errore non registrato).
- Non riprodotto in diverse centinaia di chiamate successive. SPIKE-004 §4.1 aveva visto un caso simile.
- Da fare: verificare che il client riprovi e non mostri un archivio vuoto se `ensure_workspace` fallisce
  (`src/services/remote/members.ts`), e tenerlo d'occhio dopo il rilascio.

## 5. Ritorno indietro

Catena 0012→0004 eseguita: conteggi e hash di nuovo identici a prima; schema identico salvo l'estensione
`pg_trgm` (resta dalla 0010) e l'ordine delle voci nei permessi dello schema `public`.

La 0005 giù **si rifiuta** quando due imprese hanno lo stesso numero di preventivo (verificato): appena due imprese
creano preventivi nuovi si va solo avanti. Per completare la catena qui sono state eliminate prima le righe
sintetiche.

## 6. Non provato

Pagina cliente con il ruolo `myllo_public` (serve `LOGIN` e password), ruoli webhook e manutenzione, Object
Storage, volumi grandi, l'app nel browser contro il branch.

## 7. Modifiche solo sul branch e pulizia

Per provare senza inviare email: password di `the_myllo_app` rigenerata sul branch, verifica email disattivata,
webhook di Auth spento, dominio fidato `https://test-004.example.com`. Il branch è stato **cancellato** con utenti,
dominio e dati; restano `main` e `pre-0003-20261221` (conservato).

## Prossimo passo

Correggere la 0006, ripetere la prova allegati su un nuovo branch, poi chiedere l'OK per la produzione secondo il
[runbook](MIGRATION-RUNBOOK-004.md).

## 8. Riprova allegati (test-004b)

**Esito: passata.** Il difetto del §1 non si presenta più. La produzione non è stata modificata.

Ambiente: branch `test-004b-20261222` (`br-royal-leaf-bg2tgxrj`), figlio di `main` con copia dei dati, database
`the_myllo`, Data API e Neon Auth reali, due account sintetici `@example.com`. File 0004–0012 del commit `a796339`,
ognuno in una transazione (via SQL-over-HTTP, ruolo `the_myllo_app`), e poi i `.down.sql` da 0012 a 0004.
34/34 controlli passati. `authenticated` resta senza `USAGE` sullo schema `auth`.

L'elenco dei 12 controlli del §1 non era registrato voce per voce: questi sono i 12 eseguiti ora.

| # | Controllo allegati (Data API, due JWT) | Esito |
| --- | --- | --- |
| 1 | Inserimento su preventivo: impresa e cliente dal preventivo, autore, chiave opaca, `pending` | passato |
| 2 | Inserimento sul solo cliente | passato |
| 3 | Logo aziendale senza preventivo né cliente | passato |
| 4 | A legge i tre | passato |
| 5 | B non legge quelli di A | passato |
| 6 | B non modifica né elimina | passato |
| 7 | B non inserisce sul preventivo o nell'impresa di A | passato |
| 8 | Senza token e con token anonimo non si inserisce | passato |
| 9 | B invitato (flag acceso solo sul branch) legge e inserisce, non carica il logo | passato |
| 10 | B rimosso non vede e non inserisce | passato |
| 11 | `myllo_attachment_ready`: dimensione errata rifiutata, poi `ready`; `authenticated` non può chiamarla | passato (chiamata dal proprietario, non dal ruolo di manutenzione) |
| 12 | Cestino con ora del server, PDF di revisione non eliminabile, `purge_claim` / `purge_done` | passato (data arretrata a mano; storage non coinvolto) |

| Regressione | Esito |
| --- | --- |
| A inserisce e legge cliente e preventivo; A e B non si vedono | passato |
| Senza token e con token anonimo: nessuna lettura di clienti, preventivi, allegati | passato |
| `myllo_uid()` rifiutata a chi non ha accesso; ad A e B restituisce solo il proprio id | passato |
| Conteggi e `max(quote_number)` invariati dopo 0004–0012 | passato |
| Dopo il ritorno indietro: `myllo_uid` assente; righe, hash, tabelle e funzioni di `public` come prima (righe sintetiche eliminate prima) | passato |

**Errore intermittente del §4, riprodotto una volta:** la prima `myllo_ensure_workspace` di un account appena
registrato ha risposto 403 `42501 myllo:not_authenticated`; il nuovo tentativo dopo 2 secondi è riuscito. Non dipende
dalla 0006. Resta da verificare che il client riprovi.

Modifiche solo sul branch: password di `the_myllo_app` rigenerata, verifica e invio email disattivati, webhook di
Auth spento, dominio fidato `https://test-004b.example.com`, flag inviti. Branch **cancellato**; restano `main` e
`pre-0003-20261221`. Configurazione Auth di produzione riletta prima e dopo: invariata.

## Produzione

- Migrazioni 0004–0012 applicate in produzione il 2026-12-22, 20:06–20:12 UTC.
- Branch di protezione: `pre-0004-20261222`.
- Conteggi e hash invariati.
- RLS su tutte le tabelle.
- Nessuna funzione `SECURITY DEFINER` eseguibile da `PUBLIC`.
