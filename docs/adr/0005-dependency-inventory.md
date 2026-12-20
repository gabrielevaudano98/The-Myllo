# ADR 0005 — Inventario di dipendenze e codice duplicato, piano di migrazione (#27, #37)

Stato: inventario misurato su `wt-g35` (grep sugli import, `npm audit --omit=dev`), aggiornato dopo #37 (§4). Da rieseguire a ogni tranche.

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
32 advisory (6 critical, 15 high, 11 moderate), quasi tutte transitive del tooling nativo (`@capacitor/cli` → `tar`, `@trapezedev/project`, `tmp`, `ws`, `xmldom`). Dirette in runtime: `jspdf` (critical, via `dompurify`) e `jspdf-autotable`, `postcss`, `sharp`. Il passo CI `npm audit --audit-level=high --omit=dev` era `continue-on-error`; dopo #35 (jspdf 4, autotable 5, Capacitor 8.7) è bloccante e `npm audit --omit=dev` riporta 0 advisory. Spostare tooling in `devDependencies` elimina gran parte del rumore dall'audit di produzione; l'aggiornamento di `jspdf` richiede il test del PDF (suite di confronto esistente). Quando i critical runtime sono zero, togliere `continue-on-error`.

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

## 4. Stato dopo la tranche #37 (`wt-h37`)
Eseguiti i passi 1, 2 e 3 (parte `QuoteEditor`) e l'inizio del 5; misure con il grafo degli import (`tests/architecture.test.mjs`).

**Dipendenze** (solo `package.json`; `package-lock.json` da rigenerare con `npm install` prima di `npm ci` in CI): rimossi `@supabase/supabase-js`, `@supabase/auth-ui-react`, `@supabase/auth-ui-shared` (zero import); spostati in `devDependencies` `tailwindcss`, `autoprefixer`, `postcss`, `sharp` (usato solo da `tests/pdf-image-format.test.mjs`), `@capacitor/assets`, `@capacitor/cli` (solo tipo in `capacitor.config.ts`). Restano aperti: lockfile doppio (`pnpm-lock.yaml` + `pnpm-workspace.yaml`, non toccati), `@dyad-sh/react-vite-component-tagger`, `@types/react` 18.

**Componenti** — spostati con `git mv` da `components/` a `src/components/`: AccountSecurity, ClientForm, ConfirmationModal, ExternalEditor, GenericEditor, LightCopyDialog, ModulesSettingsSection, PdfViewerModal, RoomForm, SettingsPage, `room-form/{Dimensions,Extras,Internal}Section`. Per le coppie divergenti si è tenuta la versione **effettivamente importata dall'app** (non quella di `src/`, che era morta): ModulesSettingsSection e `room-form/{Dimensions,Internal}Section` dalla radice, Header e QuoteWizardStep1 da `src/`. `constants.ts` → `src/constants/rooms.ts`.

**Eliminati** (zero importatori o alias di 2 righe): `components/{Header,QuoteTypeModal,QuoteWizardStep1,SwipeToDelete,ModulesManager,Portal,Button}.tsx`; `src/components/{Button,ClientForm,PdfViewerModal,ModulesManager,ModulesSettingsSection,SubjectModal,QuoteTypeModal}.tsx`, `src/components/room-form/{Dimensions,Internal}Section.tsx` (copie morte), `src/components/ui/NumberInput.tsx`, `hooks/useRoomFormLogic.ts`, `src/pages/App.tsx`, `src/types.ts`; dichiarazioni ambient che duplicavano i moduli reali: `src/services/db.d.ts`, `src/i18n/pdf.d.ts`, `src/types/pdf-i18n.d.ts`, `src/utils/platform.d.ts`; CSS `.quote-type*` usato solo dal modal rimosso. `src/components/QuoteTypeModal.tsx` era usato solo dalla fixture `tests/visual/quote.html?newquote=1`: la fixture ora mostra il flusso reale `NewQuoteDialog` e il test Playwright verifica quello. Variabili `VITE_SUPABASE_*` tolte da `src/env.d.ts` (mai lette).

**Adapter**: `src/services/auth.ts` (`authClient`, `getAccessToken`, `onAuthStateChange`) è l'unico accesso della UI a Neon Auth (Login, AccountSecurity, SessionContext, useQuoteEmail); l'export `supabase` del client è ora `dataApi`. ESLint vieta `integrations/*` da pagine, componenti, hook, contesti e primitivi.

**Decisione su `components/ui`**: resta alla radice (barrel invariato) in questa tranche: è l'albero più importato (≈40 file) e il design system #36 è in lavorazione in parallelo; il trasferimento in `src/components/ui` è un codemod meccanico da fare dopo l'integrazione dei rami aperti, insieme allo spostamento di `types.ts` in `src/`.

**Prossimi passi**: toast fuori da `translation.ts`; tipi condivisi da `services/preferences` e `utils/roomMeasures` nel dominio; `any`/`exhaustive-deps` per cartella; Zod (o validatori manuali) ai confini `db.ts`/`offline.ts` con fixture di payload storici (#28, #29); spostare `components/ui` e `types.ts` sotto `src/`.

## Fonti
npm, [`npm audit`](https://docs.npmjs.com/cli/commands/npm-audit); GitHub, [Secure use of Actions](https://docs.github.com/en/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions); martinfowler.com, [Strangler Fig](https://martinfowler.com/bliki/StranglerFigApplication.html); npm, [`devDependencies`](https://docs.npmjs.com/cli/configuring-npm/package-json#devdependencies); React, [`rules-of-hooks` lint](https://react.dev/reference/eslint-plugin-react-hooks/lints/rules-of-hooks); Bulletproof React, [project structure](https://github.com/alan2207/bulletproof-react/blob/master/docs/project-structure.md) (flusso di import unidirezionale applicato da ESLint).
