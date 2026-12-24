# Myllo 0.0.4 - Note di rilascio

**Stato: bozza, non ancora rilasciata** (24 dicembre 2026). La versione dell'app è la 0.0.4. In produzione: migrazioni 0004–0016 applicate, foto sul server accese, inviti accesi (provati con due account il 23/12), pagina cliente di sola lettura accesa per prove interne. Le altre funzioni si accendono dopo le attività del proprietario elencate in fondo. Stato dei controlli: [RELEASE-004-GATE.md](RELEASE-004-GATE.md).

Chi lavora da solo non trova passaggi in più: le funzioni per più persone stanno in una pagina a parte.

## Cosa c'è di nuovo

### Prezzi, IVA e acconto
- Per ogni preventivo scegli: IVA esclusa da aggiungere (come prima), IVA applicata con l'aliquota che decidi tu, oppure regime forfettario con la sua dicitura. Myllo non propone l'aliquota.
- Sconto in euro o in percentuale, arrotondamento, validità, acconto e saldo calcolati al centesimo.
- Le voci facoltative restano fuori dal totale e sono mostrate a parte.
- I preventivi già fatti restano identici.

### Stato del preventivo e revisioni
- Ogni preventivo è Bozza, Inviato, Accettato o Rifiutato; «Scaduto» compare da solo a validità passata. Puoi toglierlo dalla lista senza cancellarlo.
- Ogni invio resta registrato come revisione: se poi modifichi, il cliente continua a risultare destinatario di quello che gli hai mandato e il nuovo invio diventa la revisione 2.
- Il PDF che parte (email, WhatsApp, scaricato) viene conservato sul server, anche se lo mandi senza rete: «Apri PDF» su una revisione mostra quel file. Per le revisioni più vecchie il PDF viene ricostruito dai dati inviati, e lo dice.

### Mandarlo al cliente
- Tre pulsanti: **WhatsApp**, **Copia link**, **Email**.
- Il link apre una pagina di sola lettura, leggibile sul telefono e senza registrazione: il cliente legge il preventivo, scarica il PDF e risponde all'impresa con WhatsApp, telefono o email. Per ora la pagina è accesa solo per prove interne. Per creare il link servono il profilo completo, l'accordo sui dati accettato dal Titolare e la scelta fra privato e azienda; per i privati il PDF contiene il diritto di recesso. L'accettazione online arriverà con la 1.0.0.
- Dalla pagina il cliente può scaricare il PDF: non contiene il suo indirizzo, il luogo dei lavori né le foto, e i tuoi testi non vengono tradotti.
- «Aspetto del PDF» nelle Impostazioni: sei template pronti (Classico, Moderno, Minimalista, Alternativo, Elegante, Tecnico), ognuno con il suo colore e il suo carattere, da usare così o da cambiare; anche la grandezza del logo si sceglie. La prima pagina si vede in anteprima. Lo stesso aspetto vale per la pagina del cliente. Chi non sceglie nulla continua ad avere il PDF di prima.
- Le email partono con il nome della tua impresa e le risposte arrivano a te. Vedi se l'email è stata consegnata o no, e puoi correggere l'indirizzo e reinviare.

### I miei prezzi e modelli
- La prima volta spunti le lavorazioni che fai e correggi i prezzi in un'unica schermata. Nelle stanze trovi solo il tuo elenco, e una stanza nuova parte dal tuo prezzo della tinteggiatura.
- Salvi una voce dalla riga e la ritrovi mentre scrivi. Unità: m², metro, ora, pezzo, a corpo. Puoi importare ed esportare il listino in CSV (anche da Excel italiano).
- Duplica un preventivo o una stanza; salva un preventivo come modello. I dati del cliente non vengono copiati.
- In fondo a «I miei prezzi» c'è l'elenco dei modelli: il Titolare li rinomina o li elimina. Se non ne hai ancora, ci sono quattro modelli pronti per mestiere (imbianchino interni, esterni e facciate, cartongesso, decorazioni) con prezzi indicativi.

