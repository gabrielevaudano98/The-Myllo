# Myllo 0.0.3 — Incremento PDF, prestazioni e robustezza

Questo incremento non chiude l'intera milestone. Nessuna modifica a Neon, Resend, OAuth, dominio o dati reali.

## Documento, consegna e accessibilità

- PDF A4 con Work Sans incorporato, intestazioni e piè di pagina ricalibrati, numerazione pagine e separazione della visualizzazione dagli elementi di consegna. L'impaginazione misura e divide il testo lungo; importi, quantità e unità seguono il locale.
- Opzioni e anteprima utilizzano i token Myllo, gestiscono tastiera e ritorno del focus, pulsanti espliciti per aprire/scaricare e destinatario visibile. Il browser gestisce la stampa.
- L'invio della nuova UI verifica destinatario e numero visualizzati contro i dati autorizzati del server; il server usa sempre il destinatario autorevole. Un 409 richiede sincronizzazione e nuova anteprima. I client precedenti possono omettere questi campi durante la transizione. Accettazione da Resend non equivale a consegna: record di invio, idempotenza e test reali rimangono da fare.
- Il generatore PDF viene importato dinamicamente; il precaricamento parte dall'editor quando la connessione lo consente. Dopo la preparazione si può esportare in italiano offline nella sessione corrente. Primo caricamento offline e traduzione remota non sono garantiti.

## Modello del documento (#46)

- Struttura: intestazione con dati azienda (nome, indirizzo, P.IVA/C.F., contatti, sito) e titolo «Preventivo» in serif con numero e data; blocco cliente e totale netto in evidenza; oggetto; descrizione dei lavori (moduli); dettaglio economico con una sezione per ambiente (interni) o un elenco unico, colonne Descrizione / Quantità / U.M. / Prezzo unitario / Importo allineate a destra; riepilogo (totale imponibile, sconto, totale netto); pagamento, note, condizioni; accettazione con data e firma del cliente.
- Ogni pagina: intestazione ripetuta dalla seconda (azienda, numero, data), intestazione della tabella ripetuta, «Pagina x di y» e riferimento al preventivo nel piè di pagina; contatti e QR solo con l'opzione attiva. Le righe non si spezzano tra pagine; il riepilogo, se va a capo, ha il suo titolo «Riepilogo».
- Stampa: inchiostro petrolio quasi nero, petrolio solo per filetti e totale, nessuno sfondo nelle tabelle (solo un avorio leggero dietro il totale in testa): leggibile in bianco e nero.
- IVA: il modello dati non contiene un'aliquota. Sotto il totale compare «Importi IVA esclusa» (tradotto) se condizioni e note non parlano già di IVA; la validità dell'offerta va scritta nelle condizioni o nella nota a piè (non c'è un campo dedicato).
- Coerenza con l'editor: righe, quantità (anche 1,25 h), importi e totali vengono da `src/domain/quote.ts` e `roomLines.ts`; `tests/pdf-totals.test.mjs` rilegge il testo del PDF e lo confronta con quelle funzioni. `tests/pdf-golden.test.mjs` copre documenti da 1, 5 e 20 pagine in italiano, inglese, tedesco e polacco, profilo vuoto e assenza di tag HTML. Il vecchio `components/QuotePreview.tsx`, non più usato e con totali propri, è stato rimosso.
- Anteprima: Dialog largo condiviso (`size="wide"`, schermo intero sotto 600 px) con «Scarica PDF» primaria, «Invia email», «Condividi» (se il dispositivo lo supporta) e «Stampa» (apre il PDF in una nuova scheda); stato di preparazione con Skeleton, errore con «Riprova», collegamento «apri il PDF in una nuova scheda» quando il visualizzatore integrato non mostra il file.

## Tipografia e performance

Font originali Work Sans 2.012, [upstream](https://github.com/weiweihuanghuang/Work-Sans/tree/b35c81086186162164947bd39574683073d9b268), SIL OFL in `public/assets/fonts/WorkSans-OFL.txt`. I TTF Regular e SemiBold sono originali upstream, la variante UI è convertita dal TTF variabile originale a WOFF2 con FontTools senza cambiare glifi; nessun servizio font esterno. Tema applicato prima del rendering, fallback sicuro se le preferenze non sono accessibili.

Build locale: entry JS 177,17 kB gzip (173,0 KiB), contro circa 323,87 kB gzip nell'incremento precedente. Il budget CI considera il grafo degli import statici (250 KiB gzip) e controlla che PDF sia un chunk dinamico. La misura riguarda solo JavaScript iniziale, non tempo di caricamento effettivo, CSS, font o rete.

## Sincronizzazione

Connessione IndexedDB bloccata o invalidata: errore recuperabile e nuova apertura possibile. Il rientro nella scheda riprende la coda senza sovrascrivere una bozza; aggiornamento completo al reconnect, sostituzione cache condizionata alla coda vuota e alla revisione corrente. Permangono le issue di sincronizzazione multi-dispositivo e verifica di completezza delle liste remote.

## Verifiche locali

- TypeScript; 34 test Node/integrati; build e budget bundle.
- 15 test Chromium: viewport 320, 390, 1280 px; client/ricerca, form tema scuro, bozze, quantità decimali, retry salvataggio, opzioni/focus, apertura del PDF reale e disponibilità del PDF dopo preparazione offline, font locale. Fixture sintetiche, API live bloccate.
- PDF sintetico multipagina con testo polacco, descrizione e moduli molto lunghi, 60 voci e valori frazionari; test di estrazione testo e coordinate con Poppler, pagine esaminate visivamente.
- Quality gate GitHub Actions esteso a verifica bundle, PDF con Poppler e browser Chromium. Da completare: prove su dispositivi fisici/iOS, autenticazione reale, invio effettivo controllato, tre tipi documento e ulteriori fixture, baseline visuali con confronti automatici, staging con dati separati, monitoraggio e usability ICP.

Issue correlate: #34, #35, #46, #73, #78, #82, #83, #102, #103, #105, #108, #110, #111, #112, #114, #115, #120, #121, #125, #126, #128, #129, #130. Il riferimento non implica il soddisfacimento di tutti i criteri.
