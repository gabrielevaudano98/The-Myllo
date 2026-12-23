# LCP e INP della 0.0.4 (#58 C2)

**Esito (23 dicembre 2026): accesso e Home riaperta nei budget; Home al primo avvio senza nulla sul dispositivo
ancora oltre.** Su Fast 3G l'accesso scende da 4,11 s a 2,25 s e la Home al primo caricamento da 8,52 s a 3,38 s; la
riapertura di tutti i giorni (app già usata su quel telefono) mostra la Home in 0,79 s. Il primo avvio senza dati
resta oltre i 2,5 s per un limite spiegato sotto: accettarlo o chiedere il passo successivo è una decisione del
proprietario.

```
npm run perf:vitals      # build di produzione in una cartella temporanea, 5 prove per profilo
```

Esce con codice 1 se un budget è mancato sul profilo Fast 3G (oggi: Home al primo avvio). Valori grezzi in
`perf-results/web-vitals.json`.

## Condizioni

- Build di produzione, servita in locale con brotli su HTTP/1.1; Chromium 390×844, touch.
- CPU rallentata 4×. Rete: **Fast 3G** (1,44 Mbit/s, 675 kbit/s, 562 ms) e, per confronto, **4G lenta** (1,6 Mbit/s,
  750 kbit/s, 150 ms), come in [PERFORMANCE-BASELINE.md](PERFORMANCE-BASELINE.md).
- Auth, Data API e `api/public-quote` risposti dentro il browser dal fake dei test (`tests/helpers/fakeDataApi.mjs`):
  dati sintetici, 20 clienti e 20 preventivi; ogni risposta attende un giro di rete. Senza tempo di server e preflight
  CORS: dal vivo i tempi sono in genere peggiori.
- **Accesso, Home al primo avvio, pagina cliente:** cache vuota, nessun dato sul dispositivo, service worker bloccato.
- **Home riaperta** (nuova misura): stesso browser dopo una prima visita non misurata, quindi service worker con i file
  dell'app, archivio e identità verificata sul dispositivo; la sessione è comunque verificata dal server. Il routing
  delle richieste di Playwright spegne la cache HTTP, quindi senza service worker non si può misurare una riapertura.
- LCP con `PerformanceObserver`; INP come evento più lento (Event Timing) del singolo tocco, non come percentile di campo.
- La pagina cliente è di sola lettura dalla fase 1 legale: la misura INP di «Accetto» non esiste più (lo script la
  cercava ancora e si fermava).

## Risultati (mediana di 5, min–max)

| Misura | Budget | Fast 3G prima | Fast 3G dopo | 4G lenta prima | 4G lenta dopo |
| --- | --- | --- | --- | --- | --- |
| LCP accesso | 2,5 s | 4,11 s mancato | **2,25 s** (2,21–2,28) | 2,72 s mancato | **1,37 s** (1,34–1,39) |
| LCP Home, primo avvio senza dati | 2,5 s | 8,52 s mancato | **3,38 s** (3,36–3,39) mancato | 4,14 s mancato | **2,33 s** (2,30–2,37) |
| LCP Home, riapertura con dati sul dispositivo | 2,5 s | non misurato | **0,79 s** (0,77–0,91) | non misurato | **0,64 s** (0,60–0,68) |
| LCP pagina cliente | 2,5 s | 2,08 s | 2,05 s (2,02–2,06) | 0,80 s | 0,81 s (0,79–0,90) |
| INP apri il preventivo | 200 ms | 72 ms | 64 ms (56–72) | 80 ms | 64 ms (56–72) |
| INP aggiungi un ambiente | 200 ms | 184 ms | 136 ms (112–160) | 160 ms | 128 ms (120–144) |

«Prima» è la misura del 22 dicembre su `b223b9e`; «dopo» è su `78f2971`.

## Cosa è cambiato

- **Font:** Work Sans variabile (131 KB) diviso per alfabeto con `unicode-range`: latino 45 KB (italiano, inglese,
  europeo occidentale, punteggiatura dell'app) ed esteso 32 KB, scaricato solo se compare una sua lettera. Niente
  preload: il testo appare col fallback a metriche adattate e passa a Work Sans quando arriva. Il service worker
  precarica i font citati dai CSS precaricati, quindi restano offline. Comando usato (fontTools 4.69):
  `pyftsubset WorkSans-Variable.woff2 --unicodes=<intervalli di src/index.css> --layout-features=kern,liga,calt,ccmp,locl,mark,mkmk,rvrn,tnum,lnum,case --flavor=woff2`.
- **Primo download:** da circa 225 KB a 143 KB di JavaScript brotli (più 12 KB di CSS). L'area di lavoro
  (`src/Workspace.tsx`, con il motore offline e la registrazione delle operazioni dell'outbox) è un chunk a parte che
  parte dopo il primo disegno; i chunk condivisi sotto i 10 kB si fondono (una richiesta in meno ciascuno).
- **Accesso senza attesa:** senza identità verificata su questo dispositivo e senza callback di accesso, la schermata
  di accesso compare subito mentre la sessione viene letta. Se la lettura trova una sessione, si passa all'area di
  lavoro (caso raro: cookie del servizio di accesso senza identità locale).
- **Riapertura dal dispositivo:** con un'identità verificata il cui archivio è sul dispositivo, l'area di lavoro si
  apre subito dai dati locali e la sessione è verificata in parallelo. In quella fase nessun lavoro remoto: le
  iscrizioni alle imprese, le foto e gli stati commerciali aspettano la verifica; la coda verifica comunque identità
  e sessione prima di leggere o scrivere. Ogni risposta del server e l'uscita azzerano la fase provvisoria; se il
  server indica un altro account, la schermata si chiude come a una scadenza (le modifiche aperte sono conservate per
  il loro account). L'uscita cancella l'identità come prima, quindi dopo «Esci» non si apre nulla prima della verifica.
- **Home:** sulle schermate d'archivio l'archivio locale compare subito e la copia del server segue senza mai
  sostituire un editor aperto. Un editor aperto dal suo indirizzo aspetta ancora la copia del server (#30). Mentre
  l'archivio si apre la Home mostra saluto, data e azioni (in attesa), con le liste come segnaposto: gli stessi
  elementi dello stato finale, quindi l'LCP non aspetta la rete.
- **Letture in parallelo:** dopo la verifica della sessione, sonda dell'indice, impostazioni e archivio partono
  insieme; clienti, righe dell'indice e controllo dell'iscrizione insieme; stati e invii della Home insieme. Le
  richieste dopo la sessione passano da dieci in fila a quattro giri.

## Perché la Home al primo avvio resta oltre il budget

Senza nulla sul dispositivo l'app non sa se c'è una sessione finché il suo script non la chiede al servizio di
accesso. Su Fast 3G: HTML ~0,6 s, script principale ~2,2 s, risposta della sessione ~2,9 s, chunk dell'area di lavoro
~3,3 s. Sotto i 2,5 s servirebbe chiedere la sessione prima che lo script principale sia arrivato (fuori dall'SDK di
Neon Auth) e avere il guscio della Home nel primo download: un cambiamento all'autenticazione che non abbiamo fatto
per la 0.0.4. Il caso è raro: dopo un accesso l'identità resta sul dispositivo e le aperture successive sono quelle
della riga «riapertura». Con il service worker attivo anche il primo avvio dopo un aggiornamento usa i file in cache.

Non misurati: un telefono vero, la rete reale con preflight CORS, la riapertura senza service worker (cache HTTP).
