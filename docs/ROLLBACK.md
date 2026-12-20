# Rollback (#35)

Principio: il codice si riporta indietro in minuti; i dati no. Prima di ogni rilascio che tocca persistenza o database, verificare la sezione «Dati».

## 1. Applicazione web (Vercel)
1. **Instant Rollback**: Vercel → progetto `the-myllo` → Deployments → deployment production precedente sano → «Instant Rollback» (oppure `vercel rollback [deployment]`). Riassegna i domini al deployment precedente senza ricostruire. Con Rollback attivo Vercel disattiva l'auto-assegnazione dei domini: dopo la correzione, promuovere un nuovo deployment per riattivarla.
2. Verificare: `https://myllo.tyave.com` risponde, login, apertura di un preventivo, nessun errore nel log runtime.
3. **Poi** correggere il codice: aprire una PR di **revert** del commit/merge incriminato (`git revert -m 1 <merge-sha>`), con CI verde, e rilasciarla. Non lasciare `main` diverso da ciò che è in produzione.

Un rollback non annulla variabili d'ambiente né configurazione provider: se la causa è una variabile (`RESEND_API_KEY`, URL Neon), correggerla in Vercel e rifare il deploy.

## 2. Funzioni API (`api/*.ts`)
Tornano indietro insieme al deployment. L'invio e-mail ha idempotenza (`sendIdempotency`): dopo un rollback un reinvio non duplica l'e-mail già accettata. Se Resend è in errore, il preventivo resta nella coda locale.

## 3. Dati
- **Neon**: nessuna migrazione distruttiva senza backup verificato (branch/PITR di Neon prima della modifica). Le migrazioni devono essere additive (nuova colonna nullable → codice che la usa → pulizia in un rilascio successivo) così che la build precedente continui a funzionare. Il ripristino dei dati è un'operazione separata e manuale, mai parte del rollback automatico.
- **IndexedDB (browser degli utenti)**: `the_myllo_offline_<userId>` ha `DB_VERSION` (ora 2). Un browser che ha già aperto una versione superiore **non può tornare indietro**: la build precedente aprirebbe con versione inferiore e fallirebbe (`VersionError`). Per questo: (a) ogni bump di `DB_VERSION` deve essere additivo e leggibile dalla build precedente, oppure rilasciato in due passi (prima lettura tollerante, poi bump); (b) non cancellare mai database o coda come «rimedio»: contengono modifiche non ancora sincronizzate; (c) schede aperte con la vecchia versione ricevono `versionchange`, chiudono la connessione e mostrano di ricaricare.
- **Payload di coda** (`QUEUE_FORMAT_VERSION`): un rollback non deve lasciare operazioni che la build precedente non sa leggere; mantenere i lettori tolleranti (versione futura → conservata, non scartata).

## 4. App native (Capacitor)
Le build iOS/Android non tornano indietro con Vercel. Il contenuto web è quello servito/impacchettato; se impacchettato, serve una nuova build e un nuovo invio agli store. Residuo: la procedura store non è automatizzata.

## 5. Pipeline
Se un controllo CI blocca un rilascio urgente, non aggirarlo con `--no-verify` o disabilitando il job: correggere o fare revert. L'audit delle dipendenze è oggi solo informativo (vedi ADR 0005).

## Fonti
Vercel, [Instant Rollback](https://vercel.com/docs/instant-rollback); MDN, [IndexedDB: IDBFactory.open e VersionError](https://developer.mozilla.org/en-US/docs/Web/API/IDBFactory/open); Neon, [Backup & restore](https://neon.com/docs/introduction/branch-restore).
