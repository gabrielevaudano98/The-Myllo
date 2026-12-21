# ADR 0013 — Allegati privati, area cliente e condivisione su WhatsApp (#61, #57, #60)

Stato: accettata come piano per la milestone 0.0.4 (perimetro ridotto del 21 dicembre 2026). La scelta dello storage è **condizionata all'esito dello spike P0-E** (`docs/SPIKE-004-provider.md`). Nessuna migrazione, bucket, ruolo o variabile d'ambiente creati in produzione senza OK esplicito del proprietario. Fonti: `studio-004/01-architettura.md` (§1 punti 5–6, §2 #61, #57), `02-icp.md` (#57, #60, #61, principi 4, 5, 9, 10), `03-revisione-avversaria.md` (R-12, R-14, R-15, R-29, R-30, R-34, R-36, R-41, R-42, R-43; §4 e §5, autorevoli). Dipende da [ADR 0011](0011-impresa-e-ruoli.md) e [ADR 0012](0012-revisioni-e-stato.md).

## Contesto

- Le foto del sopralluogo vivono **solo sul dispositivo** (IndexedDB `blobs`, `sanitizeQuoteForDb` toglie i `dataUrl`); i rendering viaggiano in base64 **dentro** `quote_data`; il logo sta nel JSONB delle impostazioni. Cambiare telefono o lavorare in due significa perdere foto o appesantire i preventivi.
- Il progetto Neon `the-myllo` (`aws-eu-central-1`) ha PITR di 6 ore e limite logico di branch di 1 GiB: i byte non devono stare nel DB.
- Il cliente finale riceve un PDF; non esiste un modo per rispondere «accetto» né per sapere se l'ha aperto. Per P1 e P4 il canale è WhatsApp, non l'email.
- `api/_lib/limits.ts` è un limitatore in memoria per istanza, «best effort»: non basta per un endpoint anonimo. La CSP (`vercel.json`) non ammette ancora host di storage.

## Decisione — allegati

### 1. Neon Object Storage, in attesa dello spike

- Bucket **privato** `attachments` su Neon Object Storage: nessun nuovo fornitore, file che ramificano con il DB (staging e test su branch con righe e oggetti coerenti), API S3 standard.
- Prima di qualsiasi codice di prodotto, lo spike P0-E verifica su un branch: PUT e POST firmati (il POST con `content-length-range` non è supportato da tutti gli S3 compatibili), CORS, `HeadObject`, cancellazione, oggetti nel branch, limiti del piano.
- Tutto passa da `api/_lib/storage.ts` (`presignPut`, `presignGet`, `head`, `delete`). Se lo spike fallisce, un'alternativa S3 compatibile si collega cambiando solo questo adapter e le variabili d'ambiente; poiché sarebbe un **nuovo fornitore**, serve decisione del proprietario e un'appendice a questo ADR.
- Vercel Blob scartato (URL non indovinabili ma nessuna autorizzazione per impresa); byte nel DB scartati (limite 1 GiB, PITR, costo).

### 2. Modello (migrazione 0006)

`attachments`: `id uuid` (generato dal client, idempotenza), `workspace_id`, `created_by`, `quote_id`, `client_id`, `kind` (`reference`, `rendering`, `revision_pdf`, `logo`), `object_key` **opaca** (`o/<uuid>`, mai derivata da utente o impresa, R-29), `mime` in lista chiusa (JPEG, PNG, WebP, PDF), `bytes` ≤ 10 MB, `sha256`, `width`, `height`, `caption`, `visibility` (`client` / `internal`), `status` (`pending` / `ready`), `pinned`, `created_at`, `deleted_at`. RLS su membership (ADR 0011); `UPDATE` consentito solo a didascalia, visibilità e `deleted_at`; nessun `DELETE` da client.

### 3. URL firmati tramite funzione Vercel

Un'unica funzione `api/attachments.ts` con più operazioni (limite del numero di funzioni, R-36):

- `upload`: inserisce la riga `pending` tramite Data API **con il Bearer dell'utente** (è RLS a decidere l'autorizzazione), poi emette un PUT firmato con `Content-Length` e `Content-Type` firmati (o un POST, se lo spike lo conferma), scadenza 10 minuti;
- `complete`: `HeadObject` obbligatorio (dimensione e tipo), poi RPC `SECURITY DEFINER myllo_attachment_ready(id, bytes, sha256)` eseguita con il ruolo `myllo_maintenance`; se l'oggetto non è conforme lo cancella. Il client non può marcare «pronto» un file mai caricato (R-14);
- `url`: `select` con il Bearer (RLS filtra) → GET firmati di 5 minuti, `Cache-Control: private`. Un allegato di un'altra impresa dà 404.

