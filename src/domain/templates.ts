// Templates and duplication (#54). The copy is built from an ALLOW LIST: a field not named here is
// never copied, so a new Quote/Client field cannot leak into a template by accident. Customer
// identity, number, dates, photos and the work site never travel to another document.
import { withoutImages } from './richText.ts';
import type {
  CalculatedRoom, ClientInfo, ExtraItem, Pricing, Quote, QuoteModuleInstance, QuoteTemplate, WorkItem,
} from '../../types.ts';
import { creationStamp, priced, roomTotals } from './quote.ts';
import { normalizeText } from './catalog.ts';

export type TemplateContent = QuoteTemplate['content'];
export type NewId = () => string;
const defaultId: NewId = () => crypto.randomUUID();

export interface CopyOptions {
  /** Room sizes and quantities that depend on them. */
  measures: boolean;
  /** «Note per il cliente» of the rooms. */
  clientNotes: boolean;
  /** Conditions and modules of the document. */
  modules: boolean;
  /** Subject and free notes of the quote: often name the customer, so off unless asked. */
  subject: boolean;
  /** VAT, validity, deposit percentage and payment wording. */
  pricing: boolean;
}
export const DEFAULT_COPY_OPTIONS: CopyOptions = { measures: true, clientNotes: true, modules: true, subject: false, pricing: true };

// ---- Customer data in free text ---------------------------------------------

const COMMON_WORDS = new Set([
  'condominio', 'impresa', 'famiglia', 'signor', 'signora', 'sig', 'sigra', 'dott', 'dottor', 'ing', 'geom', 'arch', 'avv',
  'srl', 'srls', 'spa', 'snc', 'sas', 'della', 'delle', 'dello', 'degli', 'casa', 'studio', 'soc', 'società', 'societa',
  'via', 'viale', 'piazza', 'corso', 'largo', 'vicolo', 'strada', 'ristorante', 'hotel', 'cliente', 'nuovo', 'nuova',
]);

