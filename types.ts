export enum SurfaceType {
  WALLS = 'PARETI',
  CEILING = 'SOFFITTO',
  ALL = 'TUTTO'
}

export enum QuoteType {
  INTERNI = 'INTERNI',
  ESTERNI = 'ESTERNI',
  GENERICA = 'GENERICA'
}

/** Door, window or other opening deducted from the wall area (#43). Sizes in metres. */
export interface Opening {
  id: string;
  kind: 'door' | 'window' | 'other';
  width: number;
  height: number;
  count: number;
}

export interface Dimensions {
  length: number;
  width: number;
  height: number;
  /** Openings deducted from the walls in automatic mode; absent on rooms saved before #43. */
  openings?: Opening[];
}

/** Stable work code: what the row is, independent of its (editable, translatable) display name. */
export type WorkKind = 'painting' | 'custom';

export interface ExtraItem {
  id: string;
  /** Display name only: renaming or translating it never changes how the row is priced. */
  name: string;
  /**
   * Work code. Absent on documents saved before #79: it is resolved on read
   * (exact legacy name "Tinteggiatura" → painting) and written on the next save.
   */
  kind?: WorkKind;
  price: number;
  /** Billing type, independent of the work code. `per_m` (linear metres) and `per_piece` (cad.) since #59. */
  type: 'per_sqm' | 'fixed' | 'per_hour' | 'per_m' | 'per_piece';
  appliedSurface?: 'all' | 'walls' | 'ceiling' | 'custom';
  manualArea?: number;
  quantity?: number;
  /** Optional row (#59): offered to the customer, listed apart and left out of the total. */
  optional?: boolean;
}

/** Sync fields of a photo (#61, ADR 0013). Absent on 0.0.3 documents. */
export interface PhotoAttachmentRef {
  /** Set only after the private storage confirmed the file. */
  attachmentId?: string;
  /** Absent = 'client' (printed in the PDF, as before 0.0.4). */
  visibility?: 'client' | 'internal';
  /** «Prima» or «dopo» the work (#61 galleria); absent = not marked. See src/domain/beforeAfter.ts. */
  phase?: 'before' | 'after';
}

export interface ReferencePhoto extends PhotoAttachmentRef {
  id: string;
  /** Empty when the bytes are only on the private storage (see `attachmentId`). */
  dataUrl: string;
  name: string;
  caption?: string;
}

export interface RenderingPhoto extends PhotoAttachmentRef {
  id: string;
  dataUrl: string;
  description?: string;
}

export interface CalculatedRoom {
  id: string;
  name: string;
  surfaceType: SurfaceType;
  priceMode: 'unified' | 'split';
  paintType: string;
  paintCostPerSqm: number;
  ceilingPaintType?: string;
  ceilingPaintCost?: number;
  dimensions: Dimensions;
  areaWalls: number;
  areaCeiling: number;
  totalArea: number;
  extras: ExtraItem[];
  roomTotalCost: number;
  internalNotes?: string;
  clientNotes?: string;
  /** The same notes with their formatting (src/domain/richText.ts); never on the customer page. `internalNotesHtml` never leaves the app. */
  internalNotesHtml?: string;
  clientNotesHtml?: string;
  /** True once the client note has been confirmed for the PDF; absent on legacy rooms (see src/domain/roomNotes.ts). */
  clientNotesReviewed?: boolean;
  referencePhotos?: ReferencePhoto[];
}

export interface CustomModule {
  id: string;
  title?: string;
  content: string;
  /** Quote types the template is offered for; absent or empty means every type ("Tutti i tipi"). */
  appliesTo?: QuoteType[];
  /** Where its copies start in the document. See QuoteModuleInstance. */
  place?: 'end';
}

export interface QuoteModuleInstance {
  id: string;
  /** Original template identifier (origin), absent for custom and legacy modules. */
  templateId?: string;
  title?: string;
  /** Copy of the text: later changes to the origin template never alter it. */
  content: string;
  /** True once the professional changed this copy inside the document. */
  edited?: boolean;
  /** 'end' = printed after the prices. Absent = before them, as always. */
  place?: 'end';
}

