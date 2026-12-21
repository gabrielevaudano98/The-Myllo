# Spike provider 0.0.4 (P0-E)

Data delle prove: 21/12/2026. Ambito: issue #61, #57, #69; rilievi R-14, R-15, R-27, R-36 della revisione avversaria. Nessun codice di prodotto.

## 0. Dove e come

- Prove solo su `myllo-v2-staging` (`empty-rain-83795639`, eu-central-1), su due branch temporanei `spike-004-20261221` e `spike-004-20261221-child`, **entrambi cancellati** a fine prove (verificato con l'elenco dei branch: restano `staging` e `test-002-20261221`, non creato da questo spike). Con i branch sono spariti bucket, Data API, Neon Auth, database `spike004`, ruoli e utente sintetico; le due credenziali S3 temporanee sono state revocate prima.
- Produzione (`the-myllo`): sole letture di configurazione (storage, bucket, Data API, Auth, database, progetto Vercel, deployment). Nessuna scrittura.
- Dati solo sintetici. Client: AWS SDK v3 per JavaScript (`client-s3`, `s3-request-presigner`, `s3-presigned-post`) installato fuori dal repository.
- Limite delle prove: chiamate HTTP da Node/curl con header `Origin`, non da un browser. CORS è verificato con i preflight; il giro completo nel browser con la CSP resta da fare in P1-E.
- Lo staging non rappresenta l'app attuale: database `myllo_staging` con uno schema diverso, senza Data API e senza Neon Auth (li ho abilitati solo sul branch temporaneo). Per le prove d'integrazione di R-27 serve un branch con Data API e Auth.

## 1. Esiti in breve

| Capacità | Esito | Prova |
| --- | --- | --- |
| Object Storage in regione, anche sul progetto di produzione | **Sì** | `get_storage` sul `main` di produzione: `enabled: true`, `eu-central-1`, nessun bucket |
| Object Storage su un branch | **Sì** | bucket privato creato sul branch temporaneo |
| PUT firmato | **Sì**, con un'opzione obbligatoria | §2.1 |
| POST firmato con `content-length-range` | **Sì** | §2.2 |
| CORS configurabile | **Sì** | §2.3 |
| `HeadObject`, checksum, cancellazione | **Sì** | §2.4 |
| Oggetti ereditati e isolati per branch | **Sì** | §2.5 |
| RPC via Data API con grant | **Sì** | §4 |
| Schema non esposto | **Sì** | §4 |
| Disattivare il ruolo anonimo | **No** come interruttore; **sì** togliendo i privilegi | §4.2 |
| Ruolo login dedicato via SQL-over-HTTP | **Sì** | §4.4 |
| Cron Vercel | **Sì**, solo giornaliero sul piano attuale | §5 |
| Rate limit WAF | **Sì**, 1 regola | §5 |

## 2. Neon Object Storage

Endpoint per branch: `https://<branch-id>.storage.<cella>.eu-central-1.aws.neon.tech` (produzione: `br-orange-morning-bgj5itvu.storage.c-9…`; staging su `c-10`). Solo path-style (`forcePathStyle: true`), solo SigV4.

### 2.1 PUT firmato

| Prova | Firma di default | Con `signableHeaders: content-type, content-length` |
| --- | --- | --- |
| Header firmati | `content-length;host` | `content-length;content-type;host` |
| PUT con 1000 byte dichiarati | 200 | 200 |
| PUT con 5000 byte | 403 `SignatureDoesNotMatch` | 403 |
| PUT con `content-type: text/html` | **200, salvato come `text/html`** | 403 |

**Trappola:** senza `signableHeaders` il `Content-Type` non è vincolato dalla firma.

Con `ChecksumSHA256` (opzione `unhoistableHeaders` per `x-amz-checksum-sha256`): header firmato; byte diversi → 400 `BadDigest`; header omesso → 403; byte giusti → 200. URL scaduto → 403 `AccessDenied`.

### 2.2 POST firmato

Policy con `content-length-range 1..2000` e `Content-Type = image/jpeg`: entro i limiti 204; 5000 byte e 0 byte → 400 `InvalidArgument`; content-type diverso, chiave manomessa, policy scaduta → 403 `AccessDenied`.

### 2.3 CORS

- Il bucket creato via API/MCP nasce con regola aperta: origini `*`, header `*`, metodi `GET, PUT, POST, HEAD, DELETE`. **Va sostituita.** Secondo la documentazione un bucket creato con `CreateBucket` S3 nasce invece senza CORS (non provato).
- `PutBucketCors` con `https://myllo.tyave.com`, `capacitor://localhost`, `https://localhost`: preflight 200 da queste origini, 403 da un'origine estranea. Verificato anche l'header `x-amz-checksum-sha256`.

Regola proposta: `AllowedOrigins` le tre sopra, `AllowedMethods: PUT, GET, HEAD`, `AllowedHeaders: content-type, x-amz-checksum-sha256`, `ExposeHeaders: ETag`. Le origini Capacitor sono i default (in `capacitor.config.ts` non ho trovato schemi personalizzati). Le preview Vercel hanno origini diverse: aggiungerle solo al bucket di staging.

### 2.4 HEAD, lettura, cancellazione

- `HeadObject` restituisce dimensione, `Content-Type`, ETag (MD5 nel caso a parte singola) e, con `ChecksumMode: ENABLED`, lo SHA-256 caricato. Chiave mancante → 404. Basta per il controllo `complete`.
- GET firmato: 200 e rispetta `response-cache-control` e `response-content-disposition`. GET senza firma sul bucket privato → 403.
- `DeleteObject` → 204, poi HEAD 404; ripeterlo dà ancora 204 (idempotente).
- Non applicati dal provider (documentazione): regole di lifecycle e versioning. La pulizia dei `pending` e dei cancellati va fatta da noi.

### 2.5 Branch e credenziali

- Il branch figlio vede gli oggetti del padre e la sua regola CORS. Cancellazioni e nuovi upload nel figlio **non** toccano il padre.
- Il bucket creato nel branch temporaneo non esiste nel branch `staging`.
- **La credenziale del padre funziona sull'endpoint del figlio**; quella del figlio sul padre dà 403. Conseguenza: la credenziale di `main` legge e scrive anche in ogni branch derivato; i branch derivati da produzione contengono copie dei file veri. Creare sempre credenziali con scadenza per test e CI, mai riusare quella di produzione.
- Senza `expires_at` la credenziale non scade.

### 2.6 Limiti e prezzi

Dalla documentazione Neon (pagine "storage/overview" e "introduction/plans"):

- Oggetto singolo fino a 5 GiB (multipart 10 GiB). Regione unica, nessuna CDN. Possibili `503 SlowDown`.
- Organizzazione Neon attuale: piano **free**. 5 GB di Object Storage per progetto; 5 GB/mese di egress **condivisi con Postgres**: superati, il compute si sospende e le richieste HTTP danno 402. 10 branch per progetto.
- Piani a pagamento: 0,023 $/GB-mese, egress incluso 500 GB poi 0,09 $/GB.
- IP Allow e rete privata non proteggono lo storage: l'accesso è solo per credenziale.

## 3. Decisione: PUT firmato (non POST)

Entrambi funzionano. Scelgo il **PUT**:

1. vincola dimensione **esatta**, tipo e **SHA-256**: lo storage rifiuta byte diversi;
2. un URL riusato entro la scadenza può solo riscrivere gli stessi byte, quindi non può sostituire il file dopo `complete`;
3. una dipendenza in meno (`@aws-sdk/s3-presigned-post` non serve).

Requisiti per P1-E:

- `signableHeaders: content-type, content-length`, `unhoistableHeaders` per gli header checksum, `requestChecksumCalculation: 'WHEN_REQUIRED'`;
- il client invia `Content-Type` e `x-amz-checksum-sha256` identici a quelli firmati;
- lista chiusa dei MIME e dimensione massima controllate dalla funzione **prima** di firmare;
- `complete`: `HeadObject` con `ChecksumMode`, confronto di dimensione, tipo e hash, delete se non conforme, poi RPC.

Il POST resta il ripiego se serve un intervallo di dimensioni senza conoscere il file in anticipo.

## 4. Neon Data API

Provato sul branch temporaneo: Data API con Neon Auth, un utente sintetico, un token anonimo.

### 4.1 Funzioni e grant

| Funzione o tabella | Utente autenticato | Token anonimo | Senza token |
| --- | --- | --- | --- |
| `public.*` con `EXECUTE` di default (PUBLIC) | 200 | **200** | 401 |
| `public.*` dopo `REVOKE ALL … FROM PUBLIC` | 403 `42501` | 403 | 401 |
| `public.*` concessa solo ad `authenticated` | 200 | 403 | 401 |
| funzione in `myllo_public_api` (non esposto), anche con `Content-Profile` | 404 | 404 | 401 |
| tabella senza grant | 403 | 403 | 401 |

- Gli schemi esposti si configurano (`db_schemas`, default `["public"]`). Uno schema non elencato resta irraggiungibile: **sì**, si può tenere non esposto.
- `ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC` funziona per le funzioni create dopo dallo stesso ruolo. Metterlo comunque accanto a un `REVOKE` esplicito per funzione.
- Il riferimento `auth.user_id()` in una funzione **non** `SECURITY DEFINER` ha dato `permission denied for schema auth` nel database di prova (senza grant di default). Le migrazioni non devono assumere `USAGE` su `auth`.
- Una funzione `SECURITY DEFINER` gira come il proprietario: nella prova il proprietario aveva `BYPASSRLS`, quindi **la RLS non protegge**. Controllo di appartenenza esplicito nel corpo, oppure proprietario senza `BYPASSRLS`. Da verificare gli attributi di `the_myllo_app`.
- Osservato una volta, non riprodotto: alla prima chiamata dopo l'attivazione `auth.user_id()` ha restituito `NULL` per un utente autenticato. Le RPC devono rifiutare il `NULL`.

### 4.2 Ruolo anonimo

- `GET <auth>/token/anonymous` rilascia un JWT `role: anonymous` (1 ora) **senza login**, con la configurazione di default. Non ho trovato un'impostazione per disattivarlo.
- `db_anon_role` impostato a un ruolo inesistente **non** ferma questi token (vale solo per JWT senza claim `role`).
- `REVOKE anonymous FROM authenticator` → `permission denied` (manca ADMIN option).
- Per quei token `auth.user_id()` vale la stringa `'anonymous'`, **non** `NULL`: un controllo `IS NOT NULL` non basta.
- Funziona: `REVOKE USAGE ON SCHEMA public FROM PUBLIC; GRANT USAGE ON SCHEMA public TO authenticated;` → ogni chiamata anonima dà 403 `permission denied for schema public`. Prima di applicarlo, concedere `USAGE` a **tutti** i ruoli che oggi lo ereditano da PUBLIC (per esempio `myllo_webhook`), altrimenti si rompe il webhook.
- Anche `authenticated` non è fidato: in produzione la registrazione è aperta (`allow_sign_up: true`).

### 4.3 Stato attuale della produzione (lettura)

Data API attivo su `the_myllo`: schemi `["public"]`, `db_anon_role: anonymous`, OpenAPI disattivato, **nessuna restrizione CORS** (tutte le origini). Schema `auth` e `neon_auth` disponibili ma non esposti. Restringere le origini è possibile (provato: preflight estraneo senza `Access-Control-Allow-Origin`). Attenzione: il PATCH delle impostazioni via API **sostituisce** l'intero oggetto; ogni modifica deve ripetere tutti i campi.

In `trusted_origins` di Auth ci sono diverse URL di preview vecchie: da ripulire.

### 4.4 Area pubblica senza Data API

Ruolo `LOGIN` creato via SQL con `USAGE` solo su `myllo_public_api` ed `EXECUTE` su una funzione, chiamato con SQL-over-HTTP (`https://<host>/sql`): funzione 200; tabella e funzione in `public` → `permission denied for schema public` (con la revoca del §4.2 attiva). Il ruolo non va concesso ad `authenticator`, così nessun JWT può assumerlo. È lo stesso schema del webhook attuale.

## 5. Vercel

- **Piano: Hobby (dedotto).** L'API non espone il nome del piano; lo stato dei rolling release risponde `plan_not_supported` (richiede Pro o Enterprise). Confermare in Settings > Billing. Secondo le condizioni Vercel il piano Hobby è riservato a uso personale non commerciale: se Myllo ha utenti di un'attività, serve Pro (decisione del proprietario).
- **Funzioni:** senza framework server una funzione per file in `api/`, massimo 12 su Hobby. Oggi 4 (`_lib` escluso); con `attachments`, `public-quote` e un cron di manutenzione diventano 7.
- **Cron:** 100 per progetto; su Hobby **al massimo una volta al giorno**, con precisione di un'ora (espressioni più frequenti fanno fallire il deploy). Solo su produzione. Proteggere con `CRON_SECRET`. Un solo cron giornaliero basta per la purge; il digest alle 07:00 non ha orario garantito.
- **WAF / rate limit:** su Hobby 1 regola di rate limiting (entro 3 regole custom), finestra fissa 10 s – 10 min, chiave IP o JA4, contatori per regione. Usarla su `/api/public-quote`; il limite per token resta nel database. La configurazione attuale del firewall non è leggibile (l'integrazione risponde 404).
- **Log:** 1 ora di runtime log su Hobby, nessun drain. Gli allarmi e i controlli giornalieri di `RUNBOOK-OBSERVABILITY.md` non sono praticabili con questa finestra.
- **Env:** `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION` sono ammessi; impostare `AWS_REGION` esplicitamente.
- Funzioni di produzione in `fra1`, stessa area del database e dello storage.

## 6. CSP

La CSP attuale è `Report-Only`. `connect-src 'self' https://*.neon.tech` **copre già** lo storage (in CSP il carattere jolly vale per più livelli di sottodominio): il rilievo R-14 vale per `img-src`. Verifica nel browser ancora da fare.

Da cambiare (proprietario di `vercel.json` in onda 1):

- `img-src 'self' data: blob: https://*.storage.c-9.eu-central-1.aws.neon.tech`
- `connect-src`: invariata.

Il jolly copre produzione e i suoi branch (`c-9`). Per il progetto di staging (`c-10`), che condivide `vercel.json`, aggiungere anche `https://*.storage.c-10.eu-central-1.aws.neon.tech`. In alternativa caricare le immagini con `fetch` e mostrarle come `blob:`, senza toccare `img-src`. Aggiornare `tests/security-headers.test.mjs`, che confronta i valori esatti, e usare gli stessi valori quando la CSP diventa obbligatoria. La pagina `/c` con CSP propria deve includere solo ciò che usa.

## 7. Richieste al proprietario

Da eseguire solo quando il codice che le usa è pronto; nessuna è stata fatta.

**Neon, progetto `the-myllo`, branch `main`**

1. Bucket privato `attachments` (l'Object Storage risulta già abilitato).
2. Sostituire la regola CORS del bucket con quella del §2.3.
3. Credenziale `storage:read` + `storage:write` dedicata a Vercel, con scadenza (al massimo 365 giorni) e promemoria di rotazione.
4. Ruoli login `myllo_public` e `myllo_maintenance` con i soli grant previsti dalle migrazioni.
5. Data API: restringere `server_cors_allowed_origins` alle origini dell'app; schemi esposti solo `public`.
6. Approvare la revoca di `USAGE` su `public` da PUBLIC (§4.2), in una migrazione provata su branch.
7. Ripulire le `trusted_origins` di preview.
8. Decidere il piano: con il free, 5 GB di egress mensile condivisi e 6 ore di ripristino.

**Vercel, progetto `the-myllo`**

1. Confermare il piano e decidere sul passaggio a Pro.
2. Variabili (Production, marcate sensitive): `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_ENDPOINT_URL_S3`, `AWS_REGION=eu-central-1`, `ATTACHMENTS_BUCKET=attachments`, `PUBLIC_DATABASE_URL`, `MAINTENANCE_DATABASE_URL`, `PUBLIC_IP_HMAC_SECRET`, `CRON_SECRET`. Per le preview usare solo valori di staging.
3. Una regola WAF di rate limiting su `/api/public-quote`.
4. Cron giornaliero (arriva con `vercel.json`).

**Staging:** per le prove di integrazione di 0004–0010 serve un branch con lo schema attuale dell'app, Data API e Neon Auth; `myllo-v2-staging` oggi ha uno schema diverso.
