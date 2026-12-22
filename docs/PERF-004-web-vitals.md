# LCP e INP della 0.0.4 (#58 C2)

**Esito (22 dicembre 2026): budget misurati, due non rispettati.** La pagina cliente e le interazioni provate stanno nei
budget. La **schermata di accesso** e la **Home al primo caricamento** superano i 2,5 s di LCP, la Home di molto.

```
npm run perf:vitals      # build di produzione in una cartella temporanea, 5 prove per profilo
```

Esce con codice 1 se un budget è mancato sul profilo Fast 3G. Valori grezzi in `perf-results/web-vitals.json`.

## Condizioni

- Build di produzione, servita in locale con brotli; Chromium 390×844, touch, cache vuota, service worker bloccato.
- CPU rallentata 4×. Rete: **Fast 3G** (1,44 Mbit/s, 675 kbit/s, 562 ms) e, per confronto, **4G lenta** (1,6 Mbit/s,
  750 kbit/s, 150 ms), come in [PERFORMANCE-BASELINE.md](PERFORMANCE-BASELINE.md).
- Auth, Data API e `api/public-quote` risposti dentro il browser dal fake dei test (`tests/helpers/fakeDataApi.mjs`):
  dati sintetici, 20 clienti e 20 preventivi; ogni risposta attende un giro di rete. Senza tempo di server e preflight
  CORS: dal vivo i tempi sono in genere peggiori.
- LCP con `PerformanceObserver`; INP come evento più lento (Event Timing) del singolo tocco, non come percentile di campo.

## Risultati (mediana, min–max)

| Misura | Budget | Fast 3G | 4G lenta |
| --- | --- | --- | --- |
| LCP accesso | 2,5 s | **4,11 s** (4,07–4,23) mancato | **2,72 s** (2,67–2,74) mancato |
| LCP Home con sessione | 2,5 s | **8,52 s** (8,40–8,52) mancato | **4,14 s** (4,08–4,30) mancato |
| LCP pagina cliente | 2,5 s | 2,08 s (2,05–2,12) | 0,80 s (0,78–0,85) |
| INP apri il preventivo | 200 ms | 72 ms (64–96) | 80 ms (64–88) |
| INP aggiungi un ambiente | 200 ms | 184 ms (144–200) | 160 ms (128–184) |
| INP «Accetto» (pagina cliente) | 200 ms | 40 ms (40–48) | 40 ms (40–48) |

«Aggiungi un ambiente» è vicino al limite: su Fast 3G la prova peggiore arriva a 200 ms.

## Perché i due budget sono mancati

- **Accesso:** prima del primo contenuto servono circa 134 KB di JavaScript principale (brotli) e il font Work Sans
  variabile da 131 KB, sulla stessa rete lenta, più la risposta di Auth sulla sessione.
- **Home:** il contenuto compare dopo una catena di circa dieci richieste in sequenza (sessione, impresa, sonde dello
  schema, clienti, indice, documenti, impostazioni). A 562 ms l'una sono diversi secondi.

Nessuna delle due ha una correzione piccola e sicura, quindi il codice non è cambiato. Da valutare: mostrare subito la
Home dai dati già sul dispositivo e aggiornare dopo, parallelizzare le letture, ridurre il font ai soli caratteri usati.
Non è stata misurata la riapertura con dati già sul dispositivo (il caso di tutti i giorni), né un telefono vero.