Quota per impresa e limite di frequenza **persistente** (contatori in DB), non in memoria. Le dipendenze AWS SDK restano solo lato `api/` (`check-bundle.mjs` lo verifica). L'host dello storage entra in `connect-src` e `img-src` della CSP, anche nella versione obbligatoria prevista da #186.

### 4. Purge e riferimenti

Un solo cron di manutenzione (pacchetto area cliente) elimina righe con `deleted_at` oltre 30 giorni e `pending` oltre 24 ore, **escludendo** gli oggetti `pinned`: PDF e logo referenziati da revisioni inviate (R-42).

### 5. Client: coda di upload e migrazione senza perdita

- Compressione sul telefono (lato lungo 2.048 px, JPEG/WebP qualità ~0,8); formati e dimensioni non validi rifiutati prima dell'invio.
- Coda di upload separata dall'outbox dei dati (store IndexedDB `uploads` di P0-B). I byte restano in `blobs` fino a `complete` confermato; ritentativi con backoff; «riprendi» = ricaricare l'intero oggetto (≤ 10 MB, multipart non giustificato, dichiarato). Lo stato è visibile («3 foto in caricamento», «In attesa di rete»).
- Migrazione delle foto esistenti **lato client**, idempotente, in background quando c'è rete: upload → `complete` → aggiornamento del documento con `attachmentId` → solo dopo l'ack il blob locale diventa «sincronizzato» (rimovibile da «Spazio sul dispositivo», mai cancellato in automatico in 0.0.4). Il server non riscrive mai `quote_data` da solo.
- Degrado dopo rollback a una build vecchia: la foto con `attachmentId` ma senza byte locali non compare nel PDF; documentato in `docs/ROLLBACK.md`.

## Decisione — area cliente

### 6. Link pubblico per revisione, tramite funzione con ruolo dedicato