export interface WorkItem {
  id: string;
  name: string;
  title?: string;
  price: number;
  /** `per_m` (linear metres) and `per_piece` (cad.) since #59. */
  billing: 'fixed' | 'per_sqm' | 'per_hour' | 'per_m' | 'per_piece';
  qty?: number;
  subtotal?: number;
  /** Optional row (#59): offered to the customer, listed apart and left out of the total. */
  optional?: boolean;
}

export interface ClientInfo {
  id: string;
  name: string;
  address: string;
  city: string;
  zip: string;
  province: string;
  taxId: string;
  email: string;
  phone: string;
  createdAt: string;
  pdfLanguage?: string;
}

export type ClientKind = 'consumer' | 'business';

export interface Quote {
  id: string;
  quoteNumber?: string;
  date: string;
  /** Technical creation instant (ISO); separate from the visible document date. Absent on legacy quotes. */
  createdAt?: string;
  type: QuoteType;
  rooms: CalculatedRoom[];
  discount: number;
  totalCost: number;
  subject?: string;
  customModules?: QuoteModuleInstance[];
  externalArea?: number;
  workItems?: WorkItem[];
  pdfLanguage?: string;
  renderingPhotos?: RenderingPhoto[];
  showImages?: boolean;
  notes?: string;
  /** `notes` with its formatting, printed by the PDF while it says the same words (src/domain/richText.ts). */
  notesHtml?: string;
  /**
   * VAT and commercial conditions (#59). Absent: today's behaviour (`discount`, VAT excluded).
   * Present: it is the only source of the discount (the legacy `discount` is ignored). See src/domain/pricing.ts.
   */
  pricing?: Pricing;
  /** Where the work takes place, when it differs from the customer's address (#62). */
  workSite?: WorkSite;
  /** Print the «Prima e dopo» page in the PDF (#61). Absent = no. See src/domain/beforeAfter.ts. */
  beforeAfterInPdf?: boolean;
  /** Private customer or company/professional: a private one gets the withdrawal page in the PDF. Absent = not chosen yet. */
  clientKind?: ClientKind;
}

/** Stored quote that this app version cannot read safely: shown read-only, never re-saved. */
export interface UnreadableQuote {
  id: string;
  clientId: string;
  quoteNumber?: string;
  createdAt?: string;
  reason: 'future-version' | 'invalid-shape';
  detail: string;
  /** Untouched stored payload, kept for recovery/export. */
  raw: unknown;
}

export interface Client {
  info: ClientInfo;
  quotes: Quote[];
  unreadableQuotes?: UnreadableQuote[];
}

export interface CompanyLogo {
  dataUrl: string;
  width: number;
  height: number;
  mime: 'image/png' | 'image/jpeg';
}

export interface PdfStyle {
  /**
   * Layout. classico: white header; fascia: coloured header band; essenziale: hairlines only, little ink;
   * laterale: coloured side strip, title on the left; centrato: centred header; riquadri: boxes and grid table.
   */
  template: 'classico' | 'fascia' | 'essenziale' | 'laterale' | 'centrato' | 'riquadri';
  /** Accent colour, `#rrggbb`. Texts always use a shade of it that stays readable. */
  color: string;
  /** elegante: serif title; moderno: Work Sans everywhere; tradizionale: serif title, company name and headings. */
  font: 'elegante' | 'moderno' | 'tradizionale';
  logoSize: 's' | 'm' | 'l';
}

export interface CompanySettings {
  name: string;
  address: string;
  city: string;
  vat: string;
  cf: string;
  email: string;
  phone: string;
  website: string;
  disclaimer: string;
  bankInfo?: string;
  savedModules?: CustomModule[];
  footnote?: string;
  pdfLanguage?: string;
  /** Company logo shown in the PDF header (#45). Stored inside the settings JSONB: no migration needed. */
  logo?: CompanyLogo | null;
  /** «Aspetto del PDF»: layout, colour, lettering and logo size of the documents. Absent = the Myllo look. See src/domain/pdfStyle.ts. */
  pdfStyle?: PdfStyle;
  /** 0.0.4 «Documento e condizioni»: starting «Prezzi e IVA» of new quotes (#59). Absent = 0.0.3 behaviour. */
  pricingDefaults?: Pricing;
  /** 0.0.4 «Invio email»: where customer replies go (#60). Absent = the company email. */
  replyTo?: string;
  /** «Stati e richiami»: false hides next steps, reminders and quote states in the whole app. Absent = shown. */
  crm?: boolean;
  /** «Note e attività»: false hides the notes and their tasks in the whole app. Absent = shown. */
  notes?: boolean;
}

