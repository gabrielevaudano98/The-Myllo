# Myllo 0.0.3 - Note di rilascio (bozza)

Questa versione rende più affidabili calcoli, preventivi, stanze, archivio, PDF e lavoro offline, e rivede l'interfaccia per il telefono.
Qui sotto trovi le modifiche completate nella milestone 0.0.3.

## Stato

Bozza. Le note diventano definitive solo quando il gate di rilascio (#48) è superato; vedi docs/RELEASE-003-GATE.md.

## Calcolo prezzi e documenti

- Le misurazioni e le voci di lavoro sono più chiare, con distinzione tra interni, esterni e generiche (#43).
- Il numero del preventivo e il suo identificativo restano coerenti dopo la creazione e il replay (#74).
- Una superficie personalizzata vuota non addebita più l'intera stanza (#77).
- Tinteggiatura a corpo, oraria e a superficie coincide tra stanza e PDF (#78).
- Il tipo di lavorazione è separato dal nome mostrato al cliente (#79).
- Sconti negativi o superiori al subtotale non producono più documenti incoerenti (#85).
- Le misure della superficie attiva vengono controllate prima di salvare la stanza (#86).
- La destinazione dei moduli personalizzati viene rispettata in tutti i preventivi (#87).
- Tariffa e finitura del soffitto si conservano quando si riapre una stanza (#90).
- I dati aziendali lasciati a metà vengono recuperati quando si aprono i moduli (#97).
- Il campo di testo avanzato e lo stato della formattazione sono distinti in modo chiaro (#98).
- Importi e unità si leggono allo stesso modo sullo schermo e nel PDF (#112).
- I preventivi creati nello stesso giorno compaiono sempre nello stesso ordine (#124).
- Sono stati aggiunti test automatici su calcoli, arrotondamenti e sconti (#127).

## Offline e sincronizzazione

- Le operazioni offline sconosciute vengono conservate durante aggiornamenti e rollback (#101).
- L'apertura del database locale viene ritentata dopo un errore temporaneo (#102).
- L'aggiornamento del database locale non resta bloccato quando una vecchia scheda è ancora aperta (#103).
- L'app distingue una coda non leggibile da una sincronizzazione completata (#104).
- La sincronizzazione riprende quando si torna nell'app dopo una sospensione (#105).
- Lo spazio locale è mostrato e può essere liberato senza cancellare il lavoro non ancora sincronizzato (#107).
- L'app si avvia anche quando lo storage delle preferenze è disabilitato (#108).
- L'archivio si apre anche se un singolo preventivo storico non è leggibile (#109).
- La cache locale non viene più sostituita da una risposta remota parziale (#110).

## Editor preventivo e stanze

- L'editor del preventivo segue un percorso modulare con riepilogo in tempo reale (#44).
- Corretta la race di salvataggio tra stanza e stato dell'editor del preventivo (#71).
- Note interne e note per il cliente sono distinte in ogni stanza (#80).
- Le righe del preventivo si possono modificare anche su schermi stretti (#84).
- Annullare un nuovo modulo lascia il preventivo invariato (#88).
- Le clausole sono riconosciute per origine e istanza, senza confrontarne il testo (#89).
- Le modifiche alle lavorazioni si possono annullare prima della finalizzazione (#99).
- Le clausole del preventivo si possono riordinare anche senza trascinamento (#100).
- Una bozza di stanza interrotta viene recuperata prima di premere Salva (#106).

## PDF e invio

- La lingua del PDF scelta per il cliente viene salvata correttamente (#33).
- PDF, anteprima e preventivo hanno un aspetto coerente dopo il restyling (#46).
- I messaggi di invio indicano il destinatario e la versione effettivi (#73).
- L'anteprima degli allegati mostra il conteggio e recupera le foto mancanti (#81).
- La generazione del PDF può essere interrotta e le traduzioni parziali sono gestite (#82).
- L'impaginazione A4 regge anche con dati lunghi e didascalie (#83).
- L'email mancante si aggiunge senza uscire dall'anteprima PDF (#93).
- Prima della consegna un riepilogo mostra i dati mancanti e permette di correggerli (#113).
- Se il browser non mostra il PDF incorporato, viene offerta un'alternativa (#114).
- È chiara la differenza tra aprire e stampare il PDF (#115).
- Per l'email si può preparare una copia leggera, conservando l'originale (#116).
- Le foto vengono normalizzate nel formato prima di essere inserite nel PDF (#117).
- Si può scegliere quali immagini condividere e in quale ordine (#118).
- Il QR mostra dove porta prima di esportare il preventivo (#119).
- Intestazione e piè di pagina gestiscono i casi in cui mancano i dati aziendali (#120).
- Il generatore PDF viene caricato solo quando serve (#121).
- Work Sans è incorporato nei PDF e la resa dei caratteri è verificata (#111).
- La barra di consegna del PDF è leggibile e utilizzabile sugli schermi stretti (#141).

## Interfaccia e accessibilità

- Archivio clienti con scheda, filtri, ordinamento e ricerca (#38).
- Archivio preventivi dedicato, con creazione diretta (#39).
- Form cliente rapido e accessibile, con validazione mentre si scrive (#40).
- Navigazione pensata prima per il telefono (#41).
- Salvataggio di impostazioni e moduli senza successo silenzioso né duplicazioni (#72).
- Nomi brevi accettati e clienti composti solo da spazi esclusi (#91).
- Doppio tocco o rete lenta non creano clienti duplicati (#92).
- La ricerca per telefono funziona anche con spazi e separatori diversi (#94).
- Clienti omonimi si distinguono durante scelta e conferma (#95).
- La conferma di eliminazione mostra lo stesso numero visibile nell'elenco (#96).
- Work Sans è servito in locale, con un fallback verificato su rete instabile (#125).
- La barra di sistema del telefono segue il tema Myllo (#126).

## Qualità, sicurezza e infrastruttura

- Una scheda aperta viene recuperata prima di un nuovo deploy (#122).
- Le immagini non vengono riscritte per intero a ogni carattere digitato (#123).
- Il contenuto dei PDF viene verificato automaticamente, oltre alla resa grafica (#128).
- Regressioni visive automatiche per componenti e pagine (#129).
- Gli invii email di staging usano destinatari sintetici e sono bloccati per impostazione predefinita (#130).
- Guardia di migrazione del design system: componenti canonici e divieto di regressioni legacy (#140).

## Ancora aperte al momento della bozza

- #75 [P0] Master plan 0.0.3 — redesign integrale, affidabilità e release
- #51 [P1] Accessibilità WCAG 2.2 AA e responsive cross-device
- #50 [P1] Cancellazione sicura e archivio recuperabile
- #49 [P1] Osservabilità, prestazioni e privacy by design
- #48 [P1] Gate release 0.0.3 e valutazione usability con ICP
- #47 [P1] Stati di salvataggio e gestione centralizzata errori
- #45 [P1] Impostazioni modulari e salvataggio affidabile
- #42 [P1] Home operativa, onboarding e primo preventivo
- #37 [P1] Riorganizzare feature, adapter dati e tipi condivisi
- #36 [P0] Redesign integrale Myllo: Hallmark + Impeccable, design system e brand
- #35 [P0] Pipeline CI/CD obbligatoria e regressioni automatiche
- #34 [P0] Invio preventivo affidabile, idempotente e verificato
- #32 [P0] Migrations Neon versionate, RLS e integrità referenziale
- #31 [P0] Sicurezza e convalida dei confini API
- #30 [P0] Concorrenza, revisioni e isolamento locale multi-tab
- #29 [P0] Sync offline atomica e resiliente per ogni entità
- #28 [P0] Calcolo prezzi e validazione monetaria in un dominio unico
- #27 [P0] Architettura target e piano di migrazione incrementale
