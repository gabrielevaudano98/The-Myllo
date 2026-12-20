# ADR 0003 — Design system e primitivi UI (#27, #36)

Stato: accettata. Norma di dettaglio: `docs/DESIGN-SYSTEM.md`.

## Decisione
- I primitivi vivono in `components/ui/` (Button, Card, Dialog, EmptyState, Field, IconButton, InlineStatus, Menu, NumberInput, SegmentedControl) con barrel `index.ts`. Le schermate li usano; niente stili ad hoc per controlli già coperti.
- Token semantici (petrolio, avorio, ocra; tema scuro; focus ocra 3 px) in CSS/Tailwind; Work Sans per UI, Georgia per titoli.
- I primitivi sono presentazionali: **non importano `pages`, `services`, `hooks`, `contexts`** (errore ESLint). Ricevono dati e callback via props.
- `src/components/ui/` e `components/ui/` convergono in un solo albero (vedi ADR 0005).

## Conseguenze
Coerenza visiva e accessibilità verificabili (axe e suite visiva in CI). Nuovi componenti ripetuti in 3+ schermate diventano primitivi.

## Fonti
WCAG 2.2 [2.5.8 Target Size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html); W3C APG [Dialog (Modal)](https://www.w3.org/WAI/ARIA/apg/patterns/dialogmodal/).