### Impostazioni più semplici
- Le impostazioni si aprono con un indice: La tua impresa, Preventivi, Account e app. Ogni voce dice cosa è impostato ora e apre una pagina con un solo argomento.
- C'è la ricerca: scrivi «logo», «acconto» o «cestino» e arrivi al punto giusto.
- «Moduli riutilizzabili» ora si chiama «Testi pronti».

### Collaboratori
- La pagina è sempre in Impostazioni, anche per chi lavora da solo: persone, inviti in attesa e cosa può fare ogni ruolo.
- Un Collaboratore vede i dati dell'impresa ma non li può cambiare. Prima l'app gli mostrava «Salvato» per una modifica che il server rifiutava.
- Inviti con un link monouso. Due ruoli: Titolare e Collaboratore. «Togli accesso» chiude l'accesso e rimuove i dati dell'impresa dal suo dispositivo alla prossima connessione.
- Se un Collaboratore modifica qualcosa che solo il Titolare può cambiare, la modifica non resta bloccata in coda: Myllo avvisa che non è stata salvata e sincronizza il resto.

### Foto del sopralluogo
- Le foto si possono conservare sul server, non solo sul telefono, con stato di caricamento, didascalia e scelta «Visibile al cliente» o «Solo per te».

### Home «Da fare»
- «Ricordami di richiamare tra 3 o 7 giorni», con «Rimanda», «Fatto» e file per il calendario.
- Scadenze vicine, email non consegnate e tre numeri: in attesa di risposta, accettati negli ultimi 30 giorni, da richiamare oggi.

### Luogo dei lavori
- Indirizzo del cantiere e note pratiche dentro il preventivo, «Luogo dei lavori» nel PDF, «Apri in Mappe».

### Cantieri
- Ogni cliente può avere più cantieri, con indirizzo e note, e un cantiere concluso si archivia. Dalla scheda cliente vedi i suoi cantieri e i preventivi collegati; nel preventivo scegli il cantiere. Gli indirizzi dei preventivi esistenti sono già diventati cantieri, senza cambiare i preventivi.

### Andamento
- Dalla Home, «Vedi andamento»: preventivi inviati e accettati per periodo, conversione e importi (non è il fatturato). Lo vede solo il Titolare.

### Prima e dopo
- Segni le foto come «Prima» o «Dopo», le confronti in una galleria e, se vuoi, aggiungi la pagina «Prima e dopo» al PDF con le sole foto visibili al cliente.

### Portare dentro e fuori i dati
- Importi i clienti da CSV con anteprima, errori riga per riga e controllo dei doppioni. Sui telefoni che lo consentono (di solito Android) c'è anche «Scegli dalla rubrica».
- In «I tuoi dati» esporti clienti, riepilogo preventivi (CSV) e tutto (JSON); puoi chiudere l'account.

### App installabile
- Si installa sul telefono e si apre anche senza rete. Gli aggiornamenti aspettano che tu abbia salvato.
- PDF e pagina cliente in inglese hanno le etichette di IVA, acconto, validità e totale corrette.

## Cosa non c'è ancora

