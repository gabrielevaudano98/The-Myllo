# Inventario dei trattamenti e dei flussi di dati (0.0.4, #63)

Stato: **bozza tecnica** (pacchetto P3-F, 21 dic 2026). Descrive ciò che il codice di questo ramo fa davvero, con il riferimento al file o alla migrazione. Non è l'informativa privacy né il DPA: quelli restano a carico del proprietario con il consulente. Tutto ciò che è marcato **da verificare con il consulente** è un'ipotesi di lavoro, non un giudizio giuridico.

Dati di prova: solo sintetici. Nessun dato reale è citato in questo documento.

## 1. Soggetti interessati

| Soggetto | Dati trattati | Note |
| --- | --- | --- |
| Utente dell'app (titolare dell'impresa, collaboratore) | email, nome, credenziali gestite da Neon Auth, sessione, ruolo nell'impresa | account in Neon Auth; ruoli Titolare / Collaboratore (ADR 0011) |
| Cliente finale dell'impresa (committente) | nome, indirizzo, città, P.IVA/C.F., email, telefono, note, foto dei lavori | inserito dall'impresa; è il dato più sensibile per volume |
| Persona che apre il link del preventivo | hash del token (SHA-256), HMAC dell'IP nei contatori anti-abuso | nessun account; accesso anonimo via `/api/public-quote` (ADR 0013). Dalla fase 1 la pagina è di sola lettura: non si registrano aperture, risposte, nomi digitati |
| Destinatario dell'email del preventivo | indirizzo email (usato per l'invio, non salvato nel registro invii) | esito di consegna da Resend |

## 2. Flussi di dati

