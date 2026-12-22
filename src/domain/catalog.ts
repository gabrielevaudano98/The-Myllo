// «I miei prezzi» (#53): pure rules of the price list. An entry added to a quote is COPIED into a
// row (name, unit, price): no reference is kept, so later price changes never alter a document.
import type { CatalogItem, CatalogUnit, ExtraItem, WorkItem } from '../../types.ts';
import { parseCsv, parseItalianNumber, toCsv } from './csv.ts';

export const CATALOG_CATEGORIES = [
  { value: 'tinteggiatura', label: 'Tinteggiatura' },
  { value: 'rasatura', label: 'Rasatura' },
  { value: 'decorazione', label: 'Decorazione' },
  { value: 'facciate', label: 'Facciate' },
  { value: 'preparazione', label: 'Preparazione' },
  { value: 'protezioni', label: 'Protezioni' },
  { value: 'manodopera', label: 'Manodopera' },
  { value: 'altro', label: 'Altro' },
] as const;
export type CatalogCategory = typeof CATALOG_CATEGORIES[number]['value'];

export const CATALOG_UNITS: readonly { value: CatalogUnit; label: string }[] = [
  { value: 'm2', label: 'm²' },
  { value: 'm', label: 'ml' },
  { value: 'h', label: 'ora' },
  { value: 'pz', label: 'cad.' },
  { value: 'corpo', label: 'a corpo' },
];

export const MAX_NAME = 200;
export const MAX_NOTES = 2000;
/** Same bound as the database check. */
export const MAX_CENTS = 100_000_000_000;

export const categoryLabel = (value: string) => CATALOG_CATEGORIES.find(c => c.value === value)?.label ?? 'Altro';
export const unitLabel = (unit: CatalogUnit) => CATALOG_UNITS.find(u => u.value === unit)?.label ?? unit;

export type RowBilling = WorkItem['billing'];
const BILLING: Record<CatalogUnit, RowBilling> = { m2: 'per_sqm', m: 'per_m', h: 'per_hour', pz: 'per_piece', corpo: 'fixed' };
export const billingOfUnit = (unit: CatalogUnit): RowBilling => BILLING[unit];
export const unitOfBilling = (billing: RowBilling): CatalogUnit =>
  (Object.keys(BILLING) as CatalogUnit[]).find(unit => BILLING[unit] === billing) ?? 'corpo';

/** «€ 7,00/m²», «€ 350,00 a corpo». */
export function priceLabel(priceCents: number, unit: CatalogUnit): string {
  const euros = `€ ${(priceCents / 100).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' as never })}`;
  return unit === 'corpo' ? `${euros} a corpo` : `${euros}/${unitLabel(unit)}`;
}