// ---------------------------------------------------------------------------
// 0.0.4 contracts. Types only: no behaviour reads or writes them yet.
// Money in these types is integer cents; instants are ISO strings.
// ---------------------------------------------------------------------------

/** Roles offered in the UI: owner (Titolare) and member (Collaboratore). `viewer` is reserved and unused (#55). */
export type WorkspaceRole = 'owner' | 'member' | 'viewer';

export interface Workspace {
  id: string;
  name: string;
  /** Created automatically for a single user; invitations join this same workspace. */
  autoCreated: boolean;
  createdAt: string;
}

/** Stored commercial state (#52). Expiry is computed, archiving is a separate attribute. */
export type QuoteStatus = 'draft' | 'sent' | 'accepted' | 'rejected';

/** What the user sees: `expired` is a sent quote past its validity date, never stored. */
export type QuoteDisplayStatus = QuoteStatus | 'expired';

/** Frozen record of what was sent to the customer (#56). Never edited. */
export interface QuoteRevision {
  id: string;
  quoteId: string;
  versionNo: number;
  /** Document as sent; image bytes are never copied into a snapshot. */
  quote: Quote;
  client: ClientInfo;
  company: CompanySettings;
  totals: QuoteTotalsCents;
  /** App/PDF version that produced the document. */
  renderer: string;
  /** Identifier printed on the PDF (a provisional code when shared before the first sync). */
  printedRef: string;
  /** True when the working copy on the server differed from this snapshot at registration. */
  diverged: boolean;
  pdfAttachmentId?: string;
  createdBy: string;
  createdAt: string;
}

export interface QuoteTotalsCents {
  subtotal: number;
  discount: number;
  net: number;
  vat: number;
  gross: number;
}

/** Usual Italian VAT rates; any other percentage is a custom rate. */
export type VatPresetRate = 22 | 10 | 4;

export type VatSetting =
  | { mode: 'rate'; ratePct: VatPresetRate | number; note?: string }
  /** VAT applies but is not included: «IVA esclusa». */
  | { mode: 'esclusa'; note?: string }
  /** Operation without VAT under the flat-rate scheme (regime forfettario). */
  | { mode: 'forfettario'; note?: string };

export type PricingDiscount =
  | { kind: 'amount'; cents: number }
  | { kind: 'percent'; pct: number };

/** Deposit (acconto); the balance (saldo) is always total minus deposit, never stored. */
export interface PaymentPlan {
  depositPct?: number;
  /** Fixed deposit in cents; when set it wins over `depositPct`. */
  depositCents?: number;
  depositLabel?: string;
  instalments?: string;
  balanceLabel?: string;
}

export interface Pricing {
  vat: VatSetting;
  discount?: PricingDiscount;
  /** «Arrotonda a»: target taxable amount (imponibile) in cents. */
  roundTo?: number;
  validityDays?: number;
  payment?: PaymentPlan;
}

export type CatalogUnit = 'm2' | 'm' | 'h' | 'pz' | 'corpo';

/** Price list entry (#53). Adding it to a quote copies it: later changes never alter documents. */
export interface CatalogItem {
  id: string;
  name: string;
  category: string;
  unit: CatalogUnit;
  priceCents: number;
  /** Internal cost, never shown to the customer. */
  costCents?: number;
  notes?: string;
  /** False: hidden from insertion but kept for history. */
  active: boolean;
  /** How many times it was added to a quote; used entries are deactivated, not deleted. */
  usedCount?: number;
  lastUsedAt?: string;
  createdAt: string;
  updatedAt: string;
}

