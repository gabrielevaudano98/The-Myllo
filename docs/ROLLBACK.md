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
Se un controllo CI blocca un rilascio urgente, non aggirarlo con `--no-verify` o disabilitando il job: correggere o fare revert. L'audit delle dipendenze di produzione (`npm audit --audit-level=high --omit=dev`) è un passo bloccante: una vulnerabilità high/critical si corregge aggiornando la dipendenza, non togliendo il passo (vedi [CI-CD.md](CI-CD.md)).

## Fonti
Vercel, [Instant Rollback](https://vercel.com/docs/instant-rollback); MDN, [IndexedDB: IDBFactory.open e VersionError](https://developer.mozilla.org/en-US/docs/Web/API/IDBFactory/open); Neon, [Backup & restore](https://neon.com/docs/introduction/branch-restore).

## 0.0.3 (#48)
Stato al momento della preparazione del rilascio (verificare di nuovo sul commit candidato):
- **IndexedDB**: `DB_VERSION` = 2 e `QUEUE_FORMAT_VERSION` = 1, invariati rispetto a 0.0.2. Tornare al deployment 0.0.2 con Instant Rollback è quindi compatibile con i browser che hanno già aperto 0.0.3. Se un PR della 0.0.3 alza una delle due versioni, questa riga va aggiornata e il rilascio fatto in due passi come indicato sopra.
- **Coda offline**: le operazioni sconosciute vengono conservate (#101); dopo un rollback restano in coda e ripartono al ritorno della versione nuova.
- **Neon**: nessuna migrazione distruttiva nella 0.0.3. Le migrazioni versionate di #32 devono restare additive; prima di applicarle in produzione creare un branch Neon di backup e annotarne il nome nella PR.
- **Email**: l'invio è idempotente (#34) e in staging è isolato (#130); un rollback non duplica e-mail già accettate.
- **Verifica dopo rollback**: login (smoke auth 0.0.2), apertura di un preventivo esistente, totale uguale a quello in archivio, PDF generato, coda offline vuota o in attesa senza errori.
- **Criterio per decidere il rollback**: perdita o alterazione di dati, totale diverso tra editor e PDF, login impossibile, invio duplicato. Per difetti non bloccanti preferire una correzione in avanti.
