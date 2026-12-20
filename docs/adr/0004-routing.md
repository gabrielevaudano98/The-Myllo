# ADR 0004 — Routing con hash, senza libreria (#27, #41)

Stato: accettata (implementata in `src/navigation/`).

## Decisione
- Route `#/…` parse/format in `routes.ts` (puro, testato in `tests/navigation.test.mjs`); `useWorkspaceRouter.ts` collega `history`. L'URL contiene solo ID opachi, mai nomi o contatti.
- Il contesto (origine, scheda, scroll, focus) sta in `history.state`, non nell'URL.
- Hash perché funziona uguale su Vercel, Capacitor e dev server senza fallback SPA lato server.
- Guardia bozze: evento `beforeunload` sintetico prima di ogni navigazione interna.
- ID inesistente o percorso sconosciuto → `NotFound` recuperabile.

## Alternative scartate
React Router: dipendenza e rewrite di `App.tsx` senza beneficio oggi; rivalutabile se servono route annidate con loader. Il modulo `routes.ts` puro rende la migrazione una sostituzione dell'adapter.

## Conseguenze
Deep link e Indietro del browser funzionano; niente SSR/SEO (non servono: area autenticata).
