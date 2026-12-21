# Collaudo e rilascio autenticazione · Myllo 0.0.2

Issue di riferimento: [#19 Collaudare e monitorare la release](https://github.com/gabrielevaudano98/The-Myllo/issues/19). Bloccare il rilascio su produzione finché un controllo critico fallisce.

## Contesto

Lo stato iniziale del 18 dicembre 2026 è superato e non va più usato come riferimento.

- Il commit Vercel `6097ce00d7a39fd7839f972ae871cbe135883a48` risultava in success a quella data. Resta solo come riferimento storico.
- I flussi di login, registrazione, codice email, magic link e Google sono stati provati nel corso della 0.0.2, con esiti per caso nella matrice e sintesi in "Esito corrente".
- La issue #3 è chiusa dal 21 dicembre 2026.

## Preparazione sicura

1. Usare branch preview stabile e account sintetici dedicati. Mai registrare password o codici in screenshot, issue, console o report.
2. Creare due account e due clienti di prova con identificativi innocui e distinti. Annotare quale account possiede ciascun cliente.
3. Per il recupero, verificare solo una casella controllata dal team. Per le email social, usare account di test registrati da chi esegue il collaudo.
4. Prima di rendere obbligatoria la verifica, controllare gli account esistenti. Preparare una procedura di verifica progressiva o supporto per gli account legittimi non verificati.
5. Includere dominio produzione, preview stabile e callback di ciascun provider nelle origini autorizzate. Non abilitare wildcard o redirect arbitrari.

### Login nelle preview Vercel

1. Neon Auth accetta solo le origini elencate tra i trusted origins e non ammette wildcard limitati al progetto. Il pattern con `*` come primo label è troppo largo e vietato. Senza l'elenco, la preview mostra "Non riesco a verificare la sessione".
2. Procedura per ogni nuovo branch: in Neon (progetto the-myllo, branch main, Auth > domini fidati) aggiungere l'indirizzo esatto `https://the-myllo-git-<branch-con-trattini>-tyave-organization.vercel.app`, dove le "/" del nome branch diventano "-".
3. Aprire la preview da quell'indirizzo, non dall'URL casuale del singolo deploy, che non è autorizzato.
4. Il 21/12/2026 sono stati aggiunti gli indirizzi dei branch `claude/project-thread-jz149u`, `claude/project-thread-tga2oi` e `claude/project-thread-syx142`.
5. Rimuovere gli indirizzi dei branch chiusi.

## Matrice funzionale

| ID | Flusso | Procedura | Esito atteso | Priorità | Esito | Prova |
|---|---|---|---|---|---|---|
| A01 | Primo caricamento | Aprire login in finestra privata e con sessione esistente | Mostra il form solo dopo aver risolto lo stato sessione. Spinner sempre concluso con successo o messaggio | P0 | OK automatico | `tests/browser/auth.spec.ts`, `sync-resume.spec.ts` |
| A02 | Login riuscito | Credenziali valide, submit singolo | Si apre l'archivio dell'account corretto. Un solo submit, nessun refresh manuale | P0 | OK reale | Gabriele in produzione 21/12; `auth.spec` |
| A03 | Login errato | Password errata, email non presente, rete interrotta durante l'invio | Messaggio chiaro e uniforme. Nessun caricamento bloccato né rivelazione dell'esistenza dell'email | P0 | OK reale | Password errata in produzione da telefono 21/12. Dopo la PR 194 il messaggio era quello di rete, perché l'SDK lancia i rifiuti del servizio: corretto in `src/integrations/neon/answers.ts` e coperto da `auth-service-errors.spec.ts` con l'SDK vero; risposta 401 uniforme per email esistente e inesistente su branch Neon isolato. Rete interrotta: Non provato |
| A04 | Regressione segnalata | Ripetere la sequenza della issue #3 con account di test preesistente | Successo entra in Myllo. Errore mantiene il form. Log diagnostico privo di email, password e token | P0 | OK reale | Issue #3 chiusa 21/12 |
| A05 | Registrazione valida | Nuova email controllata, password conforme | Conferma inviata, stato “Controlla la tua posta”, nessun archivio finché la verifica è richiesta | P0 | OK reale | UI automatica; registrazione e OTP reali su due account sintetici 19/12 (#6) |
| A06 | Codice email | Incollare codice valido, errato, scaduto, riutilizzato; richiedere reinvio | Validità e scadenza applicate da Neon. Codice errato spiegato, reinvio limitato, accesso al prossimo passo chiaro | P0 | OK reale | Codice corretto una volta, riuso con `INVALID_OTP`, scaduto con `OTP_EXPIRED` (19/12, #6). Branch isolato 21/12: 3 errori poi `TOO_MANY_ATTEMPTS` e codice annullato; validità 300 s |
| A07 | Account esistente non verificato | Provare account preesistente prima e dopo verifica assistita | Nessuna perdita di dati. Istruzioni di verifica o recupero, poi accesso agli stessi clienti | P0 | OK reale | Tutti e 5 gli account di produzione risultano verificati al 21/12; nessun account storico non verificato. Login non verificato va alla schermata codice (`auth.spec`). Verifica assistita su account preesistente: Non provato |
| A08 | Magic link | Richiedere, aprire valido, scaduto e già utilizzato. Provare altro dispositivo | Link monouso, scadenza gestita, callback sul dominio consentito. Esito alternativo se browser diverso | P1 | OK reale | Gabriele 21/12: link valido, usato, scaduto, altro dispositivo |
| A09 | Recupero password | Richiedere account esistente e inesistente, aprire link, cambiare password | Risposta UI uniforme. Token monouso, rientro sicuro, password precedente rifiutata. Avviso senza dettagli sensibili | P0 | OK reale | Branch isolato 21/12 e produzione 19/12: token monouso, password precedente rifiutata, due sessioni precedenti revocate, risposta uniforme, link valido 3600 s. Email di avviso cambio password: solo test automatici (`tests/auth-notice.test.mjs`), da provare dopo il deploy |
| A10 | OAuth Google | Primo accesso, accesso ripetuto, annulla consenso, ritorno da callback | Pulsante presente solo con credenziali di produzione proprie. Un solo profilo. Rientro all'archivio esistente | P0 | OK reale | Gabriele 21/12: login e rientro con Google sullo stesso archivio. Consenso annullato: solo test automatici |
| A11 | OAuth Apple | Relay email privato, nome omesso al secondo accesso, annulla consenso | Stesso profilo dopo accessi ripetuti. Callback precisa. Messaggio utile dopo annullamento | P1 | Fuori ambito | Spostato in milestone Later dal titolare (#12, #13, #15) |
| A12 | OAuth Microsoft | Account personale, account organizzativo, consenso rifiutato, tenant non ammesso | Tipi account coerenti con tenant scelto in Neon. Nessuna sessione parziale | P1 | Fuori ambito | Spostato in milestone Later dal titolare (#12, #13, #15) |
| A13 | Account social/email | Email coincidente, email non verificata o relay Apple. Tentare collegamento e scollegamento | Nessun collegamento per sola corrispondenza email. Richiesta di prova di possesso e autenticazione recente | P0 | OK reale | Collegamento e ultimo metodo non rimovibile, 21/12 (#14) |
| A14 | Secondo fattore | Enroll, codice corretto/errato, recupero, disattivazione | Attivazione volontaria solo se Neon protegge server e API. Backup code monouso. Recovery verificato | P1 | Fuori ambito | Spostato in milestone Later dal titolare (#12, #13, #15) |
| A15 | Scadenza sessione | Scadere token su archivio, PDF e invio email | Rinnovo sicuro o login richiesto. Salvataggio locale mantenuto, nessun dato esposto | P0 | OK automatico | `tests/browser/session-return.spec.ts`, `sync-resume.spec.ts` |
| A16 | Due account | Alternare Account A/B, ricaricare e aprire URL di ritorno | Solo i rispettivi clienti e preventivi visibili. Cache locale e impostazioni isolate | P0 | OK reale | Isolamento di sessione su branch isolato 21/12; isolamento archivio in `session-return.spec.ts`; prova RLS e Data API con JWT reali 21/12 (#32) |
| A17 | Errori e abuso | Offline, timeout, 429, 5xx, origine non ammessa, provider spento | Ogni spinner si chiude. Retry controllato, nessun bypass né loop. Riferimento tecnico anonimo | P0 | OK reale | Test automatici più codici reali `INVALID_ORIGIN`, `INVALID_CALLBACK_URL`, `INVALID_REDIRECT_URL` |
| A18 | UX e accessibilità | 320 px, zoom 200%, tastiera, screen reader, tema scuro | Focus visibile, label associate, errori annunciati, testo breve, nessun contenuto tagliato | P1 | Parziale | Automatici (`tests/browser/auth-accessibility.spec.ts`): axe, contrasto, tastiera, 320 px, zoom 200%. Screen reader reale e tastiera di dispositivo: Non provato |
| A19 | Browser supportati | Edge/Chrome desktop, Safari iOS, Chrome Android | Login, callback e ritorno app stabili. Test reale mobile per passkey e Apple, se inclusi | P1 | Parziale | Edge desktop e telefono usati da Gabriele 21/12 (browser del telefono non registrato). Safari iOS e Chrome Android: Non provato |
| A20 | Limiti tentativi | Ripetere password, reset, OTP e reinvio entro limiti consentiti | Controllo server-side. Attesa comunicata. Nessun lockout permanente in test | P1 | OK reale | Branch isolato: login 10 richieste poi 429; reset 6 poi 429; sblocco dopo circa 10 s e 60 s |

## Contratto di diagnosi per il bug #3

Registrare nel browser/server solo eventi e codici, mai contenuti:

1. click submit e stato loading;
2. risultato di `signInWithPassword`, codice errore normalizzato e durata;
3. evento sessione ricevuto e user ID pseudonimizzato;
4. stato iniziale di sessione risolto nel provider;
5. fase di caricamento Neon e conclusione;
6. screen finale e, in caso di errore, riferimento diagnostico.

Un login si considera completato solo quando lo stato sessione e l'archivio sono pronti, non quando il provider restituisce soltanto un token. Definire un timeout visibile per fase e lasciare accessibile “Riprova” senza cancellare email o password. Non registrare mai password, codici OTP, reset URL, access token, refresh token o email in chiaro.

## Gate per i provider e la sicurezza

- Google condiviso non passa il gate produzione. Registrare un'app Google dedicata, verificare schermata consenso, origini e callback esatte da Neon, poi usare Client ID e Secret propri.
- Per Apple raccogliere Services ID, Team ID, Key ID e chiave privata dal titolare Apple Developer. Registrare dominio e callback indicata dalla configurazione Neon.
- Per Microsoft raccogliere Client ID e Secret dal titolare Entra. Concordare in anticipo account personali, organizzativi o entrambi, poi impostare tenant coerente.
- Credenziali social entrano nei soli campi OAuth gestiti da Neon. Mai frontend, variabili `VITE_*`, repository, screenshot o issue. Usare la procedura di rotazione provider e un proprietario responsabile.
- Magic Link va abilitato in Neon e provato con callback esatte. Evitare che la pagina login trasformi un accesso in registrazione inattesa.
- Email OTP e reset necessitano di mittente autenticato, modello e callback di produzione. Verificare che Resend sia configurato nel provider email di Neon o nel punto di integrazione supportato. La chiave applicativa che invia preventivi non va esposta o riutilizzata client-side.
- MFA TOTP e Passkey sono gate separati. Confermare le capacità effettive del Managed Better Auth usato da Neon. Non offrire un interruttore puramente grafico e non indebolire le sessioni se manca il supporto nativo.
- Dopo cambio password o credenziali, verificare la revoca sessioni con una seconda sessione indipendente.

## Criteri di rilascio

- Tutti i casi P0 passano nella preview candidata con esito registrato. Nessuna issue P0 aperta.
- Google dispone di credenziali proprie (confermato in Neon il 21/12/2026: provider `standard`, client dedicato). Apple/Microsoft sono visibili solo quando configurati e collaudati.
- Verifica email e magic link sono provati con caselle controllate. Esiste un piano per utenti storici non verificati.
- MFA non viene dichiarata disponibile finché non è stata verificata lato provider e API.
- Confermati recupero account, rollback provider, callback e isolamento tra due account.
- Build Vercel Ready e nessun errore browser/runtime nei flussi critici. Il solo stato Ready non sostituisce i casi funzionali.
- Collaudo da due persone quando si modifica autenticazione di produzione. Conservare log anonimizzati e risultati, mai segreti.

## Procedura di rollback

1. Interrompere il rilascio se il login o il reset fallisce per gli utenti esistenti. Non intervenire sul database dei clienti.
2. Disattivare solo il provider OAuth appena introdotto, mantenendo email/password secondo il piano supportato da Neon.
3. Ripristinare il precedente deploy Vercel per l'interfaccia. Controllare che callback e redirect non puntino a un preview eliminato.
4. Se si cambia la verifica obbligatoria, il rollback richiede attenzione: disabilitare il requisito senza cancellare utenti, password, token o registrazioni di verifica. Prima verificare che esista il percorso di recupero per gli account creati durante il periodo.
5. Verificare login su due account di test, recupero password e accesso ai preventivi. Riabilitare una funzione solo dopo il test.
6. Rotazione/revoca credenziali presso Google, Apple, Microsoft e Neon se una chiave è esposta. Aggiornare Neon, verificare il login, poi revocare la chiave precedente.

## Limiti noti

- Neon: la risposta di registrazione per un'email già usata differisce (campo `role` e tempo di risposta). La UI non lo mostra. Il servizio gestito non è configurabile su questo punto.
- Reset password: la richiesta accetta un `Origin` non attendibile se `redirectTo` è autorizzato. Non sono coinvolti sessione o cookie.
- Gli accessi falliti non compaiono nell'export log di Neon (0 record osservati). Il monitoraggio usa quindi gli eventi `auth.phase` nei log Vercel, vedi `RUNBOOK-OBSERVABILITY.md`.
- L'email di avviso del cambio password parte dal browser.

## Disattivazione per metodo

| Metodo | Come disattivare |
|---|---|
| Google | Rimuovere `google` da `VITE_AUTH_SOCIAL_PROVIDERS` su Vercel e rifare il deploy (nasconde il pulsante). Poi disattivare il provider in Neon |
| Magic link | Impostare `VITE_AUTH_MAGIC_LINK=false` e rifare il deploy. Poi disattivare il plugin in Neon |
| Webhook email di autenticazione | Disattivare il webhook Neon: la consegna torna a SMTP Resend |
| Avviso cambio password | Ripristinare `api/auth-notice.js` e l'avviso in `api/auth-email.js` |
| Telemetria | Vedi `RUNBOOK-OBSERVABILITY.md` |
| Intera release | Vercel Instant Rollback, vedi `docs/ROLLBACK.md` |

Dopo ogni passo, provare il login con email e uno con Google.

## Esito corrente

**Aggiornato al 21 dicembre 2026.** I casi P0 hanno evidenza registrata nella matrice, automatica, reale o entrambe. Lacune residue dichiarate:

- A18: screen reader reale non provato. Il resto dell'accessibilità è coperto da test automatici.
- A19: browser per dispositivo non registrati separatamente (Safari iOS, Chrome Android).
- Email di avviso del cambio password in produzione: non provata, solo test automatici.
- Dentro casi P0 restano non provati: rete interrotta (A03) e verifica assistita di un account preesistente (A07).
