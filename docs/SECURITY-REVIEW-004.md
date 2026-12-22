# Revisione di sicurezza 0.0.4 (P4-A)

Revisione indipendente del codice 0.0.4: migrazioni `0004`–`0012`, API pubbliche e private, pagina cliente, inviti, export CSV, service worker, IndexedDB.
Rispetto a `03-revisione-avversaria.md` §2.1 sono stati verificati R-01, R-09, R-14, R-15, R-16, R-28, R-29, R-31 e R-41.
I test usano solo dati sintetici. Nessuna migrazione è stata applicata a Neon produzione.

## Riepilogo

| ID | Gravità | Titolo | Stato |
|----|---------|--------|-------|
| S-02 | ALTA | Privilegi predefiniti del provider: TRUNCATE (ignora RLS) e privilegi su tabelle per `anonymous` | corretto |
| S-03 | MEDIA | `myllo_record_revision` accetta qualsiasi `p_pdf_object_key` | corretto |
| S-05 | MEDIA | `error.message` nei log può contenere dati del cliente | corretto |
| S-07 | BASSA | La pagina cliente usa qualsiasi URL come logo | corretto |
| S-08 | BASSA | Frammento `%` malformato: pagina cliente bianca | corretto |
| S-09 | BASSA | Collisione dello scope IndexedDB (`a~b`) | corretto |
| A-01 | MEDIA | Limitatore in memoria e nessun WAF davanti a `/api/public-quote` | aperto |
| A-02 | BASSA | Totali e snapshot delle revisioni forniti dal client | aperto |
| A-03 | BASSA | `provider_message_id`/`status` di `quote_deliveries` forniti dal client | aperto |
| A-04 | BASSA | Token d'invito solo in `sessionStorage`, nessuna TTL locale (R-28) | aperto |
| A-05 | BASSA | Dispositivo condiviso: archivio offline e IndexedDB dopo il logout | aperto, per progetto |
| A-06 | INFO | Tempi di risposta non perfettamente uniformi per token malformati | accettato |
| A-07 | INFO | Altri punti di difesa in profondità (vedi sotto) | aperto |
| A-08 | ALTA (processo) | Verifica su un branch Neon reale con Data API (R-27) | da fare dall'owner |

## Finding corretti

### S-02 — ALTA — Privilegi predefiniti del provider sulle tabelle di base
- **Evidenza**: `database/schema.sql:62-66` concede i privilegi in modo esplicito ma non revoca quelli predefiniti del provider. Sul Data API di Neon i ruoli `authenticated` e `anonymous` possono ricevere `ALL` sulle nuove tabelle. Su `clients`, `quotes`, `company_settings` e `quote_deliveries` restavano quindi `TRUNCATE`, `REFERENCES` e `TRIGGER`. `TRUNCATE` ignora la RLS: un utente qualsiasi avrebbe potuto svuotare le tabelle di **tutti** i workspace. Restavano anche i privilegi di `anonymous` e `UPDATE`/`DELETE` sul registro `quote_deliveries`, che è solo in aggiunta.
- **Correzione**: `database/migrations/0004_workspaces.sql:444-447` revoca questi privilegi. `scripts/verify-migrations.sh` ora simula il caso peggiore anche per tabelle e sequenze (`ALTER DEFAULT PRIVILEGES … GRANT ALL ON TABLES/SEQUENCES TO authenticated, anonymous`), così il gate lo copre. Test: `database/tests/security_004_grants.sql`.
- **Azione**: la `0004` va applicata in produzione con questi REVOKE. Dopo l'applicazione, controllare `\dp` sul branch reale.

### S-03 — MEDIA — Chiave PDF arbitraria nelle revisioni
- **Evidenza**: `database/migrations/0005_revisions_status.sql:324` (parametro) e `:403` (insert). Un membro del workspace B poteva registrare una revisione con `pdf_object_key` uguale a un oggetto del workspace A. Oggi è latente, ma diventa una lettura cross-workspace appena la chiave viene servita o firmata.
- **Correzione**: `0005_revisions_status.sql:362-369` accetta la chiave solo se esiste in `public.attachments` con lo stesso `workspace_id` e `kind = 'revision_pdf'`, altrimenti risponde `22023 MYLLO_INVALID_REVISION`. Verificato che il test fallisce senza la correzione: `security_004_isolation.sql`, «revisione con la chiave di un file di B».