/** Strings that identify the customer: full values plus the single words of the name. */
export function clientNeedles(client: Partial<ClientInfo> | undefined): string[] {
  if (!client) return [];
  const needles = new Set<string>();
  const add = (value: unknown, min = 3) => {
    const text = typeof value === 'string' ? normalizeText(value) : '';
    if (text.length >= min) needles.add(text);
  };
  add(client.name);
  add(client.address, 6);
  add(client.email, 6);
  add(client.taxId, 6);
  add(client.phone, 6);
  // The number as people write it in a note, without the country prefix.
  add((client.phone ?? '').replace(/\D/g, '').replace(/^(00)?39(?=\d{9,10}$)/, ''), 6);
  for (const word of normalizeText(client.name ?? '').split(/[^a-z0-9']+/)) if (word.length >= 3 && !COMMON_WORDS.has(word)) needles.add(word);
  // Street without the house number.
  add((client.address ?? '').replace(/[,\s]*\d+[\s/a-z]*$/i, ''), 8);
  return [...needles];
}

const boundary = /[^a-z0-9]/;
function containsNeedle(haystack: string, needle: string): boolean {
  let at = haystack.indexOf(needle);
  while (at >= 0) {
    const before = haystack[at - 1];
    const after = haystack[at + needle.length];
    if ((!before || boundary.test(before)) && (!after || boundary.test(after))) return true;
    at = haystack.indexOf(needle, at + 1);
  }
  return false;
}

const plain = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&');

export function mentionsClient(text: string | undefined, needles: readonly string[]): boolean {
  if (!text || !needles.length) return false;
  const haystack = normalizeText(plain(text));
  const digits = haystack.replace(/(?<=\d)[\s./-]+(?=\d)/g, '');
  return needles.some(needle => containsNeedle(haystack, needle)
    || (/^\+?[\d\s./-]+$/.test(needle) && digits.includes(needle.replace(/[^\d]/g, ''))));
}

/** A label that must survive (row or room name) loses the words that identify the customer. */
function scrub(text: string, needles: readonly string[], fallback: string): string {
  if (!mentionsClient(text, needles)) return text;
  const words = text.split(/\s+/).filter(word => !mentionsClient(word, needles));
  const result = words.join(' ').replace(/[\s,;:–-]+$/, '').trim();
  return result && !mentionsClient(result, needles) ? result : fallback;
}

// ---- Copy -------------------------------------------------------------------

const num = (value: unknown, fallback = 0) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);
const measured = (billing: WorkItem['billing']) => billing === 'per_sqm' || billing === 'per_m';

interface CopyContext {
  options: CopyOptions;
  needles: readonly string[];
  newId: NewId;
  /** Text left out because it named the customer. */
  omitted: Set<string>;
}

/** Optional free text: dropped entirely (not edited) when it names the customer. */
function freeText(value: string | undefined, label: string, context: CopyContext): string | undefined {
  if (!value?.trim()) return undefined;
  if (mentionsClient(value, context.needles)) { context.omitted.add(label); return undefined; }
  return value;
}

function label(value: string | undefined, fallback: string, what: string, context: CopyContext): string {
  const text = value ?? '';
  const clean = scrub(text, context.needles, fallback);
  if (clean !== text) context.omitted.add(what);
  return clean;
}

function copyExtra(extra: ExtraItem, context: CopyContext): ExtraItem {
  const { measures } = context.options;
  return {
    id: context.newId(),
    name: label(extra.name, 'Lavorazione', 'Nome cliente tolto dalle voci', context),
    ...(extra.kind ? { kind: extra.kind } : {}),
    price: num(extra.price),
    type: extra.type,
    ...(extra.appliedSurface ? { appliedSurface: extra.appliedSurface } : {}),
    ...(measures && extra.manualArea !== undefined ? { manualArea: num(extra.manualArea) } : {}),
    ...(extra.quantity !== undefined ? { quantity: !measures && measured(extra.type) ? 0 : num(extra.quantity, 1) } : {}),
    ...(typeof extra.optional === 'boolean' ? { optional: extra.optional } : {}),
  };
}

function copyRoom(room: CalculatedRoom, context: CopyContext): CalculatedRoom {
  const { measures, clientNotes } = context.options;
  const note = clientNotes ? freeText(room.clientNotes, 'Note per il cliente con il nome del cliente', context) : undefined;
  const openings = measures ? room.dimensions?.openings : undefined;
  const copy: CalculatedRoom = {
    id: context.newId(),
    name: label(room.name, 'Stanza', 'Nome cliente tolto dalle stanze', context),
    surfaceType: room.surfaceType,
    priceMode: room.priceMode,
    paintType: label(room.paintType, '', 'Nome cliente tolto dalle pitture', context),
    paintCostPerSqm: num(room.paintCostPerSqm),
    ...(room.ceilingPaintType !== undefined ? { ceilingPaintType: label(room.ceilingPaintType, '', 'Nome cliente tolto dalle pitture', context) } : {}),
    ...(room.ceilingPaintCost !== undefined ? { ceilingPaintCost: num(room.ceilingPaintCost) } : {}),
    dimensions: {
      length: measures ? num(room.dimensions?.length) : 0,
      width: measures ? num(room.dimensions?.width) : 0,
      height: measures ? num(room.dimensions?.height) : 0,
      ...(openings ? { openings: openings.map(o => ({ id: context.newId(), kind: o.kind, width: num(o.width), height: num(o.height), count: num(o.count, 1) })) } : {}),
    },
    areaWalls: measures ? num(room.areaWalls) : 0,
    areaCeiling: measures ? num(room.areaCeiling) : 0,
    totalArea: measures ? num(room.totalArea) : 0,
    extras: (room.extras ?? []).map(extra => copyExtra(extra, context)),
    roomTotalCost: 0,
    ...(note ? { clientNotes: note, ...(room.clientNotesReviewed !== undefined ? { clientNotesReviewed: room.clientNotesReviewed } : {}) } : {}),
  };
  // A legacy room with only a stored total keeps it; otherwise it follows the copied rows.
  const totalCents = roomTotals({ ...copy, roomTotalCost: measures ? num(room.roomTotalCost) : 0 }).totalCents;
  return { ...copy, roomTotalCost: totalCents / 100 };
}

function copyWorkItem(item: WorkItem, context: CopyContext): WorkItem {
  const { measures } = context.options;
  const title = freeText(item.title, 'Indicazioni di voce con il nome del cliente', context);
  return {
    id: context.newId(),
    name: label(item.name, 'Lavorazione', 'Nome cliente tolto dalle voci', context),
    ...(title ? { title } : {}),
    price: num(item.price),
    billing: item.billing,
    ...(!measures && measured(item.billing) ? { qty: 0 } : item.qty !== undefined ? { qty: num(item.qty, 1) } : {}),
    ...(typeof item.optional === 'boolean' ? { optional: item.optional } : {}),
  };
}

function copyModule(module: QuoteModuleInstance, context: CopyContext): QuoteModuleInstance | null {
  if (mentionsClient(module.title, context.needles) || mentionsClient(withoutImages(module.content ?? ''), context.needles)) {
    context.omitted.add('Moduli con il nome del cliente');
    return null;
  }
  return {
    id: context.newId(),
    ...(module.templateId ? { templateId: module.templateId } : {}),
    ...(module.title !== undefined ? { title: module.title } : {}),
    content: module.content,
    ...(module.edited !== undefined ? { edited: module.edited } : {}),
    ...(module.place ? { place: module.place } : {}),
  };
}

/** Conditions that belong to the work, not to the negotiation with one customer. */
function copyPricing(pricing: Pricing, context: CopyContext): Pricing {
  const { vat, validityDays, payment } = pricing;
  const text = (value: string | undefined) => freeText(value, 'Condizioni con il nome del cliente', context);
  const plan = payment ? {
    ...(payment.depositPct !== undefined ? { depositPct: payment.depositPct } : {}),
    ...(text(payment.depositLabel) ? { depositLabel: payment.depositLabel } : {}),
    ...(text(payment.instalments) ? { instalments: payment.instalments } : {}),
    ...(text(payment.balanceLabel) ? { balanceLabel: payment.balanceLabel } : {}),
  } : {};
  const note = text(vat.note);
  return {
    vat: { mode: vat.mode, ...(vat.mode === 'rate' ? { ratePct: vat.ratePct } : {}), ...(note ? { note } : {}) } as Pricing['vat'],
    ...(validityDays !== undefined ? { validityDays } : {}),
    ...(Object.keys(plan).length ? { payment: plan } : {}),
  };
}

export interface TemplateCopy {
  content: TemplateContent;
  /** What was left out or cleaned because it named the customer, for the preview. */
  omitted: string[];
}

/** Body of a template (or of a copy for another customer). */
export function templateFromQuote(quote: Quote, options: Partial<CopyOptions> = {}, client?: Partial<ClientInfo>, newId: NewId = defaultId): TemplateCopy {
  const context: CopyContext = { options: { ...DEFAULT_COPY_OPTIONS, ...options }, needles: clientNeedles(client), newId, omitted: new Set() };
  const subject = context.options.subject ? freeText(quote.subject, 'Oggetto con il nome del cliente', context) : undefined;
  const notes = context.options.subject ? freeText(quote.notes, 'Note con il nome del cliente', context) : undefined;
  const modules = context.options.modules
    ? (quote.customModules ?? []).map(module => copyModule(module, context)).filter((module): module is QuoteModuleInstance => !!module)
    : [];
  const content: TemplateContent = {
    ...(subject ? { subject } : {}),
    rooms: (quote.rooms ?? []).map(room => copyRoom(room, context)),
    ...(quote.workItems ? { workItems: quote.workItems.map(item => copyWorkItem(item, context)) } : {}),
    ...(quote.externalArea !== undefined && context.options.measures ? { externalArea: num(quote.externalArea) } : {}),
    ...(modules.length ? { customModules: modules } : {}),
    ...(notes ? { notes } : {}),
    ...(quote.pricing && context.options.pricing ? { pricing: copyPricing(quote.pricing, context) } : {}),
  };
  return { content, omitted: [...context.omitted] };
}

export function buildTemplate(quote: Quote, name: string, options: Partial<CopyOptions> = {}, client?: Partial<ClientInfo>,
  extra: { id?: string; now?: Date } = {}): QuoteTemplate {
  const stamp = (extra.now ?? new Date()).toISOString();
  return {
    id: extra.id ?? crypto.randomUUID(), name: name.trim(), quoteType: quote.type,
    content: templateFromQuote(quote, options, client).content, createdAt: stamp, updatedAt: stamp,
  };
}

/** A new draft from a template body: fresh ids, today's date, no number, totals recomputed. */
export function quoteFromTemplate(template: Pick<QuoteTemplate, 'quoteType' | 'content'>, options: { id?: string; now?: Date; newId?: NewId } = {}): Quote {
  const newId = options.newId ?? defaultId;
  const context: CopyContext = { options: { ...DEFAULT_COPY_OPTIONS, subject: true }, needles: [], newId, omitted: new Set() };
  const { content } = template;
  const quote: Quote = {
    id: options.id ?? newId(),
    ...creationStamp(options.now),
    type: template.quoteType,
    rooms: (content.rooms ?? []).map(room => copyRoom(room, context)),
    discount: 0,
    totalCost: 0,
    ...(content.subject ? { subject: content.subject } : {}),
    ...(content.workItems ? { workItems: content.workItems.map(item => copyWorkItem(item, context)) } : {}),
    ...(content.externalArea !== undefined ? { externalArea: content.externalArea } : {}),
    ...(content.customModules ? { customModules: content.customModules.map(m => copyModule(m, context)!) } : {}),
    ...(content.notes ? { notes: content.notes } : {}),
    ...(content.pricing ? { pricing: structuredClone(content.pricing) } : {}),
  };
  return priced(quote);
}

/**
 * «Duplica preventivo». For the same customer the discount, work site, language and internal notes
 * stay; for another customer nothing that names the source customer is copied.
 */
export function duplicateQuote(quote: Quote, target: { sameClient: boolean; sourceClient?: Partial<ClientInfo>; options?: Partial<CopyOptions> },
  extra: { id?: string; now?: Date; newId?: NewId } = {}): Quote {
  const newId = extra.newId ?? defaultId;
  const options = { ...DEFAULT_COPY_OPTIONS, subject: target.sameClient, ...target.options };
  const { content } = templateFromQuote(quote, options, target.sameClient ? undefined : target.sourceClient, newId);
  const copy = quoteFromTemplate({ quoteType: quote.type, content }, { ...extra, newId });
  if (!target.sameClient) return copy;
  const notes = new Map(copy.rooms.map((room, index) => [room.id, quote.rooms[index]?.internalNotes]));
  return priced({
    ...copy,
    discount: quote.discount,
    rooms: copy.rooms.map(room => (notes.get(room.id) ? { ...room, internalNotes: notes.get(room.id) } : room)),
    ...(copy.pricing && quote.pricing ? { pricing: structuredClone(quote.pricing) } : {}),
    ...(quote.workSite ? { workSite: { ...quote.workSite } } : {}),
    ...(quote.pdfLanguage ? { pdfLanguage: quote.pdfLanguage } : {}),
  });
}

/** Title for a copy to another customer: the same one, or empty when it names the first customer or the job's address. */
export function copyTitle(quote: Pick<Quote, 'subject' | 'workSite'>, client?: Partial<ClientInfo>): string {
  const title = quote.subject?.trim() ?? '';
  return mentionsClient(title, [...clientNeedles(client), ...clientNeedles({ address: quote.workSite?.address })]) ? '' : title;
}

/** «Soggiorno (copia)», «Soggiorno (copia 2)»… */
export function copyName(name: string, taken: readonly string[]): string {
  const base = name.replace(/\s*\(copia(?: \d+)?\)$/i, '');
  const used = new Set(taken.map(normalizeText));
  for (let n = 1; ; n++) {
    const candidate = `${base} (copia${n > 1 ? ` ${n}` : ''})`;
    if (!used.has(normalizeText(candidate))) return candidate;
  }
}

/** «Duplica stanza» inside the same quote: same works, sizes and notes; photos stay on the original. */
export function duplicateRoom(room: CalculatedRoom, taken: readonly string[] = [], newId: NewId = defaultId): CalculatedRoom {
  const { referencePhotos: _photos, ...rest } = structuredClone(room);
  return {
    ...rest,
    id: newId(),
    name: copyName(room.name, taken),
    extras: rest.extras.map(extra => ({ ...extra, id: newId() })),
    dimensions: { ...rest.dimensions, ...(rest.dimensions.openings ? { openings: rest.dimensions.openings.map(o => ({ ...o, id: newId() })) } : {}) },
  };
}

export interface TemplateSummary { rooms: string[]; works: string[]; modules: string[] }

/** «Cosa verrà copiato». */
export function summarizeContent(content: TemplateContent): TemplateSummary {
  const works = new Set<string>();
  for (const room of content.rooms ?? []) for (const extra of room.extras ?? []) works.add(extra.name);
  for (const item of content.workItems ?? []) works.add(item.name);
  return {
    rooms: (content.rooms ?? []).map(room => room.name),
    works: [...works].filter(Boolean),
    modules: (content.customModules ?? []).map(module => module.title || 'Modulo senza titolo'),
  };
}

export const TEMPLATE_NAME_MAX = 120;

/** Error of a template name, or null when it can be saved (same limit as the database, 0007). */
export function templateNameError(name: string, others: readonly Pick<QuoteTemplate, 'name'>[] = []): string | null {
  const trimmed = name.trim();
  if (!trimmed) return 'Scrivi un nome.';
  if (trimmed.length > TEMPLATE_NAME_MAX) return `Al massimo ${TEMPLATE_NAME_MAX} caratteri.`;
  if (others.some(other => normalizeText(other.name) === normalizeText(trimmed))) return 'Hai già un modello con questo nome.';
  return null;
}

/** Same template with a new name; the content is never touched. */
export function renamedTemplate(template: QuoteTemplate, name: string, now: Date = new Date()): QuoteTemplate {
  return { ...template, name: name.trim().slice(0, TEMPLATE_NAME_MAX), updatedAt: now.toISOString() };
}
