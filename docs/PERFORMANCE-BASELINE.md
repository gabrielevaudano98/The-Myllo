# Baseline prestazioni (#49)

Misura riproducibile di LCP, CLS e INP (proxy) dell'archivio clienti con 100 e 1.000 clienti sintetici. Nessun dato reale e nessuna rete esterna: i clienti sono generati in `tests/visual/perf-clients.tsx` (nomi inventati, indirizzi `example.invalid`).

## Come si esegue
```
npm run test:perf          # PERF_RUNS=5 di default; PLAYWRIGHT_CHROMIUM_EXECUTABLE se Chromium non e' installato
PERF_STRICT=1 npm run test:perf   # impone anche INP <= 200 ms con 1.000 clienti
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

## Risultati misurati (macchina condivisa a 4 CPU, due esecuzioni da 5 campioni)
| Clienti | LCP (mediana) | INP proxy (mediana) | CLS | Nodi DOM | Esito |
| --- | --- | --- | --- | --- | --- |
| 100 | 1,08 s e 1,22 s | 144 ms e 168 ms (peggiore singolo 256 ms) | 0 | 1.335 | LCP e CLS entro target; INP entro target sulla mediana |
| 1.000 | 1,82 s e 1,95 s | 600 ms e 816 ms (peggiore singolo 1,1 s) | 0 | 13.035 | LCP e CLS entro target; **INP oltre il target** |

La variabilita' tra esecuzioni e' alta (CPU condivise): trattare i valori come ordine di grandezza, non come soglia al millisecondo. Il file `perf-results/baseline.json` contiene anche i tre eventi piu' lenti.

## Lacuna nota: INP con 1.000 clienti
L'evento lento e' la digitazione/svuotamento della ricerca: ogni cambio rimonta tutte le righe (13.000 nodi, ognuna con un menu). Prove fatte e scartate:
- `useDeferredValue` sull'elenco in `Dashboard.tsx`: nessun miglioramento misurabile, e un picco di CLS in un'esecuzione.
- `content-visibility: auto` sulle righe: riduce l'INP (circa -25%) ma crea contenimento di paint che puo' tagliare i menu a comparsa delle righe; non applicato.

Rimedio proposto (modifica di prodotto, fuori dal perimetro di questa issue): mostrare le prime 100-200 righe con «Mostra altri» oppure virtualizzare l'elenco; la ricerca resta su tutti i clienti. Dopo la modifica, eseguire `PERF_STRICT=1 npm run test:perf`. Fino ad allora il test impone INP solo per 100 clienti e registra il valore per 1.000.

## Limiti della misura
- Chromium locale con emulazione, non un dispositivo reale ne' staging con rete vera; la baseline su staging resta una verifica manuale con gli stessi parametri (DevTools, stesso viewport e throttling) e con dati sintetici.
- Non misura il caricamento autenticato (sessione Neon, sincronizzazione), solo il rendering dell'archivio con i dati gia' in memoria.