| # | Flusso | Cosa passa | Dove resta | Finalità | Fonte nel codice |
| --- | --- | --- | --- | --- | --- |
| F1 | Accesso e sessione | email, password (solo a Neon Auth), token di sessione | Neon Auth (Neon) | autenticazione | `src/integrations/neon/*`, `api/_lib/session.ts` |
| F1b | Accesso con Google | identità Google tramite Neon Auth (beta) | Neon Auth | autenticazione | `docs/AUTH-RELEASE-002.md`, `docs/AUTH-EMAIL-ACTIVATION.md`; beta, non equivale a collegamento verificato di account |
| F2 | Dati di lavoro (clienti, preventivi, impostazioni, listino) | record JSON e colonne, lette e scritte dal browser con la Data API | database Neon (progetto `the-myllo`), con RLS e grant | gestione preventivi, sincronizzazione | `src/services/remote/*`, `database/schema.sql`, migrazioni 0002–0012 |
| F2b | Copia locale offline | stesso contenuto della sincronizzazione | IndexedDB nel browser o nell'app nativa, per impresa | lavoro senza rete; coda di invio | `src/services/offline.ts`, `docs/ARCHITECTURE.md` |
| F3 | Allegati (foto, logo, PDF della revisione) | file binari e metadati (didascalia, dimensioni, SHA-256, tipo MIME) | Neon Object Storage, bucket privato `attachments`, regione eu-central-1; metadati in `public.attachments` | foto dei lavori, logo nel PDF, PDF inviato | `api/attachments.ts`, `api/_lib/storage.ts`, migrazione 0006 |
| F3b | Upload di foto | URL firmato PUT, scadenza breve, SHA-256 obbligatorio | sul bucket; l'URL non contiene dati del cliente | caricamento diretto dal browser | `docs/SPIKE-004-provider.md` §3 |
| F4 | Invio email del preventivo | PDF allegato, email del destinatario, nome del mittente, testo del messaggio | Resend (transito e log del provider); nel database solo ID del messaggio, stato, chiave di idempotenza e SHA-256/dimensione del documento (`quote_deliveries`) | consegna del preventivo | `api/send-quote.ts`, `api/_lib/mailTransport.ts`, migrazione 0002 |
| F4b | Esiti di consegna | evento (consegnato, rimbalzato, reclamo), motivo | `quote_delivery_events` (nel database) | mostrare «Non consegnato» in Home | `api/resend-webhook.ts`, migrazione 0009 |
| F4c | Email di sistema (verifica, reset, avvisi di accesso) | indirizzo dell'utente, link di azione | Resend | autenticazione | `api/auth-email.js`, `api/auth-notice.js` |
| F4d | Notifiche sul dispositivo (facoltative, accese dalla persona) | indirizzo push del browser e chiavi del dispositivo; testo dell'avviso (attività, nome del cliente, ora) cifrato per il dispositivo (RFC 8291) | `push_devices` e `notification_log` (solo identificativi e data, 30 giorni) nel database; transito, illeggibile, dal servizio push del browser (Google, Apple, Mozilla o Microsoft) | ricordare attività e richiami | `api/cron/notifications.ts`, `src/services/pushDevice.ts`, migrazione 0018 |
| F4e | Dettatura nelle note (facoltativa, avviata dalla persona) | voce, solo mentre «Detta» è acceso; il testo riconosciuto diventa una nota come le altre | Myllo non riceve né conserva l'audio. Lo elabora il riconoscimento vocale del dispositivo o del browser: sul dispositivo quando l'italiano è già installato, altrimenti il servizio del produttore (per esempio Google o Apple) | scrivere le note a voce | `src/services/dictation.ts`, `src/components/notes/NoteDictation.tsx` |
| F5 | Apertura del link del cliente | token nel fragment del link (non arriva al server come query, né nei log né nel Referer); lato server solo SHA-256 del token | `public_throttle` (chiavi di frequenza). `quote_shares` conserva le colonne di apertura, non più scritte | mostrare il preventivo, limiti anti-abuso | `api/public-quote.ts` (solo GET), `src/services/shareLinks.ts`, migrazione 0008 |
| F5b | Indirizzo IP del visitatore | **mai in chiaro**: solo HMAC-SHA256(segreto, IP) con segreto in Vercel (`PUBLIC_IP_HMAC_SECRET`) | `public_throttle` (con prefisso), `quote_responses.ip_hmac`; azzerato dopo 90 giorni | limite di frequenza; traccia minima di una risposta | `api/_lib/publicDb.ts` (`ipHmac`), migrazione 0008 |
| F5c | Risposta del cliente | **non raccolta nella fase 1**: il server rifiuta ogni metodo diverso da GET prima del database. Il cliente risponde all'impresa con WhatsApp, telefono o email | `quote_responses` resta nel database, senza nuove righe | riservata all'accettazione online (fase 2) | `api/public-quote.ts`, migrazione 0008 |
| F5d | Accordo sul trattamento dei dati | utente che accetta, impresa (nome, indirizzo, P. IVA, email), versione e impronta del testo, data e ora | `workspace_agreements` | prova dell'accordo fra impresa e Myllo (GDPR art. 28) | `src/components/DataAgreement.tsx`, migrazione 0013 |
| F5e | Tipo di cliente (privato o azienda) | scelta dell'impresa, salvata nel preventivo e nella revisione | `quotes.quote_data`, `quote_revisions` | diritto di recesso nel PDF | `src/components/ClientKindField.tsx`, `src/legal/withdrawal.ts` |
| F6 | Registro dei log | eventi JSON senza dati personali (redazione per nome di campo e per forma) | log runtime di Vercel (1 ora sul piano Hobby, secondo `docs/SPIKE-004-provider.md` §5) | diagnosi, allarmi | `src/services/logger.ts`, `docs/RUNBOOK-OBSERVABILITY.md` |
| F7 | Traduzione del testo del preventivo | testo del preventivo (fino a 40.000 caratteri di HTML) inviato al servizio di traduzione quando l'utente lo chiede | servizio esterno (Google, API Generative Language); il codice non conserva il testo | traduzione del PDF in lingua diversa | `api/translate.ts` (`generativelanguage.googleapis.com`), `src/services/translation.ts` |
| F8 | Condivisione su WhatsApp, telefono, email | link `wa.me`, `tel:`, `mailto:` generati nel browser | nessun passaggio dal server Myllo; il messaggio è inviato dal dispositivo dell'utente | contatto diretto | `src/services/shareLinks.ts` |
| F9 | Cancellazione dell'impresa | conferma con nome dell'impresa; eliminazione dei dati e registro senza dettagli | database; file in coda di cancellazione (`attachment_purge_queue`) | «Chiudi account» | migrazione 0012 |
| F10 | Esportazione dei dati | CSV e JSON scaricati dall'utente | solo sul dispositivo dell'utente | portabilità | `src/services/exportWorkspace.ts` (P3-D) |

## 3. Cosa è memorizzato dove (sintesi)

