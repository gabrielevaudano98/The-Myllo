# Baseline prestazioni (#49)

Misura riproducibile di LCP, CLS e INP (proxy) dell'archivio clienti con 100 e 1.000 clienti sintetici. Nessun dato reale e nessuna rete esterna: i clienti sono generati in `tests/visual/perf-clients.tsx` (nomi inventati, indirizzi `example.invalid`).

## Come si esegue
```
npm run test:perf          # impone LCP, INP e CLS a 100 e 1.000 clienti; PERF_RUNS=5 di default; PLAYWRIGHT_CHROMIUM_EXECUTABLE se Chromium non e' installato
```
Il comando costruisce il bundle di produzione del solo fixture (`vite.perf.config.ts`, uscita `perf-dist/`), lo serve con `vite preview` e scrive `perf-results/baseline.json`. In CI: workflow `Performance baseline` (manuale e settimanale, non e' un controllo obbligatorio, il JSON resta come artifact per 90 giorni).

## Condizioni definite
| Parametro | Valore |
| --- | --- |
| Schermata | archivio clienti reale (`Dashboard`), ricerca e ordinamento attivi |
| Build | produzione (`vite build`), cache fredda a ogni caricamento |
| Viewport | 390 x 844 (telefono) |
| CPU | rallentamento 4x (CDP `Emulation.setCPUThrottlingRate`) |
| Rete | 1,6 Mbit/s giu', 750 kbit/s su, 150 ms RTT (profilo «slow 4G» di Lighthouse) |
| Campioni | mediana di 5 caricamenti per dimensione |
| LCP / CLS | `PerformanceObserver` `largest-contentful-paint` e `layout-shift` (senza input recente) |
| INP (proxy) | il peggiore tra gli eventi con `durationThreshold` 16 ms durante: clic sulla ricerca, digitazione di «Elena», svuotamento, apertura dell'ordinamento. E' la stessa regola dell'INP (interazione piu' lenta) su un solo percorso fisso, non il valore p98 di utenti reali |

Target: LCP <= 2,5 s, INP <= 200 ms, CLS <= 0,1.

## Risultati misurati (macchina condivisa a 4 CPU, mediana di 5 campioni)
Prima (archivio che monta tutte le righe) e dopo (50 righe alla volta con «Mostra altri», righe memoizzate, ordinamento e testo di ricerca in cache):

| Clienti | LCP (mediana) | INP proxy (mediana) | CLS | Nodi DOM | Esito |
| --- | --- | --- | --- | --- | --- |
| 100, prima | 1,08 s e 1,22 s | 144 ms e 168 ms | 0 | 1.335 | entro target |
| 1.000, prima | 1,82 s e 1,95 s | 600 ms e 816 ms (peggiore singolo 1,1 s) | 0 | 13.035 | INP oltre il target |
| 100, dopo | 1,05 s | 80-96 ms | 0 | 689 | entro target |
| 1.000, dopo | 1,02-1,04 s | 128-184 ms (peggiore singolo 240 ms) | 0 | 689 | entro target |

Dopo: quattro esecuzioni da 5 campioni a 1.000 clienti con 50 righe: 160, 152, 128 e 184 ms. La variabilita' resta alta (CPU condivise, un campione isolato puo' superare 200 ms): trattare i valori come ordine di grandezza. Il file `perf-results/baseline.json` contiene anche i tre eventi piu' lenti.

## Come e' stato risolto (#49)
- L'archivio clienti monta le prime 50 righe corrispondenti; il pulsante «Mostra altri (N di M)» ne aggiunge altre 50, annuncia «Mostrati X di Y clienti» in una regione `aria-live="polite"` e porta il focus sulla prima riga nuova. La ricerca e l'ordinamento lavorano su tutti i clienti, il conteggio mostra il totale e la finestra torna a 50 quando cambiano ricerca o ordine.
- `ClientRow` e' memoizzato con callback stabili; l'ordinamento avviene una volta per cambio di elenco/ordine e la digitazione filtra soltanto; la chiave normalizzata di nome e contatti e' in cache per cliente.
- Con 100 righe (prima scelta) l'INP a 1.000 clienti restava a circa 200-230 ms, di qui 50.
- Il test impone ora INP <= 200 ms per 100 e 1.000 clienti (`PERF_STRICT` non serve piu').
- Scartati in precedenza: `useDeferredValue` (nessun miglioramento) e `content-visibility: auto` (taglia i menu a comparsa).

## Limiti della misura
- Chromium locale con emulazione, non un dispositivo reale ne' staging con rete vera; la baseline su staging resta una verifica manuale con gli stessi parametri (DevTools, stesso viewport e throttling) e con dati sintetici.
- Non misura il caricamento autenticato (sessione Neon, sincronizzazione), solo il rendering dell'archivio con i dati gia' in memoria.
