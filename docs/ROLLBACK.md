# Rollback e ritorno in avanti (#35, #68) — 0.0.4

Principio: il codice si riporta indietro in minuti; i dati no. Le prove di questo documento sono in
`tests/compat-004/` (`npm run test:compat`: PostgreSQL locale, mai Neon; il codice 0.0.3 è letto da git, commit
`ce6eb1b`, quindi serve un clone completo, altrimenti quei test risultano saltati).

## 1. Soglia del rollback web

La 0.0.4 porta IndexedDB a **`DB_VERSION` 3**. Un browser che l'ha aperta non può più usare la 0.0.3: la vecchia
build fallisce con `VersionError` e non legge né archivio né coda (i dati restano sul dispositivo, ma fermi).

**Regola: in produzione non si torna mai sotto la build che ha introdotto IndexedDB v3.** La 0.0.3 pura non è un
bersaglio di rollback.

**Raccomandazione (decide il proprietario): rilasciare la 0.0.3.1 prima della 0.0.4.** È la 0.0.3 più la sola
patch [`tests/compat-004/rollback-0.0.3.1.patch`](../tests/compat-004/rollback-0.0.3.1.patch):

- IndexedDB v3 con gli stessi store vuoti della 0.0.4, e apertura di database di versione superiore;
- la pulizia delle foto locali considera anche `uploads` ed `entities` (altrimenti la 0.0.3 potrebbe cancellare
  i byte di una foto in attesa di caricamento);
- `public/sw.js` = kill switch, che rimuove il service worker installato dalla 0.0.4.

```bash
cp tests/compat-004/rollback-0.0.3.1.patch /tmp/    # da main: il file non esiste in ce6eb1b
git switch -c release/0.0.3.1 ce6eb1b
git apply /tmp/rollback-0.0.3.1.patch
```

Poi: CI, anteprima con un account di test, deploy in produzione, e almeno un giorno di uso prima della 0.0.4.
Non parte da `main`, quindi non porta il redesign né le funzioni 0.0.4.

**Decisione del 22/12/2026 (rilascio della PR 196 con le migrazioni 0004–0012): la 0.0.3.1 non viene rilasciata. La soglia del rollback web è la 0.0.4.**

Senza 0.0.3.1 la soglia è **la 0.0.4 stessa**: nessun deployment precedente è utilizzabile e si può solo
correggere in avanti (o usare i kill switch del §5). È accettabile solo come scelta esplicita.

## 2. Applicazione web (Vercel)

1. Prima, valutare un **kill switch** (§5): spegne una sola funzione senza tornare indietro.
2. **Instant Rollback**: Vercel → progetto `the-myllo` → Deployments → deployment sano **non sotto la soglia del §1**
   → «Instant Rollback» (o `vercel rollback [deployment]`). Con Rollback attivo l'auto-assegnazione dei domini è
   sospesa: dopo la correzione, promuovere un nuovo deployment.
3. Verificare: `https://myllo.tyave.com` risponde, login, apertura di un preventivo, totale uguale all'archivio,
   PDF, coda offline vuota o in attesa senza errori, nessun errore nel log runtime.
4. **Poi** correggere il codice con una PR di revert (`git revert -m 1 <merge-sha>`) e CI verde: `main` non resta
   diverso dalla produzione. Il revert non deve abbassare `DB_VERSION`.