| Luogo | Contenuto | Accesso |
| --- | --- | --- |
| Neon Auth | account, credenziali, sessioni | utente; proprietario del progetto Neon |
| Neon Postgres (`the-myllo`) | clienti, preventivi, revisioni, stato ed eventi, impostazioni, listino, imprese, membri, inviti (solo hash), registro invii, risposte, condivisioni, allegati (metadati), registro imprese | RLS per impresa; funzioni `SECURITY DEFINER` con controllo del chiamante; ruolo `myllo_public` e `myllo_maintenance` con grant minimi |
| Neon Object Storage | foto, logo, PDF delle revisioni (oggetti con nome casuale UUID) | bucket privato; accesso solo con URL firmato |
| Resend | copia dell'email inviata e log del provider (durata da verificare nel pannello) | proprietario dell'account Resend |
| Vercel | codice delle funzioni, variabili d'ambiente (segreti), log runtime | membri del team Vercel del progetto |
| IndexedDB sul dispositivo | copia di lavoro, coda, foto locali, cestino locale | chi usa il dispositivo |

Il database non contiene: la password in chiaro, il token del link in chiaro, l'IP in chiaro, il contenuto dei log.

## 4. Finalità e base giuridica (da verificare con il consulente)

| Finalità | Dati | Base da verificare |
| --- | --- | --- |
| Erogare il servizio di preventivi e l'accesso | account, dati di lavoro | esecuzione del contratto con l'impresa |
| Inviare il preventivo e registrare l'esito | email, PDF, esito di consegna | esecuzione del contratto; interesse legittimo nella traccia di consegna |
| Area cliente (link di sola lettura) | token, IP HMAC | misure precontrattuali su richiesta del cliente; interesse legittimo per i limiti anti-abuso |
| Sicurezza e anti-abuso | IP HMAC, contatori | interesse legittimo, minimizzato con HMAC e 90 giorni |
| Diagnosi e allarmi | log senza dati personali | interesse legittimo |

## 5. Responsabili del trattamento e trasferimenti (elenco da verificare con il consulente)

| Fornitore | Ruolo ipotizzato | Dati | Area | Da verificare |
| --- | --- | --- | --- | --- |
| Neon (database, Auth, Data API, Object Storage) | responsabile | tutti i dati applicativi | regione eu-central-1 per lo storage; regione del database da confermare | DPA, sub-responsabili, localizzazione del database |
| Vercel (hosting, funzioni, log) | responsabile | richieste, codice, log, segreti | funzioni in `fra1` (secondo lo spike) | DPA, piano (Hobby per uso non commerciale, vedi CAPACITY-004) |
| Resend (email transazionale) | responsabile | email, PDF, nome mittente, esiti | da verificare | DPA, durata dei log del provider |
| Google (API Generative Language, traduzione) | responsabile o titolare autonomo, da stabilire | testo del preventivo inviato su richiesta | da verificare | condizioni d'uso dell'API usata, uso dei dati per addestramento, trasferimento extra UE |
| Google (accesso con account, beta) | titolare autonomo per l'identità Google | identità Google | da verificare | informativa, sola beta |

Nel codice non risulta alcuna cessione o uso pubblicitario dei dati (da confermare con il consulente). Nessun strumento di analisi o di error reporting di terze parti risulta nelle dipendenze o nel codice di questo ramo (verifica su `package.json` e `src/`, da ripetere a ogni nuova dipendenza).

## 6. Punti aperti per il proprietario e il consulente

1. Ruolo di Myllo rispetto ai dati dei clienti finali dell'impresa (titolare o responsabile) e contenuto del DPA.
2. Regione del database Neon e sub-responsabili di Neon e Resend.
3. Condizioni d'uso e localizzazione del servizio di traduzione Google; se disattivarlo per impostazione predefinita.
4. Durate di conservazione: vedi `docs/RETENTION.md`.
5. Piano Vercel: il piano Hobby è riservato a uso personale non commerciale secondo le condizioni del provider (vedi `docs/CAPACITY-004.md`).
6. Informativa per il cliente finale: bozza `2026-12-bozza-1` nella pagina (`src/public/privacy.ts`), da approvare con l'avvocato.
7. Accordo con le imprese: bozza `dpa-2026-12-bozza-1` (`src/legal/dataAgreement.ts`); mancano i dati di chi gestisce Myllo.
8. Accettazione online (fase 2): non attiva; richiede testi e flusso propri (obbligo di pagare, conferma, recesso online).

## 7. Verifiche tecniche collegate

- Log: nessun dato del cliente nei log: `tests/logger.test.mjs`.
- Token del link: solo SHA-256 nel database; test in `tests/public-quote.test.mjs`.
- IP: solo HMAC; test `publicDb: client IP from the first forwarded hop; HMAC is keyed` in `tests/public-quote.test.mjs`.
- Ruoli database: `database/tests/` e `npm run test:migrations`.
