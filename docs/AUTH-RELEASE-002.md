# Collaudo e rilascio autenticazione · Myllo 0.0.2

Issue di riferimento: [#19 Collaudare e monitorare la release](https://github.com/gabrielevaudano98/The-Myllo/issues/19). Bloccare il rilascio su produzione finché un controllo critico fallisce.

## Stato iniziale verificato

- `package.json` espone `dev`, `build`, `preview`. Al momento della stesura non sono definiti script `test`, `lint` o test end-to-end.
- La configurazione Neon letta il 18 dicembre 2026 aveva email e password attivi, registrazione abilitata, verifica email disattivata, magic link disattivato e Google con credenziali condivise. Google condiviso consente la valutazione pre-produzione, non il rilascio al pubblico.
- La build Vercel sul commit `6097ce00d7a39fd7839f972ae871cbe135883a48` risultava success. Non c'erano workflow GitHub associati al commit.
- Queste verifiche precedono i cambi richiesti per 0.0.2. Non costituiscono un esito del collaudo delle nuove schermate o dei provider da configurare.
- La segnalazione P0 #3 descrive un login che può terminare senza lasciare il form né mostrare un esito. Riprodurla e acquisire un esito osservabile prima di chiuderla.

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

| ID | Flusso | Procedura | Esito atteso | Priorità |
|---|---|---|---|---|
| A01 | Primo caricamento | Aprire login in finestra privata e con sessione esistente | Mostra il form solo dopo aver risolto lo stato sessione. Spinner sempre concluso con successo o messaggio | P0 |
| A02 | Login riuscito | Credenziali valide, submit singolo | Si apre l'archivio dell'account corretto. Un solo submit, nessun refresh manuale | P0 |
| A03 | Login errato | Password errata, email non presente, rete interrotta durante l'invio | Messaggio chiaro e uniforme. Nessun caricamento bloccato né rivelazione dell'esistenza dell'email | P0 |
| A04 | Regressione segnalata | Ripetere la sequenza della issue #3 con account di test preesistente | Successo entra in Myllo. Errore mantiene il form. Log diagnostico privo di email, password e token | P0 |
| A05 | Registrazione valida | Nuova email controllata, password conforme | Conferma inviata, stato “Controlla la tua posta”, nessun archivio finché la verifica è richiesta | P0 |
| A06 | Codice email | Incollare codice valido, errato, scaduto, riutilizzato; richiedere reinvio | Validità e scadenza applicate da Neon. Codice errato spiegato, reinvio limitato, accesso al prossimo passo chiaro | P0 |
| A07 | Account esistente non verificato | Provare account preesistente prima e dopo verifica assistita | Nessuna perdita di dati. Istruzioni di verifica o recupero, poi accesso agli stessi clienti | P0 |
| A08 | Magic link | Richiedere, aprire valido, scaduto e già utilizzato. Provare altro dispositivo | Link monouso, scadenza gestita, callback sul dominio consentito. Esito alternativo se browser diverso | P1 |
| A09 | Recupero password | Richiedere account esistente e inesistente, aprire link, cambiare password | Risposta UI uniforme. Token monouso, rientro sicuro, password precedente rifiutata. Avviso senza dettagli sensibili | P0 |
| A10 | OAuth Google | Primo accesso, accesso ripetuto, annulla consenso, ritorno da callback | Pulsante presente solo con credenziali di produzione proprie. Un solo profilo. Rientro all'archivio esistente | P0 |
| A11 | OAuth Apple | Relay email privato, nome omesso al secondo accesso, annulla consenso | Stesso profilo dopo accessi ripetuti. Callback precisa. Messaggio utile dopo annullamento | P1 |
| A12 | OAuth Microsoft | Account personale, account organizzativo, consenso rifiutato, tenant non ammesso | Tipi account coerenti con tenant scelto in Neon. Nessuna sessione parziale | P1 |
| A13 | Account social/email | Email coincidente, email non verificata o relay Apple. Tentare collegamento e scollegamento | Nessun collegamento per sola corrispondenza email. Richiesta di prova di possesso e autenticazione recente | P0 |
| A14 | Secondo fattore | Enroll, codice corretto/errato, recupero, disattivazione | Attivazione volontaria solo se Neon protegge server e API. Backup code monouso. Recovery verificato | P1 |
| A15 | Scadenza sessione | Scadere token su archivio, PDF e invio email | Rinnovo sicuro o login richiesto. Salvataggio locale mantenuto, nessun dato esposto | P0 |
| A16 | Due account | Alternare Account A/B, ricaricare e aprire URL di ritorno | Solo i rispettivi clienti e preventivi visibili. Cache locale e impostazioni isolate | P0 |
| A17 | Errori e abuso | Offline, timeout, 429, 5xx, origine non ammessa, provider spento | Ogni spinner si chiude. Retry controllato, nessun bypass né loop. Riferimento tecnico anonimo | P0 |
| A18 | UX e accessibilità | 320 px, zoom 200%, tastiera, screen reader, tema scuro | Focus visibile, label associate, errori annunciati, testo breve, nessun contenuto tagliato | P1 |
| A19 | Browser supportati | Edge/Chrome desktop, Safari iOS, Chrome Android | Login, callback e ritorno app stabili. Test reale mobile per passkey e Apple, se inclusi | P1 |
| A20 | Limiti tentativi | Ripetere password, reset, OTP e reinvio entro limiti consentiti | Controllo server-side. Attesa comunicata. Nessun lockout permanente in test | P1 |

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
- Google dispone di credenziali proprie. Apple/Microsoft sono visibili solo quando configurati e collaudati.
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

## Esito corrente

**Non collaudato end-to-end.** In questa fase è stato eseguito un controllo statico non distruttivo della configurazione e dei file GitHub. La CI restituisce Vercel success sul commit iniziale citato sopra, mentre non sono presenti GitHub workflow; `package.json` non definisce suite test. Non è stato eseguito un login, creato un account, inviato un'email o modificato un provider. Aggiornare questo esito solo allegando evidenze ottenute nella preview candidata, dopo le implementazioni di 0.0.2.