### S-05 — MEDIA — Dati del cliente nei log degli errori
- **Evidenza**: il pattern `error instanceof Error ? error.message : 'unknown'` scriveva nei log il messaggio d'errore. Un errore di parsing JSON riporta l'inizio del corpo, per esempio `Unexpected token 'M', "Mario Rossi {"…`. Punti coinvolti: `api/public-quote.ts:95`, `api/attachments.ts:176`, `api/resend-webhook.ts:122`, `api/send-quote.ts:69`, `api/cron/maintenance.ts:46`.
- **Correzione**: nuovo `api/_lib/errorReason.ts`. Registra il messaggio solo se è un codice (`^[a-z][a-z0-9_]{0,63}$`), altrimenti `error.name`. Test (spy su console): `tests/security-004/server-hostile.test.mjs`.

### S-07 — BASSA — Logo non validato nella pagina cliente
- **Evidenza**: `src/public/document.ts` copiava `company.logo` in `img.src` senza controlli: `javascript:` o URL esterni potevano tracciare il cliente.
- **Correzione**: `src/public/document.ts:58,152` accetta solo `data:image/(png|jpeg);base64,…`.

### S-08 — BASSA — `URIError` nel frammento
- **Evidenza**: `src/public/main.ts:33`. Con `decodeURIComponent` su `#%E0%A4%A` l'eccezione partiva al caricamento del modulo e la pagina restava bianca.
- **Correzione**: try/catch. Ora un token illeggibile mostra il messaggio «link non valido» e non parte nessuna richiesta.

### S-09 — BASSA — Collisione dello scope IndexedDB
- **Evidenza**: in `src/services/workspaceScope.ts:27-35` lo scope personale era il `userId` grezzo. L'account `a~b` (personale) e l'account `a` nella company `b` producevano lo stesso nome di database.
- **Correzione**: `~` viene escapato anche nello scope personale. Per gli id UUID i nomi non cambiano. Rischio residuo: un account con id non UUID che contiene caratteri escapati cambierebbe nome DB e non ritroverebbe i dati locali; oggi gli id di Neon Auth sono UUID.

## Finding aperti e raccomandazioni

### A-01 — MEDIA — Enumerazione dei token e limitazione
- `api/_lib/limits.ts` limita in memoria e per singola istanza. Il throttle persistente `public_throttle` (in DB, per IP, 120 richieste) funziona ed è testato (`security_004_public.sql`), ma scatta solo dopo la verifica HMAC del link. Il limite per token non serve contro l'enumerazione.
- I token hanno 256 bit e sono salvati come SHA-256, quindi l'enumerazione non è praticabile. Il rischio vero è il costo (DoS).
- **Raccomandazione**: aggiungere una regola WAF o rate-limit di Vercel su `/api/public-quote` e `/api/attachments`.

### A-02 — BASSA — Totali delle revisioni forniti dal client
- `myllo_record_revision` salva totali e snapshot come li manda il client. L'ADR prevede il ricalcolo lato server. L'impatto resta dentro il proprio workspace: il cliente vede ciò che l'azienda ha inviato. **Raccomandazione**: ricalcolare i totali dallo snapshot in 0.0.5.

### A-03 — BASSA — Integrità di `quote_deliveries`
- `provider_message_id` e `status` vengono dal client all'inserimento. Un membro può falsare lo stato di consegna del proprio workspace, non di altri. **Raccomandazione**: farli scrivere solo da `send-quote` o dal webhook (colonne server-only).

### A-04 — BASSA — Token d'invito (R-28)
- `src/services/inviteToken.ts` usa solo `sessionStorage`: niente `localStorage`, quindi niente TTL. È una deviazione funzionale dall'ADR (l'invito si perde chiudendo la scheda), non una vulnerabilità. Il token non è mai salvato in chiaro nel DB (test in `security_004_isolation.sql`).

### A-05 — BASSA — Dispositivo condiviso
- Offline, l'archivio dell'ultima identità verificata si apre anche dopo la scadenza della sessione (scelta di progetto). Al logout l'IndexedDB non viene cancellato. **Raccomandazione**: offrire «Esci e cancella i dati da questo dispositivo».

### A-06 — INFO — Tempi non uniformi
- I token malformati (lunghezza o alfabeto) escono prima, senza toccare il DB. Il corpo e gli header della risposta 404 sono identici (testato), e la lunghezza del token è pubblica. Non c'è un oracolo utile.