Criteri per il rollback: perdita o alterazione di dati, totale diverso tra editor e PDF, login impossibile, invio
duplicato. Per difetti non bloccanti preferire la correzione in avanti. Il rollback non annulla variabili
d'ambiente, configurazione dei provider né migrazioni. Le funzioni `api/*` tornano indietro col deployment
(l'invio e-mail è idempotente: nessun duplicato).

### Cosa si vede dopo un ritorno alla 0.0.3.1 con il database già migrato

Nessun dato perso (provato: lettura, inserimenti senza `workspace_id` nell'impresa propria, numerazione, modifiche
che conservano i campi nuovi, cestino e sua pulizia anche con revisioni, registro invii). Ma:

| Effetto | Cosa fare |
| --- | --- |
| Un preventivo con `schemaVersion` 2 (IVA, acconto, voci facoltative…) è in **sola lettura**; un salvataggio vecchio è rifiutato dal database (`MY426`) e resta in coda | Tornare in avanti; non forzare |
| Il Titolare **non vede** quanto scritto dai collaboratori (la 0.0.3 filtra per autore) | Se ci sono collaboratori, preferire la correzione in avanti |
| Le modifiche in coda di un'impresa altrui (database locale separato) e le operazioni nuove (revisioni, link, listino, promemoria) restano ferme sul dispositivo | Partono al ritorno della 0.0.4 |
| **I link cliente `/c/...` già inviati smettono di funzionare**; niente foto dal server né cron di manutenzione | Avvisare i clienti interessati; tornare in avanti presto |
| Gli invii fatti dalla build vecchia non creano revisioni né cambiano lo stato del preventivo | Controllare gli stati dopo il ritorno |

Una scheda 0.0.3 rimasta aperta si comporta allo stesso modo sul server; in locale riceve `versionchange` e chiede
di ricaricare. La 0.0.4 contro un database **senza** 0004–0012 funziona per clienti, preventivi, impostazioni,
cestino e offline; le funzioni nuove risultano non disponibili e ciò che hanno accodato resta sul dispositivo
(dopo la migrazione, «Riprova»). Ordine di rilascio normale: migrazioni, poi web.

## 3. Database: roll-forward o down

Ogni migrazione segue [MIGRATION-RUNBOOK-004.md](MIGRATION-RUNBOOK-004.md). Un rollback web **non richiede** di
annullare le migrazioni: la 0.0.3.1 lavora sullo schema migrato.

- **Roll-forward** (regola): dopo che la funzione ha scritto dati, o se il down è `-- DISTRUTTIVO`, si corregge con
  una nuova migrazione provata su branch.
- **Down** (eccezione): solo nella finestra di verifica, con OK del proprietario, in ordine inverso
  (0020 → 0004), fermandosi al primo errore. Documenti, numeri, clienti e impostazioni restano identici.

| Down | Distruttivo | Si perde |
| --- | --- | --- |
| 0020 `change_status` | no | dall'app non si torna più a Bozza o Inviato né si passa da un esito all'altro; stati ed eventi già scritti restano |
| 0019 `quote_numbering` | sì | formato della numerazione scelto dalle imprese. **Rifiuta** se esiste già un codice che non è un numero semplice («2026/15»): da lì si va solo avanti |
| 0018 `notifications` | sì | dispositivi con le notifiche accese (ognuno le riaccende a mano), chi deve richiamare; attività e richiami restano |
| 0017 `client_notes` | sì | note su clienti, cantieri e preventivi (testi e attività); clienti, cantieri e preventivi restano uguali |
| 0016 `work_sites` | sì | cantieri (nome, indirizzo, note, stato); i preventivi restano uguali, `workSite.siteId` diventa un campo ignorato |
| 0015 `revision_pdf` | no | solo la RPC che collega il PDF inviato; chiavi già scritte e file restano |
| 0014 `client_pdf_style` | no | la pagina del cliente e il suo PDF tornano all'aspetto Myllo; la scelta dell'impresa resta salvata |
| 0013 `client_link_requirements` | sì | accordi sui dati accettati dalle imprese (chi, quando, quale testo) |
| 0012 `export_delete` | sì | coda dei file da cancellare (restano orfani nello storage), righe di registro «impresa eliminata» |
| 0011 `follow_up` | sì | promemoria «Ricordami di richiamare» |
| 0010 `quote_index` | no | solo colonne derivate, ricalcolate riapplicandola |
| 0009 `delivery_events` | sì | cronologia e motivi di consegna, contatori del limite di invio |
| 0008 `client_area_delivery` | sì | link cliente e **risposte dei clienti** (accettazioni, domande) |
| 0007 `catalog_templates` | sì | listino e modelli |
| 0006 `attachments` | sì | elenco degli allegati (i file restano nel bucket ma non si ritrovano) |
| 0005 `revisions_status` | sì | **revisioni inviate**, stati, eventi. **Rifiuta** se due imprese hanno già lo stesso numero di preventivo: fermarsi, non eseguire 0004 |
| 0004 `workspaces` | sì | imprese, collaboratori, inviti, audit; le righe dei collaboratori passano al Titolare |

## 4. Protezione dei dati

- **Branch di protezione** `pre-NNNN-AAAAMMGG` dalla produzione subito prima di ogni migrazione (o down),
  conservato almeno 14 giorni. Conteggi e hash prima e dopo (runbook).
- **PITR: solo 6 ore** (`history_retention_seconds = 21600`). Un errore scoperto il giorno dopo si recupera solo
  dal branch di protezione.
- Recuperare le **sole righe interessate** dal branch o dal PITR. Il ripristino dell'intera produzione perde le
  scritture successive: ultima risorsa, con OK del proprietario.
- IndexedDB: non cancellare mai database o coda come «rimedio»: contengono modifiche non sincronizzate. Le
  operazioni sconosciute vengono conservate (#101). Un futuro `DB_VERSION` 4 deve essere additivo.

## 5. Kill switch

| Cosa spegne | Come | Effetto | Nuovo deploy |
| --- | --- | --- | --- |
| Service worker | `MYLLO_SW_KILL=1` nella build e redeploy | `/sw.js` si disinstalla e svuota le cache; bozze aperte intatte | sì (build, non Instant Rollback) |
| Link nelle email | togliere `MYLLO_CLIENT_LINKS` | le email non includono il link; i link già creati **restano attivi** | sì |
| Area cliente | togliere `PUBLIC_DATABASE_URL` o `PUBLIC_IP_HMAC_SECRET` | `/api/public-quote` risponde 503 `not_configured` | sì |
| Un singolo link | `UPDATE public.quote_shares SET revoked_at = now() WHERE id = …;` (nell'app non c'è ancora il comando) | quel link non si apre più | no |
| Inviti | `UPDATE public.myllo_flags SET enabled = false WHERE name = 'invites';` | niente nuovi inviti né accettazioni; i membri restano | no |
| Foto sul server | togliere una tra `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_ENDPOINT_URL_S3`, `AWS_REGION`, `ATTACHMENTS_BUCKET` | `/api/attachments` risponde 503; le foto restano sul dispositivo e partono al ripristino | sì |
| Notifiche sul dispositivo | disattivare lo schedule `notifications` in Vercel (Observability, Schedules) oppure togliere `PUSH_PRIVATE_KEY` | nessun avviso parte; i dispositivi restano iscritti | no con lo schedule, sì con la variabile |
| Manutenzione notturna | togliere `CRON_SECRET` o `MAINTENANCE_DATABASE_URL` | il cron risponde `not_configured` | sì |

## 6. App native (Capacitor) e pipeline

Le build iOS/Android non tornano indietro con Vercel: serve una nuova build (con `DB_VERSION` non inferiore) e un
nuovo invio agli store; la procedura non è automatizzata. Se un controllo CI blocca un rilascio urgente, non
aggirarlo: correggere o fare revert. L'audit `npm audit --audit-level=high --omit=dev` resta bloccante
(vedi [CI-CD.md](CI-CD.md)).

## Fonti

Vercel, [Instant Rollback](https://vercel.com/docs/instant-rollback); MDN,
[IDBFactory.open e VersionError](https://developer.mozilla.org/en-US/docs/Web/API/IDBFactory/open); Neon,
[Backup & restore](https://neon.com/docs/introduction/branch-restore).