/** Reusable quote body (#54): no customer, number, date, photos or internal notes. */
export interface QuoteTemplate {
  id: string;
  name: string;
  quoteType: QuoteType;
  content: Pick<Quote, 'subject' | 'rooms' | 'workItems' | 'externalArea' | 'customModules' | 'notes' | 'pricing'>;
  createdAt: string;
  updatedAt: string;
}

export type AttachmentKind = 'reference' | 'rendering' | 'site' | 'revision_pdf' | 'logo';

/** Private file kept outside the quote JSON (#61). URLs are signed on demand, never stored. */
export interface Attachment {
  id: string;
  kind: AttachmentKind;
  mime: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';
  bytes: number;
  sha256: string;
  width?: number;
  height?: number;
  description: string;
  visibleToClient: boolean;
  status: 'pending' | 'ready';
  /** Referenced by a sent revision: never purged. */
  pinned: boolean;
  clientId?: string;
  quoteId?: string;
  createdBy: string;
  createdAt: string;
}

/** Customer link to one revision (#57). The token is returned once on creation and is not part of this record. */
export interface QuoteShare {
  id: string;
  quoteId: string;
  revisionId: string;
  expiresAt: string;
  revokedAt?: string;
  createdBy: string;
  createdAt: string;
  firstViewedAt?: string;
  lastViewedAt?: string;
  viewCount: number;
}

/** Light list row (#58): everything archives need without loading the quote body. */
export interface QuoteSummary {
  id: string;
  clientId: string;
  quoteNumber?: string;
  date: string;
  createdAt?: string;
  updatedAt?: string;
  type: QuoteType;
  subject?: string;
  netCents: number;
  grossCents: number;
  status: QuoteStatus;
  /** Last valid day (YYYY-MM-DD, Europe/Rome). */
  validUntil?: string;
  archivedAt?: string;
  currentVersion?: number;
}

export interface WorkSite {
  address: string;
  city?: string;
  zip?: string;
  province?: string;
  /** Practical notes for the job (access, floor, parking). Internal unless `notesInPdf`. */
  notes?: string;
  /** «Il lavoro è all'indirizzo del cliente»: the typed fields are kept but not used. */
  sameAsClient?: boolean;
  /** The notes are printed in the PDF only when true. */
  notesInPdf?: boolean;
  /** Cantiere this quote belongs to (#62 C2, migration 0016); the address above stays a snapshot. */
  siteId?: string;
}

/** Note of the painter about a customer, one of the cantieri or one of the quotes (table client_notes): never on the document, never seen by the customer. */
export type ClientNoteKind = 'text' | 'heading' | 'subheading' | 'bullet' | 'number' | 'task' | 'callout';
export type NoteMark = 'bold' | 'italic' | 'underline' | 'strike' | 'highlight';
/** A stretch of a line written in the same way. */
export interface NoteRun { text: string; marks?: NoteMark[]; link?: string }
export interface ClientNote {
  id: string;
  clientId: string;
  /** Page of a cantiere of that customer; absent with `quoteId` too = the page of the customer. */
  siteId?: string;
  /** Page of a quote of that customer: never on the quote itself. */
  quoteId?: string;
  kind: ClientNoteKind;
  /** One line of the page, empty for a blank one. */
  text: string;
  /** The same text with its formatting; absent when it has none. */
  runs?: NoteRun[];
  /** Place in the page: lines are read from the smallest. */
  position: number;
  /** Deadline of a task, Italian calendar day (YYYY-MM-DD). */
  dueOn?: string;
  /** Exact time of the deadline, Italian time (HH:MM); absent = that day. */
  dueTime?: string;
  /** Member of the impresa who has to do the task (user id). */
  assignee?: string;
  /** When it was ticked as done; absent = still to do. */
  doneAt?: string;
  createdAt: string;
  updatedAt: string;
}

/** «Cantiere» of a customer (#62 C2, table work_sites). */
export interface Cantiere {
  id: string;
  clientId: string;
  name: string;
  address: string;
  zip?: string;
  city?: string;
  province?: string;
  notes?: string;
  status: 'active' | 'archived';
  createdAt: string;
  updatedAt: string;
}
