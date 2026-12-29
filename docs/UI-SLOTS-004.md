# Contratto di slot UI per la 0.0.4

Stato: proposta del pacchetto P0-D (21 dicembre 2026), da accettare con un commento del thread di redesign sulla issue #76. Destinatari: il thread che ridisegna **scheda cliente, editor del preventivo e barra superiore**, e i pacchetti 0.0.4 che costruiscono i componenti. Decisioni di riferimento: [ADR 0011](adr/0011-impresa-e-ruoli.md), [ADR 0012](adr/0012-revisioni-e-stato.md), [ADR 0013](adr/0013-allegati-e-area-cliente.md), [PLAN-004](PLAN-004.md), [DESIGN-SYSTEM](DESIGN-SYSTEM.md).

## Perché esiste

Il valore visibile della 0.0.4 sta in componenti che vanno montati proprio nelle schermate che il redesign sta rifacendo (R-20 della revisione avversaria). Per non dover reintegrare tutto dopo, il redesign **prevede ora le posizioni** e i pacchetti 0.0.4 **costruiscono componenti autonomi** con le props qui sotto. Il montaggio effettivo lo fa un solo pacchetto (P3-A, onda 3) dopo il merge del redesign e di PR #190.

## Regole comuni

1. **Divisione dei file.** Il thread di redesign possiede `Header.tsx`, `ClientDetails.tsx`, `QuoteEditor.tsx`, `QuoteStepper`, `QuoteReviewStep`, `QuoteSummaryBar`, `QuoteWorkItems`, `QuoteDetailsStep`, `RoomForm` e `room-form/`, `RenderingPhotosSection`, `quote-editor.css`, `workspace.css`. I pacchetti 0.0.4 **non li toccano** e creano solo file nuovi. PR #190 possiede `SettingsPage.tsx`, `SettingsNav.tsx`, `StoragePanel.tsx`, `settings.css`, `tokens.css`.
2. **Il redesign riserva la posizione, non lo spazio.** Per ogni slot il layout prevede un punto di inserimento marcato con un commento `{/* SLOT-004: <id> */}` (o un wrapper con `data-slot="<id>"` se serve al CSS). Quando il componente non rende nulla, **non deve restare spazio vuoto**, bordo o titolo orfano.
3. **Componenti di presentazione.** Props in ingresso, callback in uscita; nessun accesso diretto a `db.ts`, `offline.ts` o alla rete. I dati arrivano da hook dei pacchetti (`useQuoteStatus`, `useQuoteRevisions`, `useCatalogSearch`, `useAttachments`, `useTodos`, `useMembers`, …) chiamati dalla pagina che monta. Così il redesign può provarli con fixture visive senza backend.
4. **`null` vuol dire «non disponibile», e allora non si vede nulla.** Ogni slot riceve `null` (o una prop `available: false`) quando il server non ha ancora la migrazione, il flag è spento o la funzione non esiste in questa build: in quel caso il componente restituisce `null`. Il redesign può quindi montare tutto subito senza cambiare il comportamento di oggi.
5. **Chi lavora da solo non vede nulla di nuovo che riguardi l'impresa.** Collaboratori, «creato da», «inviato da», «Cambia impresa» compaiono solo con almeno due membri o due imprese. Le funzioni per tutti (stato, revisioni, prezzi/IVA, condivisione, listino, foto, indirizzo del lavoro, Da fare) seguono la regola 4 e i propri stati vuoti.
6. **Design system.** Primitivi di `components/ui` (Button, IconButton, Field, NumberInput, SegmentedControl, Menu, Dialog, InlineStatus, EmptyState, Card). Bersagli ≥ 44 px (48 per le azioni principali), importi in cifre tabulari allineati a destra, formato `1.234,50 €`, un'azione primaria piena per vista, niente card dentro card, focus ocra visibile, `prefers-reduced-motion`, tema scuro. Mobile 390 px prima di tutto, poi 768 e 1280/1440.
7. **Tipi.** I tipi di dominio canonici (`QuoteStatus`, `Pricing`, `CatalogItem`, `Attachment`, `QuoteRevision`, `WorkspaceRole`, `QuoteSummary`, …) sono aggiunti a `types.ts` da P0-A; le interfacce qui sotto sono le **props dei componenti** e usano forme di vista derivate. Se `types.ts` diverge, vince `types.ts` per i dati e questo documento si aggiorna per le props, nello stesso PR.
8. **Mappa delle feature.** Ogni file nuovo va assegnato in `docs/feature-map.json` (ADR 0010) dal pacchetto che lo crea.
9. **Testi.** Le parole del mestiere (sezione finale). I testi qui sono quelli da usare; varianti si concordano sulla issue, non nel codice.

