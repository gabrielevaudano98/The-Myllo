# ADR 0005 — Inventario di dipendenze e codice duplicato, piano di migrazione (#27, #37)

Stato: inventario misurato su `wt-g35` (grep sugli import, `npm audit --omit=dev`). Da rieseguire a ogni tranche.

## 1. Dipendenze di produzione
`@neon/neon-js` fornisce sia Auth sia il client Data API (`integrations/neon/client.ts`, import da `@neon/neon-js/supabase`: compatibilità API, non il pacchetto Supabase).

| Pacchetto | Import nel codice | Valutazione |
|---|---|---|
| react, react-dom, lucide-react, react-hot-toast | sì | usati |
| @neon/neon-js, jspdf, jspdf-autotable, qrcode | sì | usati (PDF in chunk lazy) |
| tailwindcss, autoprefixer, postcss | config | tooling di build: spostare in `devDependencies` |
| sharp, @capacitor/assets, @capacitor/cli | nessuno nel codice (script/tooling nativo) | tooling: `devDependencies` |
| `@supabase/supabase-js`, `@supabase/auth-ui-react`, `@supabase/auth-ui-shared` | **nessuno** | **inutilizzati** (l'adapter è Neon): rimuovere |
| `@capacitor/core`, `ios`, `android` | nessun import TS; usati dai progetti nativi `ios/`, `android/` | tenere finché c'è distribuzione nativa; decisione prodotto |

Lockfile doppi: `package-lock.json` (CI, `npm ci`) e `pnpm-lock.yaml` + `pnpm-workspace.yaml` (README dice pnpm). Scegliere uno; CI usa npm. Dev: `@dyad-sh/react-vite-component-tagger` è tooling del generatore originale, valutare la rimozione. `@types/react` 18 con React 19: allineare.

### Audit (`npm audit --omit=dev`, 2026-12-20)
32 advisory (6 critical, 15 high, 11 moderate), quasi tutte transitive del tooling nativo (`@capacitor/cli` → `tar`, `@trapezedev/project`, `tmp`, `ws`, `xmldom`). Dirette in runtime: `jspdf` (critical, via `dompurify`) e `jspdf-autotable`, `postcss`, `sharp`. Il passo CI `npm audit --audit-level=high --omit=dev` è quindi `continue-on-error` (solo report). Spostare tooling in `devDependencies` elimina gran parte del rumore dall'audit di produzione; l'aggiornamento di `jspdf` richiede il test del PDF (suite di confronto esistente). Quando i critical runtime sono zero, togliere `continue-on-error`.

## 2. Codice duplicato: `components/` vs `src/components/`
| File | `components/` | `src/components/` | Azione |
|---|---|---|---|
| Button, ClientForm, ModulesManager, PdfViewerModal | implementazione (4–434 righe) | re-export di 2 righe | spostare l'implementazione in `src/components`, eliminare il re-export |
| Header, ModulesSettingsSection, QuoteTypeModal, QuoteWizardStep1 | versione vecchia (43/96/61/283 righe) | versione divergente (192/206/45/219) | confrontare, tenere `src/`, eliminare la vecchia; `components/QuoteTypeModal.tsx` non è importato da nessuno |
| AccountSecurity, ExternalEditor, GenericEditor, LightCopyDialog, RoomForm, SettingsPage, ConfirmationModal, `room-form/` | solo qui | — | spostare in `src/components` |
| SwipeToDelete | solo qui, non importato | — | rimuovere se confermato morto |
| `components/ui/` (10 primitivi) vs `src/components/ui/NumberInput.tsx` | primitivi canonici | duplicato di `NumberInput` | un solo albero: `src/components/ui` (barrel invariato), codemod sugli import |

## 3. Piano strangler incrementale (per #37)
Ogni passo è una PR piccola, con `lint`, `typecheck`, test e build verdi, senza cambiare comportamento, compatibile con dati e coda esistenti.

1. **Pulizia a rischio zero** (nessun effetto runtime): rimuovere i 3 pacchetti `@supabase/*`, file morti (`components/QuoteTypeModal.tsx`, `SwipeToDelete` se confermato), unificare lockfile; spostare tooling in `devDependencies`. Rollback: revert PR.
2. **Un albero di componenti**: spostare i file solo-`components/` in `src/components`, eliminare i re-export; regola ESLint che vieta `components/` fuori da `components/ui` (poi anche quella cartella confluisce in `src/`).
3. **Debito lint a zero per livello** (ADR 0001): fix `QuoteEditor` (hook dopo return), toast fuori da `translation.ts`, tipi condivisi in `domain`, poi `any` e `exhaustive-deps` per cartella; ogni regola passa a `error` quando azzerata.
4. **Dominio e contratti** (#28, #29): payload storici con fixture (vecchi, incompleti, versione futura), comandi applicativi e repository locali; nessuna chiamata di rete nel dominio.
5. **Proiezioni UI/PDF dalla stessa revisione** (#71, #46); poi regola di lint che vieta UI → `integrations/neon`.
6. **Dipendenze**: aggiornare `jspdf`/`dompurify` con confronto PDF; rimuovere `continue-on-error` dall'audit.

Regole trasversali: nessuna migrazione dati distruttiva senza backup verificato; ogni migrazione ha fixture e test; il rollback di ogni passo è il revert (vedi `ROLLBACK.md`).

## Fonti
npm, [`npm audit`](https://docs.npmjs.com/cli/commands/npm-audit); GitHub, [Secure use of Actions](https://docs.github.com/en/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions); martinfowler.com, [Strangler Fig](https://martinfowler.com/bliki/StranglerFigApplication.html).
