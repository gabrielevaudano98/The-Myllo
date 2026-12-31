# Myllo — direzione di design e design system (#36)

Stato: fondazione implementata sul branch `wt-d36` (token, primitivi `components/ui/`, restyling globale). Le schermate delle epiche #37–#46 vanno ricostruite su questa base. Questo documento è normativo: se una schermata non lo rispetta, è un bug di design.

---

## 1. Fonti e riferimenti

| Fonte | Cosa ne prendiamo |
|---|---|
| [Hallmark](https://github.com/Nutlope/hallmark) (Together AI, MIT) | «Floor» non negoziabile: contrasto, focus, reduced motion, nessun fatto inventato, layout telefono non rotto. Anti-pattern da evitare: eyebrow sopra ogni titolo, etichette in maiuscolo spaziato, una parola colorata nel titolo, pagine di riquadri vuoti, form che dice «grazie» senza inviare. Azione primaria dove la categoria se la aspetta. |
| [Impeccable](https://github.com/pbakaus/impeccable) (Paul Bakaus, Apache-2.0) | Vocabolario di revisione (`critique`, `audit`, `polish`, `harden`, `adapt`, `clarify`, `onboard`). Regole: neutri tinti (mai grigio puro o nero puro), niente card dentro card, niente testo grigio su fondi colorati, niente easing bounce/elastic, niente micro‑testo, tipografia: ~5 taglie, rapporto costante, corpo ≥ 16px, 45–75 caratteri per riga, interlinea 1,1–1,2 titoli e 1,5–1,7 corpo, 3–4 pesi con ruolo fisso, `tabular-nums` per numeri ([typeset](https://tessl.io/registry/skills/github/pbakaus/impeccable/typeset)). |
| [WCAG 2.2 – 2.5.8 Target Size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) | AA richiede 24×24 px; 2.5.5 (AAA) 44×44. Myllo adotta **44 px minimo**, 48 px per campi e azioni principali (guanti, mani sporche, sole). |
| [WCAG 2.2 – 2.4.13 Focus Appearance](https://www.w3.org/WAI/WCAG22/Understanding/focus-appearance.html) | Indicatore ≥ perimetro 2 px con cambio di contrasto ≥ 3:1. Myllo: anello ocra 3 px, offset 2 px. |
| [GOV.UK Design System – Text input](https://design-system.service.gov.uk/components/text-input) | Label sempre visibile sopra il campo, hint di una frase, errori specifici («Inserisci…»), `inputmode="decimal"` invece di `type="number"`, `autocomplete` (WCAG 1.3.5), placeholder mai al posto della label. |
| [W3C APG – Dialog (Modal)](https://www.w3.org/WAI/ARIA/apg/patterns/dialogmodal/) | Tab/Shift+Tab ciclano nel dialog, Escape chiude, focus iniziale all’interno (azione meno distruttiva per conferme), focus restituito all’elemento che ha aperto, `aria-modal`, nome da titolo visibile. |
| [NN/g – navigazione mobile](https://www.nngroup.com/articles/find-navigation-mobile-even-hamburger/) | Con 4–5 destinazioni la navigazione visibile batte quella nascosta (uso 89% vs 44%). |
| [Apple HIG – Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars.md) | Tab bar per navigare, non per azioni; sempre visibile; etichette di una parola; non disabilitare tab, spiegare il vuoto. |
| [NN/g – Empty states](https://nngroup.com/articles/empty-state-interface-design) | Comunicare lo stato del sistema, insegnare a cosa serve lo spazio, offrire il percorso diretto (CTA). |
| [web.dev – prefers-color-scheme](https://web.dev/prefers-color-scheme) / [prefers-reduced-motion](https://web.dev/articles/prefers-reduced-motion) | `color-scheme` dichiarato, niente bianco puro su scuro, seguire il sistema con override; ridurre/annullare il movimento. |
| [Software per chi lavora fuori](https://blog.apario.net/on-writing-software-for-people-who-work-outside) | Alto contrasto e testo grande al sole, target larghi, uso con una mano, stato leggibile a colpo d’occhio, offline e salvataggio locale prima dell’invio, errori espliciti con azione. |

Midday è citato in #36 solo come riferimento di sobrietà (pattern, non UI): **non copiare layout, icone o testi di prodotti proprietari**. Hallmark e Impeccable sono strumenti di revisione, non dipendenze runtime: non vanno aggiunti a `package.json`.

---

## 2. Principi

1. **Il cantiere prima dell’ufficio.** Si progetta per un telefono a 390 px, all’aperto, con una mano e i guanti. Il desktop (1440) è un ampliamento: più colonne, non più funzioni.
2. **Una gerarchia per pagina.** Un solo titolo Georgia, una sola azione primaria piena. Tutto il resto è secondario (outline/ghost) o sta in un menu.
3. **Meno tap, nessuna sorpresa.** Default intelligenti, dettagli facoltativi progressivi (disclosure), nessun wizard obbligatorio per chi torna. Ogni passo in più va giustificato.
4. **Lo stato è sempre visibile.** Salvato / in coda / offline / errore sono testi persistenti vicino a ciò che descrivono (InlineStatus), non solo toast. Mai perdere dati senza conferma esplicita.
5. **Numeri da professionista.** Importi e misure in cifre tabulari, allineati a destra, unità sempre esplicite (m², m, h, pz, €), formato italiano (`1.234,50 €`), totale sempre raggiungibile.
6. **Calma, non decorazione.** Superfici piatte su avorio, filetti sottili, petrolio per l’azione, ocra per l’attenzione e il focus. Niente gradienti, ombre pesanti, badge riempitivi, icone senza funzione, card annidate.
7. **Accessibile per costruzione.** Contrasto AA verificato da test, focus visibile ovunque, nomi accessibili stabili, tastiera completa, `prefers-reduced-motion` rispettato, zoom 200% senza perdita.

---

## 3. Voce e microcopy

- **Lingua:** italiano, seconda persona singolare («Crea il primo preventivo»), tono diretto e cordiale, da collega esperto. Nessun «beta», «prova», «demo» in UI.
- **Maiuscole:** *sentence case* ovunque («Nuovo preventivo», non «Nuovo Preventivo»; mai MAIUSCOLO spaziato). Il CSS globale neutralizza `uppercase`/`tracking-wide*` legacy; i testi sorgente vanno comunque corretti nelle epiche.
- **Bottoni:** verbo + oggetto, ≤ 3 parole: «Salva cliente», «Scarica PDF», «Invia preventivo», «Aggiungi stanza». Evitare «OK», «Sì», «Procedi». La CTA di conferma ripete il verbo del titolo del dialog («Eliminare la stanza?» → «Elimina stanza»).
- **Label:** sostantivo breve senza due punti; unità nella label o come suffisso visibile («Superficie pareti (m²)»). Campi facoltativi marcati «(facoltativo)»; non usare asterischi se la maggior parte dei campi è obbligatoria.
- **Hint:** una frase, senza punto finale, sotto la label: «Serve solo se il cliente vuole la fattura».
- **Errori:** cosa è successo + come rimediare, senza colpa: «Inserisci un numero, ad esempio 12,50», «Email non valida: controlla la chiocciola», «Non riesco a salvare. Le modifiche restano su questo telefono: riprova quando torna la rete». Mai «Errore 500», mai solo rosso.
- **Stati vuoti:** cosa è + come si riempie + azione: «Nessun cliente ancora. Aggiungi il primo cliente per preparare un preventivo.» [Nuovo cliente]. Zero risultati ≠ vuoto: «Nessun cliente corrisponde a “rossi”.» [Cancella ricerca].
- **Conferme distruttive:** titolo a domanda con oggetto («Eliminare “Cucina”?»), testo con conseguenza («Le misure e le voci della stanza verranno rimosse dal preventivo.»), bottone «Elimina stanza» (danger), focus iniziale su «Annulla».
- **Salvataggio:** «Nessuna modifica da salvare», «Modifiche non salvate», «Salvataggio…», «Salvato sul dispositivo · 10:42», «Salvato offline · 10:42», «Non salvato · Riprova». La barra di sincronizzazione globale descrive separatamente coda, replay, errori remoti e conferma server.
- **Numeri e date:** `Intl.NumberFormat('it-IT')`, `12,50 m²`, `1.250,00 €`, date `18 dic 2026`; orari 24h. Accettare in input sia `12,50` sia `12.50` (vedi #43).

---

## 4. Token

Sorgente unica: `src/styles/tokens.css` (`:root` chiaro, `html.dark` scuro). Tailwind (`tailwind.config.js`) espone gli stessi valori: nomi semantici (`bg-surface`, `text-ink-muted`, `border-line-strong`, `bg-primary`, `text-danger`…) e le palette legacy (`slate`, `brand`, `amber`, `red`, `emerald`, `white`) **rimappate** sul sistema petrolio/avorio/ocra, così le schermate non ancora ricostruite risultano già coerenti. Codice nuovo: primitivi `components/ui` o classi semantiche; le palette legacy sono solo compatibilità.

### 4.1 Colori semantici e contrasti (calcolati, formula WCAG 2.x)

| Token | Chiaro | Scuro | Uso |
|---|---|---|---|
| `--color-canvas` | `#f6f4ec` | `#0e1c1d` | Sfondo pagina (avorio / petrolio notte) |
| `--color-surface` | `#fffefa` | `#152728` | Pannelli, campi, dialog |
| `--color-print` | `#ffffff` | `#ffffff` | Fondo del logo caricato: il bianco della stampa, uguale nei due temi |
| `--color-sunken` | `#eceee6` | `#1e3435` | Pozzetti, hover, segmented, totale |
| `--color-selected` | `#dce9e3` | `#24433f` | Riga/opzione selezionata |
| `--color-ink` | `#132e2a` | `#eef2ea` | Testo principale |
| `--color-ink-muted` | `#4d605b` | `#aec1bb` | Testo secondario, hint |
| `--color-line` | `#d5dbd3` | `#304546` | Filetti decorativi (non per confini di controlli) |
| `--color-line-control` | `#bac3bd` | `#43595a` | Bordo a riposo di campi, select, bottoni outline, chip (#167) |
| `--color-line-strong` | `#7a8a85` | `#6f8884` | Hover dei controlli, checkbox/radio, enfasi (≥ 3:1) |
| `--color-primary` / `-hover` | `#0f4a42` / `#0a3933` | `#a4d6c6` / `#bee4d7` | Azione primaria (petrolio) |
| `--color-on-primary` | `#fffefa` | `#0a2925` | Testo su primaria |
| `--color-brand` | `#0f4a42` | `#0e1c1d` | Chrome / `theme-color` |
| `--color-brand-surface` / `--color-on-brand` | `#0f4a42` / `#fffefa` | `#13302d` / `#eef2ea` | Pannello introduttivo login |
| `--color-accent` | `#995a1c` | `#eab074` | Ocra: testo/icone di attenzione, step attivo |
| `--color-accent-fill` / `--color-on-accent` | `#e7ae62` / `#132e2a` | `#eab074` / `#1d1408` | Evidenziazione, selezione testo |
| `--color-focus` | `#b0601a` | `#f2b66f` | Anello di focus |
| `--color-danger` / `-surface` | `#a3302b` / `#fbece8` | `#f4a097` / `#3a2220` | Errori, azioni distruttive |
| `--color-success` / `-surface` | `#1d6a48` / `#e5f1e8` | `#93d3ac` / `#1b3a2c` | Esito positivo |
| `--color-warning` / `-surface` | `#855600` / `#faf0d9` | `#ebc271` / `#3a3019` | Attenzione, offline, in coda |
| `--color-info` / `-surface` | `#0f4a42` / `#e3eee9` | `#a4d6c6` / `#1c3734` | Informazioni |
| `--color-overlay` | petrolio 56% | quasi nero 72% | Backdrop dialog |

Bordi dei controlli (#167): a riposo i campi usano `line-control`, più morbido, perché il bordo nero-petrolio a 3.6:1 su tutta la pagina risultava pesante. Il confine del campo resta riconoscibile da etichetta, sfondo `surface` su `canvas` e altezza 48px; in interazione il contrasto sale: hover `line-strong` (≥ 3:1), focus bordo primario + anello `focus` 3px, errore bordo 2px `danger`. Checkbox e radio, che non hanno etichetta dentro il controllo, restano su `line-strong`.

| Coppia | Chiaro | Rapporto | Scuro | Rapporto |
|---|---|---|---|---|
| `ink` su `canvas` | #132e2a / #f6f4ec | 13.1:1 | #eef2ea / #0e1c1d | 15.4:1 |
| `ink` su `surface` | #132e2a / #fffefa | 14.3:1 | #eef2ea / #152728 | 13.7:1 |
| `ink` su `sunken` | #132e2a / #eceee6 | 12.4:1 | #eef2ea / #1e3435 | 11.6:1 |
| `ink-muted` su `canvas` | #4d605b / #f6f4ec | 6.1:1 | #aec1bb / #0e1c1d | 9.3:1 |
| `ink-muted` su `surface` | #4d605b / #fffefa | 6.6:1 | #aec1bb / #152728 | 8.2:1 |
| `ink-muted` su `sunken` | #4d605b / #eceee6 | 5.7:1 | #aec1bb / #1e3435 | 7.0:1 |
| `line-strong` su `surface` (non testo) | #7a8a85 / #fffefa | 3.6:1 | #6f8884 / #152728 | 4.1:1 |
| `line-control` su `surface` (bordo a riposo) | #bac3bd / #fffefa | 1.8:1 | #43595a / #152728 | 2.1:1 |
| `line` su `surface` (decorativo) | #d5dbd3 / #fffefa | 1.4:1 | #304546 / #152728 | 1.5:1 |
| `on-primary` su `primary` | #fffefa / #0f4a42 | 10.0:1 | #0a2925 / #a4d6c6 | 9.6:1 |
| `on-primary` su `primary-hover` | #fffefa / #0a3933 | 12.6:1 | #0a2925 / #bee4d7 | 11.3:1 |
| `primary` su `canvas` | #0f4a42 / #f6f4ec | 9.2:1 | #a4d6c6 / #0e1c1d | 10.8:1 |
| `accent` su `surface` | #995a1c / #fffefa | 5.4:1 | #eab074 / #152728 | 8.1:1 |
| `on-accent` su `accent-fill` | #132e2a / #e7ae62 | 7.3:1 | #1d1408 / #eab074 | 9.5:1 |
| `on-brand` su `brand-surface` | #fffefa / #0f4a42 | 10.0:1 | #eef2ea / #13302d | 12.4:1 |
| `focus` su `canvas` (non testo) | #b0601a / #f6f4ec | 4.2:1 | #f2b66f / #0e1c1d | 9.7:1 |
| `focus` su `surface` (non testo) | #b0601a / #fffefa | 4.6:1 | #f2b66f / #152728 | 8.6:1 |
| `danger` su `surface` | #a3302b / #fffefa | 6.9:1 | #f4a097 / #152728 | 7.6:1 |
| `danger` su `danger-surface` | #a3302b / #fbece8 | 6.1:1 | #f4a097 / #3a2220 | 7.2:1 |
| `success` su `success-surface` | #1d6a48 / #e5f1e8 | 5.6:1 | #93d3ac / #1b3a2c | 7.2:1 |
| `warning` su `warning-surface` | #855600 / #faf0d9 | 5.6:1 | #ebc271 / #3a3019 | 7.7:1 |
| `info` su `info-surface` | #0f4a42 / #e3eee9 | 8.5:1 | #a4d6c6 / #1c3734 | 7.9:1 |
| `ink` su `selected` | #132e2a / #dce9e3 | 11.6:1 | #eef2ea / #24433f | 9.5:1 |

Soglie: testo ≥ 4,5:1 (1.4.3), componenti e focus ≥ 3:1 (1.4.11). `tests/design-system.test.mjs` ricalcola questi rapporti da `tokens.css` e fallisce se una coppia scende sotto soglia o se un tema perde un token.

Palette legacy rimappate (Tailwind): `slate-400` su bianco passa da 2,6:1 a 3,4:1 (solo testo grande/icone), `slate-500` 5,5:1, `slate-600` 7,5:1; in scuro `slate-400` su `slate-900` 4,5:1, `slate-300` 9,9:1. Regola: testo secondario su chiaro mai sotto `slate-500`, su scuro mai sotto `slate-400`.

### 4.2 Tipografia

Work Sans (variabile, locale in `public/assets/fonts`, `font-display: swap`, fallback metrico) per **tutto** l’UI: controlli, label, testo, tabelle, dialog. Georgia solo per titoli con significato (H1 di pagina, titolo dialog, titolo stato vuoto, nome documento). Mai Georgia su bottoni, label o numeri.

| Token | Valore | Ruolo | Peso / interlinea |
|---|---|---|---|
| `--text-caption` | 13px | meta, orari (mai azioni) | 400–500 / 1,35 |
| `--text-small` | 14px | hint, righe secondarie, bottoni | 400–600 / 1,45 |
| `--text-body` | 16px | corpo, input (no zoom iOS) | 400 / 1,5 |
| `--text-lead` | 18px | titolo riga/pannello | 600 / 1,3 |
| `--text-title` | 22px Georgia | titolo dialog/sezione | 400 / 1,3 |
| `--text-headline` | clamp 30→44px Georgia | un H1 per pagina | 400 / 1,15, tracking −0,02/−0,035em |
| `--text-amount` | 24px | totali, tabular | 600–700 |

Pesi: 400 testo, 500 enfasi lieve/nav, 600 label/bottoni/titoli riga, 700 solo totali. `font-black`/`extrabold` sono rimappati a 700. Righe di testo ≤ 65ch. Niente taglie arbitrarie (`text-[10px]` ecc. sono forzate a 13px dal layer globale).

### 4.3 Spaziatura, dimensioni, raggi, elevazione, movimento

- **Spazio (base 4px):** `--space-1` 4 · `-2` 8 · `-3` 12 · `-4` 16 · `-5` 20 · `-6` 24 · `-8` 32 · `-10` 40 · `-12` 48 · `-16` 64. Gap campo→campo 16, sezione→sezione 32, padding pannello 20 (mobile 16).
- **Dimensioni:** `--size-target` 44px (minimo tap), `--size-control` 48px (campi, bottoni principali mobile), `--size-control-lg` 52px (CTA a piena larghezza), `--width-content` 42rem (form), `--width-workspace` 1160px.
- **Raggi:** `--radius-sm` 6 (opzioni interne) · `--radius-md` 8 (controlli) · `--radius-lg` 12 (pannelli, dialog, menu) · `--radius-pill` solo per contatori. Tailwind `rounded-xl/2xl/3xl` → 10/12/16.
- **Elevazione:** piatta. `--shadow-0` none (pannelli), `--shadow-1` (opzione selezionata, sticky), `--shadow-2` (menu, toast), `--shadow-3` (dialog). Tailwind `shadow-*` rimappati; ombre colorate ignorate.
- **Movimento:** `--duration-fast` 120ms (hover/colore), `--duration-base` 180ms (dialog, fade), `--duration-slow` 260ms (sheet); easing `--ease-out` `cubic-bezier(.2,.8,.2,1)`; niente bounce/elastic, spostamenti ≤ 12px. `prefers-reduced-motion: reduce` azzera animazioni e transizioni (globale) e disattiva spinner/skeleton/dialog-in.
- **Z-index:** sticky 40 · menu 60 · dialog 100 · toast 120.
- **Focus:** `outline: 3px solid var(--color-focus); outline-offset: 2px` su `:focus-visible` per button, input, select, textarea, a, summary, `[tabindex]`. Non rimuovere mai l’outline senza sostituto equivalente.

---

## 5. Layout e breakpoint

| Nome | Larghezza | Griglia | Note |
|---|---|---|---|
| `xs` | 320–359 | 1 colonna, margini 16 | verificare: nessuno scroll orizzontale, nav a icone+testo impilati |
| `sm` (riferimento) | 360–599 | 1 colonna, margini 16, gap 16 | CTA primaria a piena larghezza in fondo o sticky; dialog → sheet |
| `md` | 600–979 | 1–2 colonne, margini 24 | campi a coppie (CAP/Città), dialog centrati |
| `lg` | ≥ 980 | contenuto + colonna laterale 30% (riepilogo), max 1160 | nav in header, riepilogo preventivo sticky a destra |

Regole: mobile first (`min-width` media query), container query per liste dense (già in `quote-work-panel`), aree sicure (`--safe-*`) su header/footer fissi, nessuna larghezza fissa > 100%, nomi lunghi con `overflow-wrap:anywhere`, importi `white-space:nowrap`.

---

## 6. Inventario componenti (`components/ui/`)

Import: `import { Button, Dialog, … } from '../../components/ui'` (da `src/components` o `src/pages`; barrel `components/ui/index.ts`, unico punto d'ingresso: i vecchi alias `components/Button.tsx`, `src/components/Button.tsx` e `src/components/ui/NumberInput.tsx` sono stati rimossi in #37). Galleria viva con dati sintetici: `tests/visual/ui-primitives.html` (`?theme=dark`), contratti tastiera/ARIA in `tests/browser/ui-primitives.spec.ts`.

| Componente | API (props principali) | Stati e regole |
|---|---|---|
| **Button** | `variant: primary \| secondary \| outline \| ghost \| danger \| danger-solid`, `size: md (44) \| lg (52)`, `fullWidth`, `loading`, `iconStart`, `iconEnd`, + attributi `<button>`; `type="button"` di default | default / hover / focus-visible / active / disabled (opacità .5) / loading (spinner, `aria-busy`, disabilitato, etichetta visibile). Una sola `primary` per vista. `danger-solid` solo dentro un dialog di conferma. |
| **IconButton** | `label` (obbligatorio → `aria-label`), `icon`, `variant: ghost \| outline \| secondary \| primary \| danger`, `size` | 44×44 (48 con `lg`); icona decorativa. |
| **Field** | `label`, `hint`, `error`, `required`, `optional`, `id`, `children` (elemento o render‑prop che riceve `{id, aria-describedby, aria-invalid, required}`) | collega label/hint/errore; errore con icona e testo (non solo colore), `aria-invalid`. |
| **TextField** / **TextAreaField** | come Field + attributi input; `numeric` → `inputMode="decimal"`, allineamento a destra, cifre tabulari | input 48px, bordo `line-control` a riposo e `line-strong` in hover, focus bordo primario + anello, errore bordo 2px danger, readonly/disabled su `sunken`. Mai `type="number"`; parsing con `src/domain/numberInput` / `NumberInput`. |
| **Select** | come Field + `options: {value,label,disabled?}[]` o `children` | `<select>` nativo (picker di sistema su mobile) con chevron Lucide. |
| **SegmentedControl** | `label`, `hideLabel`, `options: {value,label,icon?,disabled?}[]`, `value`, `onChange` | `role=radiogroup`, un solo tab stop, frecce/Home/End; per 2–4 opzioni brevi (tema, persona/azienda, unità). Oltre 4 → Select. |
| **Card** | `as`, `tone: surface \| sunken`, `padding: none \| md \| lg`, `title`, `headingLevel`, `description`, `actions` | pannello piatto con filetto. **Vietato annidare Card**: dentro si usano divisori e titoli. |
| **Dialog** | `open`, `onClose`, `title`, `description`, `children`, `footer`, `variant: dialog \| sheet`, `size: md \| wide`, `role: dialog \| alertdialog`, `initialFocus`, `dismissible`, `hideCloseButton`, `closeLabel` | `<dialog>` nativo + `showModal()`: top layer, sfondo inerte, `aria-modal`, Tab ciclico, Escape, tap sul backdrop, focus restituito all’opener. `sheet` = bottom sheet sotto 600px. Footer: secondaria prima, primaria ultima. |
| **Menu** | `label` (nome del trigger), `items: {id,label,icon?,onSelect,tone?:'danger',disabled?,separated?}[]`, `trigger?`, `align` | APG menu button: Enter/Spazio/↓ apre sul primo, ↑ sull’ultimo, frecce/Home/End, Escape richiude e rifocalizza, Tab e tap esterno chiudono. Azioni distruttive in fondo, separate. |
| **EmptyState** | `title`, `description`, `icon?`, `action`, `secondaryAction`, `headingLevel`, `align` | titolo Georgia, una CTA. Testi diversi per «vuoto» e «nessun risultato». |
| **InlineStatus** | `tone: info \| success \| warning \| danger \| offline`, `title`, `children`, `action`, `live: polite \| assertive \| off`, `quiet` | `role=status` (polite) o `alert` (danger); icona + testo; `quiet` per «Salvato · 10:42» accanto al bottone. |
| **Skeleton** | `lines` | `aria-hidden`; annunciare il caricamento con InlineStatus. Pulsazione disattivata con reduced motion. |
| **Toast** (react‑hot‑toast) | `toast.success/error(...)` | stile `myllo-toast` globale, in basso al centro sopra la safe area; 4s (errori 6s). Solo eco transitorie: l’esito che conta resta in InlineStatus. |
| **NumberInput** (esistente) | `value`, `onChange`, `emptyValue`, `required` | parsing italiano rigoroso (#43); usare dentro Field. |

Da costruire nelle epiche (specifica qui, implementazione con i primitivi):

- **Lista / riga (ListRow):** riga intera tappabile ≥ 64px, titolo 16–18/600, meta 14 muted su una riga, importo a destra tabulare, chevron solo se apre una pagina, menu ⋮ (Menu) come unico controllo secondario; separatori `line`, niente card per riga su mobile; desktop: tabella con intestazioni reali (`<table>`) per archivio preventivi.
- **Stepper (editor):** 3–4 passi con numero + etichetta, `aria-current="step"`, linea attiva ocra/petrolio; su mobile etichette brevi («Dati», «Lavori», «Note», «Anteprima»), mai scroll orizzontale.
- **Navigazione:** mobile (< 600) **barra inferiore** fissa con 4 destinazioni (Home, Clienti, Preventivi, Impostazioni), icona Lucide 24 + etichetta 12–13px, 56px + safe area, `aria-current="page"`; CTA contestuale «Nuovo preventivo» come bottone primario nella pagina, non come tab. Tablet/desktop: nav orizzontale nell’header (come oggi) con stessa IA. Skip link sempre presente.
- **Barra azioni sticky:** su mobile la CTA principale di un form/editor sta in una barra in basso (`surface`, filetto superiore, padding safe‑area), visibile anche con tastiera aperta.
- **Disclosure:** `<button aria-expanded>` con chevron, 56–64px, titolo + riassunto del contenuto chiuso («Indirizzo, P.IVA — facoltativi»).

---

## 7. Indicazioni per schermata (#37–#46)

**#37 Architettura feature.** Ogni feature importa i primitivi solo da `components/ui`. Eliminare i doppioni `src/components/*` vs `components/*` mantenendo un solo componente per ruolo (i test `design-system` verificano gli alias). Nessun nuovo file CSS per feature con colori propri: solo token.

**#51 Dialoghi accessibili (seconda revisione).** Esiste un solo primitivo modale, `Dialog` (`<dialog>` + `showModal()`), usato da tutti i dialoghi: `ConfirmationModal` (eliminazione, uscita senza salvare, ora anche eliminazione stanza e sconto non valido in `QuoteEditor`, al posto di `window.confirm`), `ModuleLeaveDialog`, `NewQuoteDialog`, `LightCopyDialog`, `LanguageSelectModal` (lingua PDF), `PdfViewerModal`, dialoghi cliente/impostazioni. Contratto: `role=dialog|alertdialog` + `aria-modal`, titolo associato con `aria-labelledby`, focus iniziale (`data-autofocus`/`initialFocus`, azione meno distruttiva), Tab e Shift+Tab confinati, Esc e Indietro chiudono salvo `dismissible={false}` (azione in corso: anche il bottone «Chiudi» è disabilitato), focus restituito al controllo di origine, bottone di chiusura con nome accessibile (`closeLabel`), nessun portal: il dialog nel top layer eredita la classe `.dark` di `<html>`, quindi il tema arriva anche ai dialoghi. Corpo scorrevole e footer fisso (`max-block-size: 100dvh − 32px`): con tastiera virtuale o zoom 200% l’azione di conferma resta raggiungibile. Non creare overlay con `div` e `position: fixed`. Test: `tests/browser/dialogs.spec.ts` (fixture `tests/visual/dialogs.html` e `pdf.html`) copre trap, Esc, ritorno del focus, nome del bottone di chiusura, tema, axe chiaro/scuro, viewport corto con testo 200% e blocco durante un’azione in corso. Restano da verificare a mano: VoiceOver/TalkBack/NVDA e dispositivi fisici (iOS Safari, Android Chrome).

**#38 Archivio clienti.** H1 Georgia «Clienti» + primaria «Nuovo cliente» (mobile: piena larghezza sotto il titolo o nella barra inferiore). Ricerca (TextField con icona, `type="search"`, label visivamente nascosta ma presente) e ordinamento (Select o SegmentedControl «Recenti / A–Z») visibili solo quando esistono clienti. Riga: avatar iniziale solo ≥ 600px, nome 17/600, città · telefono muted, conteggio preventivi a destra, Menu ⋮ con «Chiama», «Scrivi email», separatore, «Elimina cliente» (danger → Dialog alertdialog). Vuoto: EmptyState «Nessun cliente ancora» + «Aggiungi il primo cliente». Zero risultati: «Nessun cliente corrisponde a “…”» + «Cancella ricerca». Scheda cliente: H1 nome, contatti azionabili (`tel:`, `mailto:`) come bottoni outline 44px, elenco preventivi con le stesse righe di #39.

**#39 Archivio preventivi.** Stessa struttura di #38 (coerenza): H1 «Preventivi», primaria «Nuovo preventivo». Riga: oggetto (titolo), cliente · numero · data muted, importo totale a destra tabulare, stato (Bozza/Inviato) come testo con punto colorato, non badge pieno. Filtri tipo (Interni/Esterni/Generico) come SegmentedControl o chip a scelta singola; ordinamento per data reale. Creazione in ≤ 2 passi: Dialog/sheet «Nuovo preventivo» con Select/ricerca cliente esistente oppure «Nuovo cliente» inline (solo nome), poi tipo (SegmentedControl a 3) → editor. Ritorno alla lista con filtri e scroll conservati.

**#40 Form cliente.** Colonna singola max 42rem. Visibili: SegmentedControl «Persona / Azienda», Nome (o Ragione sociale) obbligatorio, Telefono (`type="tel"`, `autocomplete="tel"`), Email (`type="email"`, `autocomplete="email"`, `spellcheck=false`). Tutto il resto in una sola disclosure «Indirizzo e dati fiscali (facoltativi)», senza riquadri annidati. Errori inline con Field al blur e al submit, focus sul primo errore. Duplicato probabile: InlineStatus warning non bloccante con «Apri cliente esistente». Barra azioni sticky: «Annulla» (ghost) + «Salva cliente» (primary lg). Chiusura con modifiche → ConfirmationModal «Uscire senza salvare?».

**#41 Navigazione e IA.** Implementare la nav (sez. 6): barra inferiore su mobile, header su desktop (Home, Clienti e Preventivi accanto al marchio; Impostazioni in fondo, vicino all’icona di sync), 4 voci fisse, mai nascoste o disabilitate. Breadcrumb/indietro testuale («‹ Preventivi» o «‹ Maria Rossi» secondo l’origine, non sempre «Cliente»). Pagina 404/ID non valido = EmptyState con «Torna all’archivio». Guardia bozze con ConfirmationModal. Header sync (`workspace-sync`) resta l’unico indicatore globale di stato rete.

**#42 Home, rivista in #220.** Ordine di lettura: crea, riprendi, fai e controlla. H1 Georgia con saluto breve (dal profilo, mai dati inventati) e «Nuovo preventivo» come unica azione piena, «Nuovo cliente» outline accanto, tutto in un riquadro di benvenuto petrolio (`brand-surface`) con i tratti del marchio sullo sfondo: saluto piccolo, nome dell'azienda come titolo, azione principale in ocra (`accent-fill`). **Sezioni affiancate** (`HomeSections`): «Da fare», «Recenti», «In attesa», «Accettati», una alla volta in un riquadro; si passa con il dito, toccando la linguetta o con le frecce. Le linguette sono pastiglie distanziate, con lo stile della voce attiva del menu; se non ci stanno la fila scorre fino ai bordi dello schermo. Lo scorrimento è quello del browser con punti di aggancio, i riquadri fuori vista sono `inert`, l'altezza segue quello in vista, tornando indietro si ritrova la stessa sezione. Con una sola lista niente linguette. «Da fare»: una riga per preventivo, la più urgente prima, motivo in chiaro, tre righe e poi «Mostra altri»; il numero sulla linguetta è rosso se qualcosa è in ritardo. «Recenti» porta un numero solo se fra i preventivi mostrati ce n'è qualcuno da seguire, e la riga dice perché. Sotto, «Prossimi giorni» (`UpcomingDays`): chiuso all'inizio, poi i richiami e le scadenze dopo oggi divisi per data, tre giorni alla volta; ne arrivano altri scorrendo fino in fondo o con «Mostra altri giorni», e i giorni vuoti non compaiono. Non entrano nel numero della linguetta. «Riprendi», sopra le sezioni: solo se il preventivo non è ancora stato inviato o se lo stato non è noto, tutta la scheda è il link. Se i preventivi da finire sono più di uno si vede solo il primo (l'ultimo aperto), poi «Mostra altro (N)» in testo leggero apre gli altri, al massimo cinque, e «Vedi tutti i preventivi» porta all'archivio. «I tuoi clienti» compare solo finché non c'è un preventivo. **Consigli**: un suggerimento porta sempre l'etichetta «Consiglio» con la lampadina (`TipLabel`), così non sembra una cosa da fare. Sfondo ocra chiaro (`warning-surface`) senza bordo e, in una colonna, una linea che chiude la parte sopra. Primo accesso: riquadro «Primi passi con Myllo» che si apre e si chiude, quattro passi spuntati dai dati dell'account; aperto finché non c'è un preventivo, poi chiuso, sparisce a passi finiti, al terzo preventivo o con «Nascondi».

**#43 Misure e voci lavoro.** Un pannello per stanza, senza card dentro card: titolo stanza + totale m² a destra. Misure con TextField `numeric` + suffisso unità visibile, 48px, coppie larghezza×altezza su 2 colonne anche a 390. SegmentedControl «Pareti e soffitto / Solo pareti / Solo soffitto» (non 3 bottoni che vanno a capo). Calcolo live sotto i campi (InlineStatus `quiet` o riga totale tabulare). Esclusioni (porte/finestre) come righe aggiungibili con IconButton «Rimuovi». Cambio unità (m² → pz → h) con conferma esplicita della quantità (Dialog). Errori numerici locali (Field error) senza alterare l’ultimo valore valido. Duplica/Elimina stanza nel Menu ⋮.

**#44 Editor preventivo.** Stepper 4 passi (Dati → Lavori → Condizioni → Anteprima), stesso percorso per interni/esterni/generico, nascondere ciò che non è pertinente. Totale persistente: mobile barra sticky in basso «Totale 1.250,00 €» + CTA del passo; desktop colonna destra sticky (riepilogo). Sezioni comprimibili con disclosure, autosave con InlineStatus `quiet` «Salvato sul dispositivo · 10:42» nella colonna o «Salvato qui» nella barra mobile (testo completo per lettori di schermo). Rimuovere micro‑label maiuscole e i riquadri tratteggiati: «Nessun modulo selezionato» → EmptyState compatto con «Aggiungi modulo». PDF a un’azione dal riepilogo (primaria «Crea PDF»).

*Implementato (#44):* passi «Dati» (cliente e oggetto, oggetto obbligatorio) → «Lavori» (stanze, facciata o voci + foto e allegati) → «Condizioni» (moduli riutilizzabili e note) → «Riepilogo» (elenco «controlla e modifica» con «Modifica …» per ogni parte, avvisi, consegna con «Invia per email»). Regole pure in `src/domain/quoteSteps.ts` (test `tests/quote-steps.test.mjs`): andare avanti valida i passi lasciati e porta il focus sul campo da correggere (bottoni mai disabilitati per validazione), tornare indietro non blocca mai; il passo raggiunto è ricordato per documento solo sul dispositivo (`myllo:quote-step:<id>`, nessun dato del documento) e alla riapertura non supera un passo che ora blocca. Mobile: barra fissa in basso con totale, stato di salvataggio compatto e «Prosegui»/«Crea PDF»; desktop ≥ 980: colonna destra sticky con importi, sconto, stato e azioni. Importi solo da `domain/quote` (`totals`, `workLine`, `roomRows`). Test browser: `tests/browser/quote-editor-steps.spec.ts`; fixture `tests/visual/quote.html` (`?subject=empty`, `?noemail=1`, `?newquote=1`, `?resume=1`).

**#45, #188, #209 Impostazioni.** `#/impostazioni` è un indice: ricerca in alto, l’impresa in un pannello petrolio (logo o iniziali, nome, cosa manca) e quattro gruppi di voci (I tuoi preventivi, Cosa riceve il cliente, Come usi Myllo, Account e dati), ognuno un blocco di tre o quattro voci su una riga sola: icona, titolo, due o tre parole su cosa è impostato ora e, se serve, «Da completare» o «Da salvare». Ogni voce apre una pagina con un solo argomento (`#/impostazioni/<pagina>`, titoli in `SETTINGS_PAGE_TITLES`): H1, una frase corta, un blocco (`.ui-card`) per argomento, al massimo un form con un solo «Salva». Accanto ai campi (sotto, sul telefono) c’è sempre l’effetto della scelta: testata e fondo del PDF, un totale di esempio, l’email che riceve il cliente (`.settings-split`, `.settings-preview`). La barra `.settings-save--bar` compare solo quando c’è qualcosa da salvare o un esito da dire. Le scelte sì/no usano `Switch` e si applicano subito, senza «Salva»; non stanno mai in un form. «Testi pronti» salva ogni modifica appena fatta. Le schermate a sé (prezzi, testi, aspetto del PDF, dati, eliminati) stanno in `SettingsFrame`, con la stessa barra laterale. Una nuova impostazione entra in una pagina esistente o ne apre una, mai nell’indice, e porta con sé le parole con cui si cerca in `src/components/SettingsPageEntries.ts`. Da 980px le pagine hanno la barra laterale `SettingsNav`, sticky e scorrevole da sola, con `aria-current="page"`; sotto c’è solo il link indietro. La ricerca trova pagine, campi e parole comuni, Invio apre il primo risultato e porta il focus sul campo. Uscire da una pagina con modifiche passa sempre dal dialog del router. Salvataggio esplicito + InlineStatus esito. Un Collaboratore legge i dati dell’impresa ma non li cambia: campi disattivati e una frase che lo dice, mai un salvataggio che il server rifiuterà. «Collaboratori» è sempre nell’indice, anche per chi lavora da solo, e spiega ruoli e invito. Logout (`SignOutButton`): icona in fondo alla barra in alto, a destra di Impostazioni, e bottone outline in Account e accessi; mai primario, chiede conferma solo se la schermata ha modifiche non salvate.

**#46 PDF e anteprima.** Il documento PDF usa la stessa gerarchia: Georgia per intestazione/titolo, Work Sans (o Helvetica jsPDF come fallback dichiarato) per tabelle, cifre tabulari, petrolio solo per filetti e totale, nessun colore di sfondo pieno nelle tabelle. Anteprima in Dialog `size="wide"` (o pagina piena su mobile) con toolbar: primaria «Scarica PDF», secondarie «Invia», «Condividi»; stati di generazione con InlineStatus e Skeleton, errori con «Riprova».

**#47 Salvataggi ed errori.** Un solo punto per classificare e raccontare gli errori: `src/services/errors.ts` (`classifyError`, `errorMessage`) mappa offline, timeout, 401, 403, 404, 409, 429, 4xx di validazione, 5xx, spazio esaurito e nuova versione a messaggi italiani «cosa è successo + cosa fare», mai codici (il codice resta in `UserError.code` per la diagnosi). `saveStatusView` è la stessa proiezione nell’editor e nelle impostazioni: nessuna modifica, bozza non salvata, scrittura in corso, salvataggio locale con orario, salvataggio offline con orario o errore con riprova. Solo il commit locale esplicito aggiorna l’orario: non è una conferma di sincronizzazione. La barra globale rappresenta la coda e l’esito remoto. L’editor segnala anche le bozze dei moduli e lo sconto incompleto; non mostra successo prima della scrittura. Ogni funzione è dentro `FeatureErrorBoundary` (`src/components/ErrorBoundary.tsx`, per route in `App.tsx`): il guscio e la navigazione restano, il messaggio è un InlineStatus danger con «Riprova» (rimonta la funzione) e «Torna alla Home»; gli errori di chunk dopo un deploy passano dal `ChunkErrorBoundary` interno. Test: `tests/errors.test.mjs`, `tests/browser/error-boundary.spec.ts`, `tests/browser/settings.spec.ts`, `tests/browser/quote-editor-steps.spec.ts` (scrittura locale lenta, quota esaurita sintetica, offline, riprova senza perdere input). La sessione reale scaduta e la rete remota richiedono ancora verifica isolata.

**Login/registrazione/recovery (#36 esteso).** Già sui token: mantenere pannello petrolio solo ≥ 820px, form a colonna unica, una primaria, messaggi con `auth-message` (equivalente a InlineStatus).

---

## 8. Checklist di revisione (Hallmark floor + Impeccable audit)

Prima di aprire una PR di schermata:

1. 390 / 768 / 1440 px, chiaro e scuro, con dati lunghi, liste piene e vuote, offline ed errore: nessuno scroll orizzontale, nessun testo tagliato.
2. Un solo H1 Georgia, una sola primaria piena, nessuna eyebrow, nessun maiuscolo spaziato, nessuna card annidata, nessun gradiente/ombra pesante.
3. Tutti i target ≥ 44px, campi ≥ 48px, corpo ≥ 16px, nessun testo < 13px.
4. Tastiera: ordine logico, focus visibile, dialog con trap/Escape/ritorno focus, menu con frecce.
5. Ogni campo con label visibile, hint/errore collegati (`aria-describedby`), errori specifici.
6. Stati: caricamento (Skeleton + annuncio), vuoto (EmptyState), errore (InlineStatus + azione), successo, offline/in coda.
7. `npm test` (guardia token e contrasti), suite browser, revisione visuale prima/dopo con dati sintetici.

---

## 9. Accessibilità

Audit automatico WCAG 2.2 AA (#51): `tests/browser/a11y.spec.ts` esegue axe-core (`@axe-core/playwright`, tag `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`) su ogni fixture di `tests/visual/*.html` (e sulle varianti con query usate dalle altre spec), in tema chiaro e scuro, ai tre viewport del progetto (320, 390, 1280). Zero violazioni attese; in caso di errore il messaggio elenca regola, impatto e selettori.

```
cp playwright.config.ts pw.local.config.ts   # sostituire la porta 4179 con una libera
npx playwright test -c pw.local.config.ts tests/browser/a11y.spec.ts
```

Regole: non disattivare regole axe globalmente; si esclude al massimo un elemento del fixture che non fa parte dell'app, con commento. Il nome accessibile contiene sempre il testo visibile (WCAG 2.5.3): non mettere `aria-label` su link/bottoni con testo, salvo che lo includa. L'audit non sostituisce la prova manuale con tastiera e VoiceOver/NVDA.