## Mappa degli slot

| Id slot | Componente | File | Pacchetto | Dove si monta | Visibile a chi lavora da solo |
|---|---|---|---|---|---|
| `quote-status` | `QuoteStatusChip` | `src/components/QuoteStatusChip.tsx` | P1-C | testata dell'editor accanto al numero; righe di preventivo in scheda cliente e archivio | sì (da quando la 0005 è applicata) |
| `quote-revisions` | `QuoteRevisions`, `RevisionEditNotice` | `src/components/QuoteRevisions.tsx` | P1-C | passo di riepilogo dell'editor, sotto il riepilogo; avviso in testata | sì, solo dopo il primo invio |
| `quote-pricing` | `PricingPanel`, `PricingSummary` | `src/components/PricingPanel.tsx` | P1-D | riepilogo dell'editor (sostituisce l'attuale campo sconto); `PricingSummary` nella barra del totale | sì |
| `quote-share` | `QuoteShareBar` | `src/components/QuoteShareBar.tsx` | P2-A (helper `src/services/shareLinks.ts`) | fondo del passo di riepilogo, al posto dei pulsanti di invio attuali | sì |
| `quote-delivery` | `DeliveryTimeline` | `src/components/DeliveryTimeline.tsx` | P2-B | riepilogo, sotto la barra di condivisione | sì, solo dopo un invio email |
| `row-catalog` | `CatalogPicker`, `SaveToCatalogButton` | `src/components/CatalogPicker.tsx` | P2-C | campo «Aggiungi voce» delle voci (Generico, Esterni, extra di stanza); azione per riga | sì |
| `photos` | `AttachmentUploader`, `AttachmentThumb` | `src/components/AttachmentUploader.tsx`, `src/components/AttachmentThumb.tsx` | P2-E | sezione note e foto della stanza; sezione rendering | sì |
| `work-site` | `WorkSiteFields` | `src/components/WorkSiteFields.tsx` | P3-C | passo «Dettagli» dell'editor, sotto l'oggetto | sì, chiuso per impostazione predefinita |
| `home-todo` | `TodoList`, `HomeStats` | `src/components/TodoList.tsx`, `src/components/HomeStats.tsx` | P3-B | Home, sotto «Riprendi» | sì, solo se c'è qualcosa da fare |
| `settings-collaborators` | `CollaboratorsSection` | `src/components/CollaboratorsSection.tsx` | P2-D | Impostazioni, gruppo «La tua impresa» (dopo PR #190) | una sola voce in Impostazioni |
| `header-*` | nessun componente nuovo in barra; `WorkspaceMenuItem`, dati coda foto | `src/components/WorkspaceMenu.tsx` | P2-D, P2-E | menu del profilo; indicatore di sincronizzazione esistente | no |

## Slot

### `quote-status` — stato nella testata del preventivo

```ts
export type QuoteStatus = 'draft' | 'sent' | 'accepted' | 'rejected';
export type RejectReason = 'price' | 'timing' | 'competitor' | 'postponed' | 'other';

export interface QuoteStatusView {
  status: QuoteStatus;
  /** Calcolato dal dominio (Europe/Rome): status === 'sent' e validità superata. */
  expired: boolean;
  /** Data e ora ISO dell'ultimo invio, se inviato. */
  sentAt?: string;
  /** YYYY-MM-DD, fine giornata italiana. */
  validUntil?: string;
  /** Ultima revisione inviata, per «rev. 2». */
  lastSentRevisionNo?: number;
  /** La copia di lavoro differisce dall'ultima revisione inviata. */
  unsentChanges: boolean;
  /** «Togli dalla lista». */
  archived: boolean;
  /** Accettato o rifiutato dal cliente tramite il link. */
  byClient?: boolean;
}

export interface QuoteStatusChipProps {
  /** null = server senza migrazione 0005: non rende nulla. */
  view: QuoteStatusView | null;
  size?: 'sm' | 'md';
  /** Assente = sola lettura (righe di lista, ruolo viewer). */
  onMark?: (to: 'accepted' | 'rejected', reason?: RejectReason) => void;
  onRenew?: () => void;
  onArchive?: (archived: boolean) => void;
  disabled?: boolean;
}
```

- **Posizione.** Editor: sulla stessa riga del numero e del nome cliente, non in una riga a sé. Liste (scheda cliente, archivio): dopo l'oggetto, `size="sm"`, senza `onMark`.
- **Testi.** «Bozza», «Inviato · 5 giorni fa», «Accettato», «Accettato dal cliente», «Rifiutato», «Scaduto il 15 gen». Con `onMark`, il chip apre un `Menu`: «Segna come accettato», «Segna come rifiutato» (poi motivo facoltativo a scelte rapide), «Rinnova validità» se scaduto, «Togli dalla lista».
- **Colori.** Bozza neutra, Inviato petrolio, Accettato verde semantico, Rifiutato e Scaduto ocra/attenzione; mai solo colore: sempre testo.
- **Vuoto/nascosto.** `view === null` → nulla. Nessuno stato «Pronto», nessuna timeline.
- **Principi.** Lo stato cambia da solo quando l'utente agisce (invio, condivisione, link, scadenza): all'utente resta al massimo un tap.

### `quote-revisions` — sezione Revisioni e avviso di modifica

```ts
export type SendChannel = 'email' | 'whatsapp' | 'link' | 'pdf' | 'manual';

export interface QuoteRevisionItem {
  id: string;
  revisionNo: number;
  sentAt: string;
  channel: SendChannel;
  /** Identificativo stampato sul PDF (può essere provvisorio se inviato offline). */
  printedRef: string;
  numberPending: boolean;
  netCents: number;
  grossCents: number | null;
  /** Es. «IVA 10% inclusa», «IVA esclusa», «Senza IVA – forfettario». */
  vatLabel: string;
  hasStoredPdf: boolean;
  acceptedByClient?: boolean;
  /** Mostrato solo se l'impresa ha ≥ 2 membri. */
  sentByName?: string;
}

export interface QuoteRevisionsProps {
  revisions: QuoteRevisionItem[] | 'loading' | 'offline' | 'error' | null;
  showAuthor: boolean;
  onOpenPdf: (revisionId: string) => void;
  onRetry?: () => void;
}

export interface RevisionEditNoticeProps {
  /** null o unsentChanges false → nulla. */
  view: Pick<QuoteStatusView, 'status' | 'sentAt' | 'lastSentRevisionNo' | 'unsentChanges'> | null;
  /** true se il cliente ha accettato una revisione e ci sono modifiche in corso. */
  acceptedWhileEditing?: boolean;
}
```

- **Posizione.** `QuoteRevisions` nel riepilogo, sotto prezzi e condivisione, come disclosure «Revisioni (3)» chiusa per impostazione predefinita; ogni riga: «rev. 2 · Inviata il 12 dic · WhatsApp · 2.540,00 € IVA 10% inclusa · Apri PDF». `RevisionEditNotice` in testata dell'editor, sotto il titolo, come `InlineStatus` di attenzione.
- **Testi avviso.** «Questo preventivo è stato inviato il 12 dic. Le modifiche creano la revisione 2; il cliente ha ancora la revisione 1 finché non invii di nuovo.» Con accettazione: «Il cliente ha accettato la rev. 1: le modifiche in corso non sono state accettate.»
- **Offline senza PDF in cache.** «Il PDF di questa revisione si apre quando torni online.» Revisione inviata senza numero: «inviata senza numero (offline)».
- **Vuoto/nascosto.** Lista vuota o `null` → nulla (mai un titolo «Revisioni» vuoto). Caricamento pigro: i dati si chiedono solo quando si apre la disclosure.
- **Principi.** Le versioni nascono all'invio, non per scelta: niente «versione», «snapshot», «draft/final», nessun selettore di versione nell'editor.

### `quote-pricing` — pannello Prezzi e IVA

```ts
// Dati: `Pricing` di types.ts (vince types.ts, regola 7). Vista: `PricingTotals` di src/domain/pricing.ts,
// sempre `pricingTotals(quotePricing(quote), quote.pricing)`: il componente non fa conti.
import type { Pricing } from '../../types';
import type { PricingField, PricingTotals } from '../domain/pricing';

export interface PricingPanelProps {
  value: Pricing;                 // vat { mode: 'rate' | 'esclusa' | 'forfettario', ratePct?, note? }, discount { kind: 'amount', cents } | { kind: 'percent', pct },
                                  // roundTo (imponibile obiettivo in centesimi, solo per difetto), validityDays, payment { depositPct | depositCents, instalments, depositLabel, balanceLabel }
  totals: PricingTotals;          // subtotal/optional/discount/rounding/net/vat/gross/deposit/balance in centesimi, validUntil, totalLabel, vatRowLabel, vatLabel, vatNote, depositLabel, balanceLabel
  /** Predefiniti da Impostazioni › Documento e condizioni. */
  defaults: Pricing;
  onChange: (next: Pricing) => void;
  errors?: Partial<Record<PricingField, string>>; // da pricingErrors(pricingInput(quote))
  readOnly?: boolean;
  defaultOpen?: boolean;
}

export interface PricingSummaryProps {
  totals: PricingTotals | null;
  onOpen?: () => void;
}
// Al primo montaggio su un preventivo senza `pricing`: initialPricing(quote.discount, defaults) sposta lo sconto in euro.
```

- **Posizione.** `PricingPanel` nel riepilogo, dove oggi c'è il campo sconto; `PricingSummary` nella barra del totale sempre raggiungibile (mobile: barra in basso).
- **Struttura.** Una riga chiusa che riassume («IVA esclusa · validità 30 giorni»); aperta: IVA (Select «IVA applicata / IVA esclusa, da aggiungere / Senza IVA — regime forfettario» e, con IVA applicata, SegmentedControl 22% · 10% · 4% · Altra: il SegmentedControl regge al massimo 4 opzioni), Sconto (€/%), Arrotonda a, Acconto % alla conferma, Rate/SAL a testo, Saldo, Validità in giorni con data calcolata. Riepilogo: «Imponibile · IVA 10% · Totale IVA inclusa · Acconto alla conferma · Saldo a fine lavori»; le voci facoltative compaiono a parte: «Opzionale: non compreso nel totale».
- **Vuoto/nascosto.** Con i predefiniti di oggi (`excluded`, nessuno sconto) mostra «Prezzi IVA esclusa» e il totale come ora: un preventivo 0.0.3 appare identico. `readOnly` per documenti in sola lettura.
- **Testo forfettario predefinito.** «Operazione senza applicazione dell'IVA ai sensi dell'art. 1, commi 54–89, L. 190/2014 (regime forfettario)», modificabile, con nota «verifica con il tuo commercialista». L'app non suggerisce l'aliquota in base al tipo di lavoro.
- **Principi.** Il totale davanti al cliente non ha ambiguità: stessa cifra e stessa etichetta IVA in editor, PDF, email e link.

### `quote-share` — barra «WhatsApp · Copia link · Email»

```ts
export type ShareChannel = 'whatsapp' | 'copy' | 'email';

export type ShareOutcome =
  | { kind: 'shared'; needsConfirmation: boolean }  // canale esterno: chiedere «L'hai mandato?»
  | { kind: 'sent' }                                // email accettata dal provider
  | { kind: 'cancelled' }
  | { kind: 'error'; message: string; retry?: boolean };

export interface QuoteShareBarProps {
  /** Area cliente attiva (0008 + flag). false → WhatsApp condivide il PDF, «Copia link» nascosto. */
  linkAvailable: boolean;
  online: boolean;
  /** Blocchi di invio (controlli di consegna): mostra il motivo, non disabilita in silenzio. */
  blocked?: { message: string; onFix?: () => void };
  busy?: ShareChannel | null;
  hasClientPhone: boolean;
  hasClientEmail: boolean;
  onShare: (channel: ShareChannel) => Promise<ShareOutcome>;
  /** Dopo un canale esterno: «Sì, l'ho mandato» → revisione registrata e stato Inviato. */
  onConfirmSent: (channel: ShareChannel) => void | Promise<ShareNotice | void>;
  /** Per «Rimanda»/«Ricordami» proposto dopo l'invio (slot home-todo). */
  onRemindLater?: (days: 3 | 7) => void;
}
```

- **Posizione.** Fondo del riepilogo, al posto dei pulsanti di invio attuali; su mobile barra in basso con tre pulsanti di uguale larghezza. Ordine fisso **WhatsApp · Copia link · Email**, stessa evidenza (nessuno dei tre è il primario pieno della pagina: la barra è l'azione primaria).
- **Comportamento.** Dopo WhatsApp o Copia link: dialog breve «L'hai mandato al cliente?» (Sì / Non ancora) e, se sì, proposta «Ricordami di richiamare tra 3 / 7 giorni». Con il link attivo il dialog chiede «Attivare il link per il cliente?»: il link si apre solo dopo la conferma e la barra dice se è attivo, in attesa di sincronizzazione o rifiutato dal server. Offline: Copia link consentito con «Il cliente lo vedrà dopo la sincronizzazione»; Email in coda con «Verrà inviato alla connessione». Senza telefono del cliente WhatsApp apre la scelta del contatto.
- **Vuoto/nascosto.** Mai nascosta nel riepilogo; prima dell'area cliente si comporta come oggi (PDF + email).
- **Principi.** WhatsApp è un canale di serie; ogni promessa è vera («Inviato» solo dopo conferma, «Consegnato» solo dal provider).

### `quote-delivery` — cronologia invio email

```ts
export interface DeliveryEvent {
  id: string;
  to: string;           // indirizzo mascherato per la vista, es. «mario@…»
  at: string;
  state: 'sending' | 'delivered' | 'bounced' | 'failed';
  reason?: string;      // «indirizzo inesistente»
}
export interface DeliveryTimelineProps {
  events: DeliveryEvent[] | null;
  onFixEmail?: () => void;
  onResend?: () => void;
}
```

Righe «Inviato a mario@… 12 dic 10:14 → Consegnato» oppure «Non consegnato: indirizzo inesistente — Correggi email e reinvia». Vuoto o `null` → nulla. Mai «bounce», «webhook», «delivered».

### `row-catalog` — ricerca nel listino quando si aggiunge una riga

```ts
export type Billing = 'fixed' | 'per_sqm' | 'per_hour' | 'per_m' | 'per_piece';

export interface CatalogItemView {
  id: string;
  name: string;
  description?: string;
  billing: Billing;
  priceCents: number;
  category?: string;
}

export interface CatalogPickerProps {
  query: string;
  onQueryChange: (q: string) => void;
  /** null = listino non disponibile (0007 assente): si comporta come il campo libero di oggi. */
  results: CatalogItemView[] | 'loading' | null;
  /** Crea la riga copiando nome, descrizione, unità e prezzo (snapshot: poi è indipendente). */
  onPick: (item: CatalogItemView) => void;
  /** «Aggiungi "<testo>" come voce libera». */
  onAddFree: (name: string) => void;
  listId: string;
}

export interface SaveToCatalogButtonProps {
  /** null = listino non disponibile → nulla. */
  state: 'idle' | 'saving' | 'saved' | 'exists' | null;
  onSave: () => void;
}
```

- **Posizione.** Sostituisce l'input «Aggiungi voce» di voci generiche, Esterni ed extra di stanza; `SaveToCatalogButton` nel menu azioni della riga («Salva nei miei prezzi»).
- **Comportamento.** Combobox accessibile (ARIA APG): risultati mentre si scrive, «€ 7,00/m²», categoria in piccolo; Invio sul primo risultato; voce dal listino in ≤ 3 tocchi. Dopo la modifica di un prezzo di listino: «I preventivi già fatti non cambiano».
- **Vuoto/nascosto.** Listino vuoto o `null`: nessun invito a «compilare il catalogo», il campo resta quello libero di oggi; la prima «Salva nei miei prezzi» fa nascere il listino.
- **Unità.** «m²», «ml», «ora», «cad.», «a corpo».
- **Principi.** Il riuso batte la compilazione; il primo preventivo resta sotto i 5 minuti.

### `photos` — foto con stato di caricamento

```ts
export type UploadState = 'local' | 'queued' | 'waiting-network' | 'uploading' | 'ready' | 'failed' | 'deleted';

export interface AttachmentView {
  id: string;
  name: string;
  /** URL locale (blob) o firmato; assente se non ancora disponibile su questo dispositivo. */
  thumbUrl?: string;
  caption: string;
  visibility: 'client' | 'internal';
  state: UploadState;
  error?: string;
}

export interface AttachmentUploaderProps {
  kind: 'reference' | 'rendering';
  items: AttachmentView[];
  /** false = storage non attivo: foto solo su questo dispositivo, come oggi, con una nota discreta. */
  storageAvailable: boolean;
  quota?: { usedBytes: number; limitBytes: number } | null;
  onAdd: (files: File[]) => void;
  onCaptionChange: (id: string, caption: string) => void;
  onVisibilityChange: (id: string, visibility: 'client' | 'internal') => void;
  onRemove: (id: string) => void;
  onRetry: (id: string) => void;
  onOpen?: (id: string) => void;
  onReorder?: (ids: string[]) => void;
  disabled?: boolean;
}

export interface AttachmentThumbProps {
  item: AttachmentView;
  onOpen: () => void;
  onRetry?: () => void;
}
```

- **Posizione.** Dentro la disclosure note e foto della stanza (foto del sopralluogo, predefinito «Solo per te») e nella sezione rendering (predefinito «Visibile al cliente»).
- **Stati.** Miniatura con etichetta: «In caricamento 40%», «In attesa di rete», «Caricata», «Non caricata — Riprova», «In coda», «Solo su questo dispositivo», «Eliminata». Nessuna foto bloccante: l'editor resta usabile durante 20 caricamenti. Quota: «Hai usato 1,2 GB di 5 GB».
- **Montaggio (P3-A).** `thumbUrl` è un URL `blob:` o firmato, non un data URL (con 20 foto blocca il rendering). La sincronizzazione è `startPhotoSync` di `src/services/attachments/migrator.ts` (passare `isBusy`/`onBusyLink` per il preventivo aperto); le foto nuove si preparano con `preparePhotos` e si aggiungono al documento; prima del PDF si chiama `resolvePdfImages(quote, pdfImageSources(userId))`.
- **Vuoto/nascosto.** Nessuna foto → solo «Aggiungi foto» (fotocamera o galleria). `storageAvailable` falso → comportamento di oggi.
- **Barra superiore.** Il conteggio della coda («3 foto in caricamento») entra nel testo dell'indicatore di sincronizzazione **esistente** (vedi `header-*`), non in un nuovo badge.
- **Principi.** Offline è normale: la foto è salvata sul telefono e si carica dopo.

### `work-site` — indirizzo del lavoro (#62 ridotta)

```ts
// `WorkSite` di types.ts (regola 7): address, zip?, city?, province?, notes? (piano, citofono, chiavi,
// parcheggio), sameAsClient?, notesInPdf? (le note si stampano solo se true).

export interface WorkSiteFieldsProps {
  value: WorkSite | undefined;
  /** Indirizzo del cliente su una riga, per «uguale al cliente». */
  clientAddress: string;
  onChange: (next: WorkSite) => void;
  readOnly?: boolean;
}
```

- **Posizione.** Passo «Dettagli», sotto l'oggetto. Chiuso: solo il pulsante «Aggiungi luogo dei lavori». Aperto: casella «Il lavoro è all'indirizzo del cliente» (non spuntata), indirizzo, indicazioni sul posto, «Stampa le indicazioni nel PDF» e «Apri in Mappe».
- **Vuoto/nascosto.** `value` assente = uguale al cliente: nessun campo in più, nessun passaggio in più. Il PDF stampa «Luogo dei lavori» solo se diverso dal cliente.
- **Testi.** «Indirizzo del lavoro», «Indicazioni sul posto (piano, citofono, accesso)», «Apri in Mappe». Mai «cantiere» come entità separata in 0.0.4.

### `home-todo` — «Da fare» e tre numeri in Home

```ts
export type TodoKind = 'follow-up' | 'expiring' | 'undelivered' | 'accepted';

export interface TodoItem {
  id: string;
  kind: TodoKind;
  quoteId: string;
  clientName: string;
  subject?: string;
  /** YYYY-MM-DD in ora italiana. */
  dueOn: string;
  overdue: boolean;
  /** Es. «Richiama Rota · inviato 7 giorni fa», «Scade tra 2 giorni», «1 email non consegnata». */
  label: string;
}

export interface TodoListProps {
  /** null = funzione non disponibile; [] = niente da fare → nulla. */
  items: TodoItem[] | null;
  onOpen: (quoteId: string) => void;
  onSnooze: (id: string, until: 'tomorrow' | '3d' | string) => void;
  onDone: (id: string) => void;
  onAddToCalendar?: (id: string) => void;
}

export interface HomeStatsProps {
  stats: {
    drafts: number;
    awaiting: number;
    oldestAwaitingDays?: number;
    acceptedThisMonth: { count: number; netCents: number };
  } | null;
  onOpen: (filter: 'drafts' | 'awaiting' | 'accepted-month') => void;
}
```

- **Realizzazione (P3-B, vale al posto delle props qui sopra).** Home sopra «Riprendi»: `HomeStats` con «In attesa di risposta», «Accettati negli ultimi 30 giorni», «Da richiamare oggi» (ogni numero apre il suo elenco sotto la striscia; da «In attesa» si imposta il richiamo a 3 o 7 giorni), poi `TodoList` («Da richiamare», «Scadono entro 3 giorni», «Email non consegnate»). Importi per base IVA dichiarata al cliente, mai sommati fra basi diverse. Il montaggio di `QuoteShareBar.onRemindLater` è `stageFollowUp(quoteId, followUpIn(days), userId)` (`src/services/outbox/followUpOps.ts`).
- **Rivisto in #220.** `TodoList` è un elenco unico (`todoRows`: una riga per preventivo, la più urgente prima); con `items` vuoto dice «Niente da fare oggi». `HomeStats` mostra un solo stato per volta (`kind`: in attesa o accettati), con importi e basi IVA, in una sezione affiancata di `HomeSections`; il numero sta sulla linguetta.
- **Vuoto/nascosto.** `items` `null` → nessuna sezione. `HomeStats` con zero dati non mostra «0 €» in grande: o nulla (account nuovo, c'è già «Per iniziare») o un invito. «Accettati questo mese» sempre su imponibile con «IVA esclusa». Mai «fatturato», «pipeline», «conversione».
- **Comportamento.** «Rimanda» (domani, tra 3 giorni, scegli data); «Aggiungi al calendario» scarica un `.ics`. Accettato o Rifiutato chiude da solo il richiamo; un preventivo che scade entro 3 giorni compare senza promemoria manuale. Il fuso non si mostra.

### `settings-collaborators` — Collaboratori in Impostazioni

```ts
export type MemberRole = 'owner' | 'member'; // UI: «Titolare» | «Collaboratore»; 'viewer' riservato, mai mostrato

export interface MemberView {
  userId: string;
  displayName: string;
  email?: string;
  role: MemberRole;
  isMe: boolean;
  joinedAt: string;
}

export interface InviteView {
  id: string;
  label: string;
  expiresAt: string;
  createdAt: string;
}

export interface CollaboratorsSectionProps {
  /** false = inviti non abilitati (flag server/versione minima): la sezione non rende nulla. */
  available: boolean;
  myRole: MemberRole;
  companyName: string;
  members: MemberView[];
  invites: InviteView[];
  onCreateInvite: (label: string) => Promise<{ url: string } | { error: string }>;
  onShareInvite: (url: string, channel: ShareChannel) => void;
  onRevokeInvite: (id: string) => Promise<void>;
  /** Mostra prima quante modifiche locali perderà la persona e cosa succede ai suoi preventivi. */
  onRemoveMember: (userId: string) => Promise<void>;
  onLeave?: () => Promise<void>;
}
```

- **Posizione.** Gruppo «La tua impresa › Collaboratori» nella nuova navigazione di Impostazioni (PR #190); montaggio in P3-A.
- **Titolare da solo.** Una riga «Lavori con altre persone? Invita un collaboratore» e il pulsante «Invita»: niente elenco vuoto, niente parola «workspace».
- **Con collaboratori.** Elenco con «Titolare»/«Collaboratore», «Togli accesso» con conferma onesta («L'accesso ai dati si chiude subito; la sessione sul suo dispositivo si chiude alla prossima connessione. I preventivi che ha creato restano all'impresa.»). Inviti attivi con scadenza e «Revoca». Il Collaboratore vede l'elenco in sola lettura e «Esci dall'impresa».
- **Invito.** Etichetta («Laura ufficio»), poi WhatsApp · Copia link · Email e l'avviso «Mandalo solo alla persona che vuoi invitare: chi lo apre per primo entra. Scade tra 7 giorni.»

### `header-*` — barra superiore

La 0.0.4 **non aggiunge elementi permanenti** alla barra superiore che il redesign sta riorganizzando.

```ts
/** Dati in più per l'indicatore di sincronizzazione esistente in Header. */
export interface UploadQueueSummary {
  pending: number;
  waitingNetwork: boolean;
  failed: number;
}

export interface WorkspaceMenuItemProps {
  /** Rende la voce solo se length ≥ 2. */
  workspaces: { id: string; name: string; active: boolean; pendingChanges: number }[];
  onSwitch: (id: string) => void; // con conferma se ci sono modifiche in attesa
}
```

- L'indicatore di sincronizzazione esistente aggiunge al suo testo le foto in coda («2 modifiche e 3 foto da sincronizzare»); con `pending === 0` non cambia nulla.
- «Cambia impresa» è una voce del menu del profilo, solo con almeno due imprese (R-45). Nessun selettore in barra.
- Il banner «Nuova versione pronta — Aggiorna quando hai finito» (P1-F) vive in `AppLayout` sotto la barra, non nella barra.

## Fixture visive richieste

Ogni componente fornisce gli stati per le prove visive del montaggio (P3-A rigenera le baseline una volta sola): `quote-status` (ciascuno stato, scaduto, modifiche non inviate, null), `quote-revisions` (vuoto, 1, 4, offline, inviata senza numero), `quote-pricing` (predefinito 0.0.3, 10% con acconto, forfettario con voce facoltativa, errore), `quote-share` (senza link, con link, offline, bloccato, conferma), `row-catalog` (null, vuoto, risultati, nessun risultato), `photos` (vuoto, coda mista, quota quasi piena, storage assente), `work-site` (uguale al cliente, diverso), `home-todo` (null, vuoto, con scaduti), `settings-collaborators` (solo, con membri, collaboratore). Larghezze 320/390/768/1280, chiaro e scuro, axe pulito.

## Principi UX dall'ICP (sintesi di `02-icp.md` §6)

1. Chi lavora da solo non si accorge delle funzioni per le imprese.
2. Lo stato cambia da solo quando l'utente agisce; al massimo un tap di conferma.
3. Le revisioni nascono all'invio, non per scelta.
4. Il totale davanti al cliente non ha ambiguità; l'aliquota la sceglie l'impresa.
5. WhatsApp è un canale di serie: WhatsApp, Copia link, Email con la stessa evidenza.
6. Il riuso batte la compilazione; il primo preventivo resta sotto i 5 minuti.
7. In cantiere offline è normale: salvataggio locale, coda visibile ma discreta, mai un aggiornamento o un login a metà modifica.
8. Parole del mestiere: sopralluogo, luogo dei lavori, a corpo, m², ml, cad., ora, IVA 10%/22%, acconto alla conferma, saldo a fine lavori, validità dell'offerta, revisione. Mai workspace, snapshot, draft/final, pipeline, webhook, bounce, PWA.
9. Il marchio dell'artigiano viene prima di quello di Myllo.
10. Ogni promessa è vera e verificabile: «Consegnato» dal provider, «Aperto» dal link, «Accettato online» con l'avviso che non è firma digitale.

## Rientri del 24/12/2026 (#62, #61, #66, #54)

Componenti pronti e schermate già raggiungibili per indirizzo; il montaggio nei file degli altri thread è una riga ciascuno.

| Id slot | Componente / schermata | Dove si monta | Montaggio |
|---|---|---|---|
| `client-sites` | `CantiereList` (`src/components/CantiereList.tsx`), schermata `#/clienti/:id/cantieri` | `ClientDetails`, sotto i dati del cliente | `const sites = useWorkSites()` e `<CantiereList sites={sites.sites.filter(s => s.clientId === client.info.id)} state={sites.state} fresh={sites.fresh} quoteCounts={…quotesOfSite} onOpen={s => navigate({ name: 'site', clientId, siteId: s.id })} onAdd={sites.canWrite ? () => navigate({ name: 'client-sites', clientId }) : undefined} />`; `null` senza 0016 |
| `quote-site` | `linkQuoteToSite(quote, site)` (`src/domain/workSites.ts`) | `QuoteDetailsStep`, sopra `WorkSiteFields` | un `Select` «Cantiere» con i cantieri attivi del cliente; alla scelta `onChange(linkQuoteToSite(quote, site))`, «Nessuno» = `linkQuoteToSite(quote, null)` |
| `photo-phase` | `PhotoPhaseToggle` (`src/components/BeforeAfterGallery.tsx`) | riga della foto in `room-form` e `RenderingPhotosSection` | `<PhotoPhaseToggle label={caption} value={photo.phase} onChange={phase => update(setPhotoPhase(quote, key, phase))} />` |
| `quote-photos` | schermata `#/preventivi/:id/foto` | editor, sezione foto o menu del preventivo | `navigate({ name: 'quote-photos', quoteId })`, testo «Prima e dopo» |
| `pdf-before-after` | `beforeAfterPdfPage(quote)` (`src/domain/beforeAfter.ts`) | `pdfService`, dopo gli allegati | se non `null`: titolo tradotto come gli altri, una riga per coppia (prima a sinistra, dopo a destra, nome della stanza sopra); byte come `resolvePdfImages` (dataUrl, altrimenti `attachmentId`) |
| `home-andamento` | schermata `#/andamento` (solo Titolare) | `HomeStats`, sotto i tre numeri | link «Vedi andamento» → `navigate({ name: 'stats' })`, visibile se `useRole().isOwner` |