/** Accent, case and apostrophe insensitive text for matching. */
export const normalizeText = (text: string) =>
  text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’`´]/g, "'").replace(/\s+/g, ' ').trim();

/** Active entries matching every typed word; most used first among equal matches. */
export function searchCatalog(items: readonly CatalogItem[], query: string, options: { limit?: number; includeInactive?: boolean } = {}): CatalogItem[] {
  const needle = normalizeText(query);
  const words = needle ? needle.split(' ') : [];
  const ranked: { item: CatalogItem; rank: number }[] = [];
  for (const item of items) {
    if (!options.includeInactive && !item.active) continue;
    const name = normalizeText(item.name);
    const all = `${name} ${normalizeText(categoryLabel(item.category))} ${normalizeText(item.notes ?? '')}`;
    if (!words.every(word => all.includes(word))) continue;
    const rank = !needle || name.startsWith(needle) ? 0 : words.every(word => ` ${name}`.includes(` ${word}`)) ? 1 : 2;
    ranked.push({ item, rank });
  }
  ranked.sort((a, b) => a.rank - b.rank
    || (b.item.usedCount ?? 0) - (a.item.usedCount ?? 0)
    || (b.item.lastUsedAt ?? '').localeCompare(a.item.lastUsedAt ?? '')
    || a.item.name.localeCompare(b.item.name, 'it'));
  const sorted = ranked.map(entry => entry.item);
  return options.limit === undefined ? sorted : sorted.slice(0, options.limit);
}

/** Entry with the same name and unit (accent/case insensitive). */
export const findExisting = (items: readonly CatalogItem[], name: string, unit: CatalogUnit): CatalogItem | undefined =>
  items.find(item => item.unit === unit && normalizeText(item.name) === normalizeText(name));

/** A used entry is deactivated (kept), never deleted. */
export const isUsed = (item: CatalogItem) => (item.usedCount ?? 0) > 0;

/** New generic/external work row: an independent copy of the price list entry. */
export function toWorkItem(item: CatalogItem, id: string, qty = 1): WorkItem {
  return { id, name: item.name, price: item.priceCents / 100, billing: billingOfUnit(item.unit), qty };
}

/** New extra row of a room: an independent copy of the price list entry. */
export function toExtraItem(item: CatalogItem, id: string): ExtraItem {
  const type = billingOfUnit(item.unit);
  return {
    id, name: item.name, kind: 'custom', price: item.priceCents / 100, type,
    ...(type === 'per_sqm' ? { appliedSurface: 'all' as const } : { quantity: 1 }),
  };
}

/** View shape of the `row-catalog` slot (docs/UI-SLOTS-004.md). */
export interface CatalogItemView {
  id: string;
  name: string;
  description?: string;
  billing: RowBilling;
  priceCents: number;
  category?: string;
}
export const toView = (item: CatalogItem): CatalogItemView => ({
  id: item.id, name: item.name, billing: billingOfUnit(item.unit), priceCents: item.priceCents,
  category: categoryLabel(item.category), ...(item.notes ? { description: item.notes } : {}),
});

export interface CatalogDraft {
  name: string;
  category: string;
  unit: CatalogUnit;
  priceCents: number;
  costCents?: number;
  notes?: string;
}

/** Draft from a quote row («Salva nei miei prezzi»). The customer and quantities are not read. */
export function draftFromRow(row: { name: string; price: number; billing?: RowBilling; type?: RowBilling }, category: CatalogCategory = 'altro'): CatalogDraft {
  return { name: row.name.trim(), category, unit: unitOfBilling(row.billing ?? row.type ?? 'fixed'), priceCents: Math.round((Number(row.price) || 0) * 100) };
}

export type CatalogFieldErrors = Partial<Record<'name' | 'unit' | 'price' | 'cost' | 'notes', string>>;
const validCents = (value: number) => Number.isSafeInteger(value) && value >= 0 && value <= MAX_CENTS;

export function validateDraft(draft: CatalogDraft): CatalogFieldErrors {
  const errors: CatalogFieldErrors = {};
  if (!draft.name.trim()) errors.name = 'Scrivi il nome della lavorazione.';
  else if (draft.name.trim().length > MAX_NAME) errors.name = `Il nome può avere al massimo ${MAX_NAME} caratteri.`;
  if (!CATALOG_UNITS.some(u => u.value === draft.unit)) errors.unit = 'Scegli l’unità.';
  if (!validCents(draft.priceCents)) errors.price = 'Inserisci un prezzo, ad esempio 7,50.';
  if (draft.costCents !== undefined && !validCents(draft.costCents)) errors.cost = 'Inserisci un costo, ad esempio 4,00.';
  if ((draft.notes ?? '').length > MAX_NOTES) errors.notes = `Le note possono avere al massimo ${MAX_NOTES} caratteri.`;
  return errors;
}

const cleanCategory = (value: string): CatalogCategory =>
  CATALOG_CATEGORIES.some(c => c.value === value) ? value as CatalogCategory : 'altro';

/** New or edited entry. `previous` keeps identity, state and usage. */
export function buildItem(draft: CatalogDraft, options: { id?: string; previous?: CatalogItem; now?: Date } = {}): CatalogItem {
  const stamp = (options.now ?? new Date()).toISOString();
  const { previous } = options;
  const notes = (draft.notes ?? '').trim();
  return {
    id: previous?.id ?? options.id ?? crypto.randomUUID(),
    name: draft.name.trim(),
    category: cleanCategory(draft.category),
    unit: draft.unit,
    priceCents: draft.priceCents,
    ...(draft.costCents !== undefined ? { costCents: draft.costCents } : {}),
    ...(notes ? { notes } : {}),
    active: previous?.active ?? true,
    ...(previous?.usedCount ? { usedCount: previous.usedCount } : {}),
    ...(previous?.lastUsedAt ? { lastUsedAt: previous.lastUsedAt } : {}),
    createdAt: previous?.createdAt ?? stamp,
    updatedAt: stamp,
  };
}

// ---- Import / export (#65, price list part) ---------------------------------

type Column = 'name' | 'unit' | 'price' | 'category' | 'cost' | 'notes';
const HEADERS: Record<Column, readonly string[]> = {
  name: ['nome', 'voce', 'lavorazione', 'descrizione', 'articolo'],
  unit: ['unita', "unita'", 'um', 'u.m.', 'u.m', 'unita di misura', 'misura'],
  price: ['prezzo', 'prezzo unitario', 'prezzo (€)', 'prezzo €', 'prezzo euro', 'importo'],
  category: ['categoria', 'capitolo', 'gruppo'],
  cost: ['costo', 'costo interno', 'costo (€)'],
  notes: ['note', 'nota', 'annotazioni'],
};
const UNIT_ALIASES: Record<CatalogUnit, readonly string[]> = {
  m2: ['m2', 'm²', 'mq', 'metro quadro', 'metri quadri', 'metro quadrato'],
  m: ['m', 'ml', 'mt', 'metro', 'metri', 'metro lineare', 'metri lineari'],
  h: ['h', 'ora', 'ore'],
  pz: ['pz', 'pz.', 'pezzo', 'pezzi', 'cad', 'cad.', 'cadauno', 'n', 'n.', 'nr', 'nr.'],
  corpo: ['corpo', 'a corpo', 'ac', 'a.c.', 'forfait', 'forfettario'],
};

export function parseUnit(text: string): CatalogUnit | null {
  const value = normalizeText(text.replace(/²/g, '2'));
  if (!value) return null;
  const found = (Object.keys(UNIT_ALIASES) as CatalogUnit[])
    .find(unit => UNIT_ALIASES[unit].some(alias => normalizeText(alias.replace(/²/g, '2')) === value));
  return found ?? null;
}

export function parseCategory(text: string): CatalogCategory {
  const value = normalizeText(text);
  const exact = CATALOG_CATEGORIES.find(c => c.value === value);
  if (exact) return exact.value;
  return CATALOG_CATEGORIES.find(c => c.value !== 'altro' && value.startsWith(c.value))?.value ?? 'altro';
}

export interface ImportError { line: number; message: string; name?: string }
export interface ImportRow { line: number; draft: CatalogDraft }
export interface CatalogImportPreview {
  rows: ImportRow[];
  errors: ImportError[];
  /** Missing required columns: nothing can be imported. */
  fileError?: string;
}

export const MAX_IMPORT_ROWS = 2000;

/** Parse a price list file. Never partial per row: a row is either valid or reported. */
export function previewImport(text: string, existing: readonly CatalogItem[] = []): CatalogImportPreview {
  const table = parseCsv(text);
  const headerAt = table.findIndex(row => row.some(cell => cell.trim()));
  if (headerAt < 0) return { rows: [], errors: [], fileError: 'Il file è vuoto.' };
  const header = table[headerAt].map(cell => normalizeText(cell));
  const columns = {} as Record<Column, number>;
  for (const column of Object.keys(HEADERS) as Column[]) {
    // The first alias present wins: «Nome» is preferred over «Descrizione».
    columns[column] = HEADERS[column].map(alias => header.indexOf(alias)).find(index => index >= 0) ?? -1;
  }
  // A «Descrizione» column beside «Nome» is the long text of the entry.
  if (columns.notes < 0 && header.includes('descrizione') && columns.name !== header.indexOf('descrizione')) columns.notes = header.indexOf('descrizione');
  const missing = ([['name', 'Nome'], ['unit', 'Unità'], ['price', 'Prezzo']] as const).filter(([column]) => columns[column] < 0).map(([, label]) => label);
  if (missing.length) return { rows: [], errors: [], fileError: `Nel file mancano le colonne: ${missing.join(', ')}. La prima riga deve contenere i titoli.` };
  if (table.length - headerAt - 1 > MAX_IMPORT_ROWS) return { rows: [], errors: [], fileError: `Il file ha troppe righe: il massimo è ${MAX_IMPORT_ROWS}.` };

  const rows: ImportRow[] = [];
  const errors: ImportError[] = [];
  const seen = new Set(existing.map(item => `${item.unit}|${normalizeText(item.name)}`));
  table.slice(headerAt + 1).forEach((cells, index) => {
    if (!cells.some(cell => cell.trim())) return;
    const line = headerAt + index + 2;
    const cell = (column: Column) => (columns[column] >= 0 ? (cells[columns[column]] ?? '').trim() : '');
    const name = cell('name');
    const fail = (message: string) => errors.push({ line, message, ...(name ? { name } : {}) });
    if (!name) return fail('Manca il nome.');
    const unit = parseUnit(cell('unit'));
    if (!unit) return fail(cell('unit') ? `Unità non riconosciuta: «${cell('unit')}». Usa m², ml, ora, cad. o a corpo.` : 'Manca l’unità.');
    const price = parseItalianNumber(cell('price'));
    if (price === null) return fail(cell('price') ? `Prezzo non valido: «${cell('price')}».` : 'Manca il prezzo.');
    const cost = cell('cost') ? parseItalianNumber(cell('cost')) : undefined;
    if (cost === null) return fail(`Costo non valido: «${cell('cost')}».`);
    const draft: CatalogDraft = {
      name, unit, category: parseCategory(cell('category')), priceCents: Math.round(price * 100),
      ...(cost !== undefined ? { costCents: Math.round(cost * 100) } : {}),
      ...(cell('notes') ? { notes: cell('notes') } : {}),
    };
    const problem = Object.values(validateDraft(draft))[0];
    if (problem) return fail(problem);
    const key = `${unit}|${normalizeText(name)}`;
    if (seen.has(key)) return fail('Già presente nel listino: non viene importata di nuovo.');
    seen.add(key);
    rows.push({ line, draft });
  });
  return { rows, errors };
}

const EXPORT_HEADER = ['Nome', 'Categoria', 'Unità', 'Prezzo', 'Costo', 'Note'];

export function exportCatalogCsv(items: readonly CatalogItem[]): string {
  return toCsv([EXPORT_HEADER, ...items.map(item => [
    item.name, categoryLabel(item.category), unitLabel(item.unit), item.priceCents / 100,
    item.costCents === undefined ? '' : item.costCents / 100, item.notes ?? '',
  ])], { decimals: 2 });
}

/** «Scarica modello»: header and two example rows. */
export const importTemplateCsv = () => toCsv([
  EXPORT_HEADER,
  ['Tinteggiatura lavabile pareti', 'Tinteggiatura', 'm²', 7.5, '', 'Due mani a rullo'],
  ['Rimozione carta da parati', 'Preparazione', 'a corpo', 250, '', ''],
], { decimals: 2 });