### A-07 — INFO — Difesa in profondità
- Il trigger di purge si basa sul GUC `myllo.purge`. Va bene finché nessuna funzione esposta permette `set_config`; il `DELETE` comunque non è concesso.
- `myllo_apply_transition(p_event_id)`: in teoria un id evento riusato tra workspace rivela che esiste. Impatto trascurabile (UUID).
- `rateLimitKey` decodifica il JWT senza verificarlo. Viene usato solo dal limitatore in memoria; l'autorizzazione resta alla RLS.
- Nell'header della pagina cliente l'email dell'azienda va in `mailto:` senza codifica: i parametri `bcc`/`cc` agirebbero solo nel client di posta del cliente. Raccomandato `encodeURIComponent`.
- CSV: i caratteri di formula a larghezza piena (`＝`, `＋`) non ricevono il prefisso. Rischio basso (Excel non li interpreta come formula); da valutare.

### A-08 — Verifica sul provider reale (R-27)
- I test girano su PostgreSQL locale, con i ruoli `authenticated`/`anonymous` simulati e i default privileges nel caso peggiore. Prima del rilascio vanno ripetuti `security_004_grants.sql` e i controlli `\dp`/`\df+` su un branch Neon con Data API attivo.

## Verificato senza problemi
- **RLS e isolamento**: ogni tabella con `workspace_id`, CRUD cross-workspace, membro rimosso, membro contro owner (ADR 0011), spostamento di righe, FK cross-workspace, 17 RPC con id estranei, ombreggiamento tramite `pg_temp`.
- **SECURITY DEFINER**: `search_path` che inizia con `pg_catalog`, owner non superuser, nessun `EXECUTE` dinamico, riferimenti qualificati, grant `EXECUTE` revocati a `PUBLIC`/`authenticated`/`anonymous` anche con i default del provider.
- **Schema `myllo_public_api` e ruolo `myllo_public`**: espongono solo `get_quote`, `mark_opened` e `respond`. Il ruolo non ha `USAGE` su `public` né privilegi sulle tabelle.
- **Pagina pubblica**: 404 uniforme per token revocato, scaduto, cestinato, sconosciuto, troncato, iniettato o maiuscolo. `superseded` è uniforme e non ha effetti collaterali. Il throttle è per IP e non salva mai il token.
- **Allegati**: chiavi opache `o/<uuid>`. Le chiavi forgiate (traversal, `ws/`, query, newline) non vengono firmate. Colonne server-only, MIME e dimensione validati.
- **Email**: allow-list di `shareUrl`, header e template senza injection, escaping.
- **Pagina cliente**: nessun sink HTML, `DOMParser` inerte, token solo nel frammento e inviato in header, `credentials: omit`, `no-referrer`, CSP.
- **CSV ed export del workspace**: celle neutralizzate.
- **Service worker**: solo precache, `/api` mai in cache, pagina cliente non precaricata.

## Test aggiunti
- `database/tests/security_004_grants.sql`: catalogo di privilegi e funzioni, con un probe di autoverifica.
- `database/tests/security_004_isolation.sql`: isolamento, ruoli, inviti, S-03.
- `database/tests/security_004_public.sql`: token, uniformità, throttle.
- `tests/security-004/client-page-xss.test.mjs`: XSS e link della pagina cliente.
- `tests/security-004/server-hostile.test.mjs`: API, log, storage, CSV, SW, IndexedDB.

## File modificati
`database/migrations/0004_workspaces.sql`, `database/migrations/0005_revisions_status.sql`, `scripts/verify-migrations.sh`, `api/_lib/errorReason.ts` (nuovo), `api/public-quote.ts`, `api/attachments.ts`, `api/resend-webhook.ts`, `api/send-quote.ts`, `api/cron/maintenance.ts`, `src/public/document.ts`, `src/public/main.ts`, `src/services/workspaceScope.ts`, `package.json` (file condiviso: lo script `test` include `tests/security-004/*.test.mjs`).

## Gate
- `npm run typecheck`: ok.
- `npm run lint`: 0 errori.
- `npm test`: 854/854.
- `npm run build -- --manifest`: ok.
- `node scripts/check-bundle.mjs`: ok, 240.0 KiB gzip su 250.
- `npm run test:migrations`: ALL OK.
- Playwright `client-area.spec.ts` e `workspace.spec.ts` (desktop, namespace di rete privato): 16/16.
