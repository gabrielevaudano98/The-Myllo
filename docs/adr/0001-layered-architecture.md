# ADR 0001 — Architettura a livelli: domain / services / ui (#27)

Stato: accettata. Applicata da ESLint (`eslint.config.js`, `no-restricted-imports`) dal gate CI «checks».

## Contesto
Il codice reale non coincide con l'architettura dichiarata: `App.tsx`, `useClientData` e `QuoteEditor` tengono copie diverse dello stesso preventivo; esistono due alberi di componenti (`components/` e `src/components/`). Il refactoring trasversale (#37 e seguenti) richiede confini che la CI possa far rispettare.

## Decisione
Monolite React/Vite modulare, nessun microservizio. Tre livelli con dipendenze solo verso il basso:

```
pages / components / hooks / contexts / navigation   (UI, React)
        │
        ▼
services   (IndexedDB, Neon Data API, PDF, log: effetti collaterali, nessun React)
        │
        ▼
domain     (funzioni pure: importi, selettori, validazioni; nessun I/O, nessun React)
```
`api/*.ts` (Vercel) è un container separato: non importa da `src/` UI.

| Livello | Può importare | Non può importare |
|---|---|---|
| `src/domain` | `types`, altri file di `domain`, `src/utils` puri | React, lucide, toast, `components`, `pages`, `hooks`, `contexts`, `navigation`, `integrations`, `services/*` (eccezione: `services/preferences`, solo tipi/costanti, da eliminare) |
| `src/services` | `domain`, `integrations`, `types` | `pages`, `components`, `react-dom`, `react-hot-toast` |
| `components/ui` (primitivi, ADR 0003) | React, lucide, `domain` | `pages`, `services`, `hooks`, `contexts` |
| `pages` / `components` | tutto sotto di sé | — (ma mai adapter concreti direttamente: vietato UI → `integrations/neon` dopo la migrazione, #27) |

Regole di contenuto: nessuna chiamata di rete nel dominio; il dominio riceve i dati e restituisce risultati. Il PDF e la UI leggono la stessa proiezione di una revisione (#71, #46).

## Debito noto (warning, non errore)
- `src/pages/QuoteEditor.tsx`: `return null` prima degli hook (`rules-of-hooks`, 59 occorrenze). Fix: wrapper con guardia + componente interno. Declassato a `warn` in un blocco dedicato.
- `src/services/translation.ts` importa `react-hot-toast`: spostare il toast nel chiamante. `warn`.
- `src/domain/*` importa `services/preferences` e `src/utils/roomMeasures`: spostare i tipi condivisi nel dominio.
- ~110 `any` e ~60 `exhaustive-deps` in `warn`. Regola: **non si aggiungono nuovi warning**; si alza una regola a `error` solo dopo averla azzerata.

## Conseguenze
+ I confini sono eseguiti dalla CI, non dalla memoria.
− Il debito è visibile ma non blocca; richiede disciplina (vedi piano in ADR 0005).

## Fonti
ESLint, [`no-restricted-imports`](https://eslint.org/docs/latest/rules/no-restricted-imports) e [flat config](https://eslint.org/docs/latest/use/configure/configuration-files); React, [Rules of Hooks](https://react.dev/reference/rules/rules-of-hooks).
