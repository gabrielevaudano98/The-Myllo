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
  /** Billing type, independent of the work code. */
  type: 'per_sqm' | 'fixed' | 'per_hour';
  appliedSurface?: 'all' | 'walls' | 'ceiling' | 'custom';
  manualArea?: number;
  quantity?: number;
}

export interface ReferencePhoto {
  id: string;
  dataUrl: string;
  name: string;
}

export interface RenderingPhoto {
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
}

export interface WorkItem {
  id: string;
  name: string;
  title?: string;
  price: number;
  billing: 'fixed' | 'per_sqm' | 'per_hour';
  qty?: number;
  subtotal?: number;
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
}