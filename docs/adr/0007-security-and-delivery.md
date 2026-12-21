# ADR 0007 — Confini di sicurezza e consegna (#27, #31, #34)

Stato: accettata come architettura; protezioni già presenti e target distinti. Verifica backend/provider e migrazioni non incluse.

## Decisione

Il browser è non fidato. Neon Auth è il gestore dell'identità, `src/services/auth.ts` l'adapter UI. Neon Data API si appoggia al DB con RLS; in `database/schema.sql` le tabelle clienti/preventivi/impostazioni hanno policy owner (`auth.user_id()::text`), la relazione cliente/preventivo usa FK composta con proprietario. La definizione nel repository non attesta che policy/indici siano applicati correttamente in ogni ambiente: #32 e il collaudo 0.0.2 richiedono prove separate con due account sintetici autorizzati.

`src/services/db.ts` usa il client Data API e filtra/scrive lo scope; la verifica fresca della sessione per il replay non è la sola cache del browser. IndexedDB è per identità e i callback in ritardo devono rispettare scope/generazione (ADR 0002/0006). Non registrare credenziali, payload documentali, destinatari, dati cliente, stack non redatti nei log pubblici. Non attivare nuovi provider durante un refactor.

Le operazioni privilegiate, segreti e trasporti esterni restano nelle funzioni Vercel. `api/send-quote.ts` verifica metodo, Bearer, input e dimensione/forma base64 PDF; legge il cliente e la quote associata usando **lo stesso** Bearer su Neon Data API, confronta email e numero attesi con i dati accessibili e invia all'indirizzo letto dal server. Non accettare destinatario arbitrario dal chiamante. `api/_lib/mailTransport.ts` separa la produzione (trasporto reale) dagli ambienti riconosciuti non-production: simulazione senza allowlist o con simulatore esplicito, blocco fuori lista, trasporto reale solo agli indirizzi esplicitamente ammessi quando il simulatore non è attivo. `VERCEL_ENV` assente mantiene il comportamento legacy reale, quindi la configurazione preview isolata va verificata e l'unknown non è prova di fail closed. Le credenziali Resend non fanno parte del bundle browser.

`src/hooks/useQuoteEmail.ts`, `domain/sendIdempotency.ts` e `api/_lib/idempotency.ts` distinguono invio incerto, rifiuto e accettazione; riutilizzano una chiave per documento/destinatario/tentativo, scoping server e inoltro della chiave a Resend. Il cliente presenta e fa confermare separatamente una copia alleggerita. Il cache in memoria di singola istanza è best effort; la finestra provider descritta dal codice è di 24 ore. Non attesta consegna al destinatario, idempotenza durevole illimitata, né uguaglianza della versione PDF locale con ogni campo del record server.

## Target ancora da realizzare / verificare

- #31: verifiche ACL/contenuto per API pubbliche e limiti per abuso; test di chiamate reali isolate oltre ai mock, senza fidarsi di dati o ID del chiamante.
- #28/#30/#34: richiesta riferita a revisione persistita e verificata di quote/cliente, contratto server autorevole, ricalcolo importi e PDF verificabile/generato su dati validati. La verifica del prefisso PDF non certifica contenuto o sicurezza del documento.
- #34: registro persistente dei tentativi (chiave, fingerprint/revisione, stati e transizioni) con deduplica transazionale, limiti per account e gestione esiti incerti; eventi provider autenticati prima di dichiarare delivered/bounced, retention con privacy, prove isolate. I destinatari staging devono restare sintetici e fail closed.
- #32/#50: schema versionato, policy/funzioni a privilegi minimi e cancellazione ripristinabile con fixture e verifica di ownership; l'attuale schema ha delete e cascata, non implementa già il cestino.

Nessuna migrazione, configurazione env o provider è applicata da questa ADR. Le prove 0.0.2 (login/logout, sessioni, recupero, separazione utenti) restano nel programma specifico e non vanno duplicate.

## Alternative e conseguenze

Non introdurre un servizio separato per ogni funzione o una seconda piattaforma auth/database. Con funzioni Vercel piccole e adapter Neon si limitano modifiche e segreti; l'idempotenza tra istanze richiede tuttavia storage durevole. Le future tabelle o RPC devono mantenere scope proprietario e compatibilità app. Il rollback di Vercel non revoca email già accettate né annulla effetti remoti: gestire stato persistente e procedure operative senza inviare di nuovo in automatico. Vedi ADR 0008 e `docs/ROLLBACK.md`.

## Evidenze

Test sintetici esistenti: `send-quote.test.mjs`, `send-quote-staging.test.mjs`, `quote-email-outcome.test.mjs`, `email-attachment.test.mjs`, `security-headers.test.mjs`, `db-retry.test.mjs`, `logger.test.mjs`, `browser/pdf-delivery.spec.ts`. Verifiche RLS, credenziali, effettiva consegna, protezione abuso e migrazioni reali sono distinte; non inferirle da test mocked.