- Le domande del cliente ti arrivano su WhatsApp, telefono o email e nell'app le vedi nel riepilogo del preventivo; non c'è un avviso automatico delle risposte.
- Accettare o rifiutare il preventivo dalla pagina cliente: arriva con la 1.0.0, insieme ai testi approvati dall'avvocato.
- La cancellazione automatica dei file eliminati dal server parte solo con `CRON_SECRET` e `MAINTENANCE_DATABASE_URL` impostate; non è ancora stata verificata in produzione ([RETENTION.md](RETENTION.md) §3).
- Rimandato: passkey (#184, alla 0.0.5), sola lettura, notifiche push, traduzione dell'interfaccia, prova di carico.

## Sezione tecnica

### Migrazioni

| N. | Contenuto | Produzione |
| --- | --- | --- |
| 0004 | imprese, membri, inviti, `workspace_id` e nuove policy | applicata il 22/12 |
| 0005 | numerazione per impresa, stato, revisioni immutabili | applicata il 22/12 |
| 0006 | allegati | applicata il 22/12 |
| 0007 | listino e modelli | applicata il 22/12 |
| 0008 | area cliente, ruolo `myllo_public`; revoca `USAGE` su `public` da PUBLIC | applicata il 22/12 |
| 0009 | eventi di consegna e limite invii | applicata il 22/12 |
| 0010 | indice dei preventivi | applicata il 22/12 |
| 0011 | promemoria di richiamo | applicata il 22/12 |
| 0012 | export e chiusura account; pulizia giornaliera dei file eliminati | applicata il 22/12 |
| 0013 | accordo sui dati del Titolare e condizioni per creare un link del cliente | applicata |
| 0014 | aspetto del PDF anche sulla pagina del cliente | applicata il 24/12 |
| 0015 | PDF davvero inviato collegato alla revisione (RPC `myllo_attach_revision_pdf`) | applicata il 24/12 |
| 0016 | cantieri (`work_sites`), ricavati anche dagli indirizzi dei preventivi esistenti | applicata il 24/12 |

Procedura: [MIGRATION-RUNBOOK-004.md](MIGRATION-RUNBOOK-004.md), una alla volta, con branch di protezione. Ordine: migrazioni, poi web.

### Interruttori e kill switch

| Cosa | Acceso da | Spento da |
| --- | --- | --- |
| Inviti (acceso in produzione, 23/12) | `UPDATE public.myllo_flags SET enabled = true … WHERE name = 'invites';` | `enabled = false` |
| Link nelle email | `MYLLO_CLIENT_LINKS=1` | variabile assente |
| Pagina cliente (accesa per prove interne) | `PUBLIC_DATABASE_URL` e `PUBLIC_IP_HMAC_SECRET` | variabili assenti (503) |
| Foto sul server (accese) | le cinque variabili di storage | una assente (503, le foto restano sul telefono) |
| Manutenzione notturna | `CRON_SECRET` e `MAINTENANCE_DATABASE_URL` | una assente |
| Service worker | attivo di default | build con `MYLLO_SW_KILL=1` |

Dettagli e rollback: [ROLLBACK.md](ROLLBACK.md).

### Variabili d'ambiente nuove

`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_ENDPOINT_URL_S3`, `AWS_REGION`, `ATTACHMENTS_BUCKET`, `PUBLIC_DATABASE_URL`, `PUBLIC_IP_HMAC_SECRET`, `MAINTENANCE_DATABASE_URL`, `CRON_SECRET`, `MYLLO_CLIENT_LINKS`, `PUBLIC_APP_URL` (facoltativa, predefinita `https://myllo.tyave.com`), `MYLLO_SW_KILL` (solo build).

## Cosa serve dal proprietario prima di attivare

1. **Testi**: informativa privacy (pagina cliente e «I tuoi dati»), DPA, durata di conservazione, diciture IVA e forfettario (consulente e commercialista).
2. **Neon**: prova su branch con Data API, OK a ogni migrazione, bucket privato con CORS, ruoli `myllo_public` e `myllo_maintenance`, origini CORS del Data API, snapshot e piano. Dopo la 0008 controllare che il webhook email funzioni ancora.
3. **Vercel**: piano (Hobby è per uso non commerciale), variabili, regola di rate limit su `/api/public-quote`.
4. **Resend**: mittente, tracciamento disattivato, eventi webhook.
5. **Ordine**: le variabili della pagina cliente vanno impostate **prima** della 0008, perché dopo la migrazione l'app propone subito i link.
6. **Prove**: Android, iPhone, ripristino di un backup (i due account sono stati provati il 23/12).
