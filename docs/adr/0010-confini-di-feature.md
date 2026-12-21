# ADR 0010 — Confini di feature logici, senza spostare file (#37)

Stato: accettata.

## Contesto
#37 chiedeva il raggruppamento per feature (auth, clients, quotes, catalog, settings). Spostare file ora entrerebbe in conflitto con i rami aperti (sync/outbox, eliminazione, osservabilità, design) e con `types.ts`, importato da ~80 file.

## Decisione
- Mappa logica in `docs/feature-map.json` (pattern per feature, responsabile, `shared` per codice trasversale).
- `tests/architecture.test.mjs` impone che ogni file sotto le radici elencate appartenga a esattamente una feature e che i pattern non diventino obsoleti; inoltre che solo `src/services` importi il client Neon.
- Ogni nuovo file va assegnato nella mappa: il test fallisce altrimenti, rendendo esplicito il confine in revisione.
- Una futura riorganizzazione fisica (cartelle per feature) potrà usare la stessa mappa come elenco di spostamento, in una tranche dedicata a rami integrati.

## Conseguenze
Costo di bundle nullo (solo test e documentazione). Il confine è verificabile ma non impedisce import tra feature: regole di dipendenza tra feature saranno valutate quando le cartelle saranno fisiche.