- Il link punta a **una revisione** (ADR 0012). Token di 32 byte casuali, nel DB solo lo SHA-256; nel link il token sta nel fragment, quindi non arriva nei log né nel Referer. Scadenza predefinita = validità dell'offerta a fine giornata, massimo 90 giorni; revocabile.
- Pagina servita da un'entry Vite separata e leggera (`client.html`, `src/public/**`), esclusa dal precache del service worker (R-34). Obiettivo: apertura da WhatsApp su un Android vecchio in meno di 3 secondi su 4G, senza login. Lingua = lingua PDF del cliente.
- La pagina parla solo con `api/public-quote.ts`. La funzione si collega con un ruolo DB dedicato `myllo_public` (`PUBLIC_DATABASE_URL`), che può soltanto eseguire funzioni nello schema `myllo_public_api`, **non esposto** dal Data API. Le funzioni sono `SECURITY DEFINER` con proprietario non superuser, `search_path` fisso `pg_catalog, public`, nomi qualificati, nessun SQL dinamico, colonne di ritorno esplicite; `REVOKE ALL … FROM PUBLIC` e `GRANT EXECUTE` solo a `myllo_public` (R-15). Test: `SET ROLE authenticated` non le esegue; `SET ROLE myllo_public` non legge nessuna tabella.
- Token sconosciuto, scaduto o revocato → risposta uniforme. Revisione superata → «È disponibile una versione aggiornata», senza contenuto né accettazione della vecchia.
- Limite di frequenza **persistente** (`public_throttle`, per hash del token e per HMAC dell'IP), più regola WAF Vercel se il piano la consente. L'IP si conserva solo come `HMAC(segreto, ip)`, segreto solo su Vercel, retention 90 giorni. Mai corpo, token o IP nei log (R-41).

### 7. Risposte del cliente e «Aperto il»

- «**Accetto il preventivo**» (nome e cognome, spunta «Ho letto le condizioni», data e ora, revisione, versione del testo di consenso), «**Rifiuto**» con motivo facoltativo, discreto, «**Ho una domanda**» che apre WhatsApp, telefono o email dell'impresa con riferimento precompilato. Nessuna chat interna, nessun account cliente.
- L'accettazione è idempotente e aggiorna `quote_status` tramite RPC, non la riga `quotes`: nessun conflitto con le modifiche in coda (ADR 0012). L'impresa riceve la notifica (email in 0.0.4).
- «Aperto il 14 dic, 18:32» deriva solo dall'apertura del link, mai da pixel email. Non contano le aperture dal dispositivo che ha creato il link (flag locale) né quelle entro 60 secondi dalla creazione (R-30). È un trattamento di dati: va dichiarato nell'informativa.
- Anteprima Open Graph **generica** («Preventivo da un'impresa su Myllo»), senza dati del cliente: il token nel fragment non è leggibile dal server che genera l'anteprima. Il nome dell'impresa va nel testo WhatsApp precompilato.

### 8. Nessuna promessa di firma elettronica qualificata

L'accettazione online **conferma la proposta; non è una firma digitale** né una firma elettronica qualificata o avanzata. Il testo lo dice nella pagina del cliente e nell'app; la parola «firma» non compare nei pulsanti. Testo di accettazione, informativa e diciture finali li approva il proprietario con il suo consulente. La firma col dito sul telefono è Should per la 0.0.5.

### 9. WhatsApp come canale di serie

- `src/services/shareLinks.ts` costruisce `https://wa.me/<numero>?text=<testo>`: numero normalizzato in formato internazionale senza `+` (prefisso italiano predefinito per i numeri senza prefisso), `https://wa.me/?text=…` se il cliente non ha telefono. Testo precompilato con nome dell'impresa, oggetto e link. Lo stesso helper serve gli inviti dei collaboratori (ADR 0011).
- In ogni punto di invio: **WhatsApp · Copia link · Email** con la stessa evidenza, WhatsApp per primo (principio ICP 5; contratto in `docs/UI-SLOTS-004.md`).
- Condividere = registrare la revisione e passare a «Inviato» dopo la conferma «L'hai mandato al cliente?» (ADR 0012). Offline il link si può copiare, con l'avviso che il cliente lo vedrà dopo la sincronizzazione.
- Prima che l'area cliente sia attiva, «WhatsApp» condivide il PDF con il foglio di sistema (comportamento attuale) e «Copia link» non compare.

### 10. Email (#60 ridotta)

L'email contiene il link e il PDF. Mittente nel formato fisso `"<ragione sociale troncata a 60> tramite Myllo"` con suffisso non rimovibile e caratteri di controllo eliminati; Reply-To = email dell'impresa (verifica con codice in 0.0.5); limite giornaliero persistente per impresa; tracciamento di apertura disattivato. Cronologia «Inviato → Consegnato / Non consegnato» dai webhook Resend esistenti, con deduplica (R-16).

### 11. Migrazione 0008

Schema `myllo_public_api`, `quote_shares`, `quote_responses`, `public_throttle`, ruolo `myllo_public`, eventi di consegna e colonne degli invii. Le share e le risposte sono `ON DELETE CASCADE` dalla revisione (ADR 0012).

## Test obbligatori

Allegati: B non ottiene URL di allegati di A; `complete` senza oggetto rifiutato; mime o dimensione fuori limite; rete interrotta e ripresa; due dispositivi (fake-indexeddb ×2); blob locale conservato fino all'ack; nessun AWS SDK nel bundle client; purge che non tocca oggetti `pinned`. Area cliente: funzioni pubbliche non eseguibili da `authenticated` né via `/rpc`; risposta uniforme per token sconosciuto/scaduto/revocato; revisione superata non accettabile; doppia accettazione idempotente; nessun dato personale del cliente nel payload oltre a ciò che è nel PDF; limite persistente; axe pulito; prestazioni su Android lento simulato.

## Serve il proprietario

Esito dello spike e abilitazione di Object Storage e bucket in produzione; ruoli `myllo_public` e `myllo_maintenance` con credenziali; variabili Vercel (`AWS_*`, `ATTACHMENTS_BUCKET`, `PUBLIC_DATABASE_URL`, `MAINTENANCE_DATABASE_URL`, `PUBLIC_IP_HMAC_SECRET`); verifica piano Vercel (funzioni, Cron, WAF); configurazione Resend (mittente, tracciamento, eventi); testi legali (accettazione, informativa per il link, «Aperto il»).
