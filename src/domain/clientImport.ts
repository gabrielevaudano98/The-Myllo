// Import of customers from a CSV file or the phone's address book (#65). Pure: reading, column
// mapping, per-row checks, duplicate assistance and the list of changes to stage. Nothing is written
// here, and an unreadable file yields no rows at all.
import type { ClientInfo } from '../../types.ts';
import { decodeCsv, detectDelimiter, parseCsv, type CsvValue } from './csv.ts';
import { duplicateKeys, normalizeCustomerName, validCustomerEmail, validCustomerPhone, type DuplicateReason } from './customer.ts';
import { matchKey } from './quote.ts';

export const MAX_IMPORT_BYTES = 2_000_000;
export const MAX_IMPORT_ROWS = 2000;
const MAX_NAME = 200;
const MAX_TEXT = 300;

export type ImportField = 'name' | 'lastName' | 'phone' | 'email' | 'address' | 'city' | 'zip' | 'province' | 'taxId';
export const IMPORT_FIELDS: readonly { id: ImportField; label: string; aliases: readonly string[] }[] = [
  { id: 'name', label: 'Nome', aliases: ['nome', 'nome e cognome', 'cliente', 'ragione sociale', 'nominativo', 'denominazione', 'name', 'full name', 'nome completo', 'first name', 'given name'] },
  { id: 'lastName', label: 'Cognome (se separato)', aliases: ['cognome', 'last name', 'family name', 'surname'] },
  { id: 'phone', label: 'Telefono', aliases: ['telefono', 'tel', 'cellulare', 'cell', 'numero', 'numero di telefono', 'phone', 'mobile', 'phone 1 value', 'telefono cellulare'] },
  { id: 'email', label: 'Email', aliases: ['email', 'e mail', 'mail', 'posta elettronica', 'indirizzo email', 'e mail address', 'e mail 1 value'] },
  { id: 'address', label: 'Indirizzo', aliases: ['indirizzo', 'via', 'address', 'indirizzo 1', 'address 1 street'] },
  { id: 'city', label: 'Città', aliases: ['citta', 'comune', 'localita', 'city', 'address 1 city'] },
  { id: 'zip', label: 'CAP', aliases: ['cap', 'codice postale', 'zip', 'postal code', 'address 1 postal code'] },
  { id: 'province', label: 'Provincia', aliases: ['provincia', 'prov', 'pr', 'sigla provincia', 'address 1 region'] },
  { id: 'taxId', label: 'P.IVA / CF', aliases: ['p iva cf', 'partita iva', 'p iva', 'piva', 'codice fiscale', 'cf', 'piva cf', 'vat', 'tax id'] },
];

export type ImportMapping = Partial<Record<ImportField, number>>;
export interface ImportTable { headers: string[]; rows: { line: number; cells: string[] }[] }
export type ImportRead = { table: ImportTable } | { fileError: string };

const headerKey = (value: string) => matchKey(value).replace(/[^a-z0-9]+/g, ' ').trim();

/** A quoted field that never closes: the file is cut or damaged (parseCsv alone would accept it). */
function unterminatedQuote(text: string, separator: string): boolean {
  let quoted = false;
  let atStart = true;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') continue;
      if (text[i + 1] === '"') i++;
      else quoted = false;
      continue;
    }
    if (char === '"' && atStart) quoted = true;
    atStart = char === separator || char === '\n' || char === '\r';
  }
  return quoted;
}

export function readImportFile(bytes: Uint8Array): ImportRead {
  if (bytes.byteLength > MAX_IMPORT_BYTES) return { fileError: 'Il file è troppo grande (massimo 2 MB).' };
  // .xlsx and .xls are not text.
  if ((bytes[0] === 0x50 && bytes[1] === 0x4b) || (bytes[0] === 0xd0 && bytes[1] === 0xcf)) {
    return { fileError: 'Questo è un file Excel. In Excel scegli «Salva con nome» e il formato CSV, poi riprova.' };
  }
  const text = decodeCsv(bytes);
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000e-\u001f]/.test(text)) return { fileError: 'Il file non è un CSV leggibile. Non è stato importato nulla.' };
  const delimiter = detectDelimiter(text);
  if (unterminatedQuote(text, delimiter)) return { fileError: 'Il file è incompleto o danneggiato (virgolette non chiuse). Non è stato importato nulla.' };
  return tableOf(parseCsv(text, delimiter));
}

/** First non-empty record = headers; blank records are skipped. */
export function tableOf(records: string[][]): ImportRead {
  const rows = records.map((cells, index) => ({ line: index + 1, cells: cells.map(cell => cell.trim()) }))
    .filter(row => row.cells.some(Boolean));
  const [header, ...data] = rows;
  if (!header || !data.length) return { fileError: 'Il file non contiene righe da importare.' };
  if (data.length > MAX_IMPORT_ROWS) return { fileError: `Il file ha più di ${MAX_IMPORT_ROWS} righe: dividilo in più file.` };
  return { table: { headers: header.cells, rows: data } };
}

/** Each column is used once; aliases are tried in order of preference. */
export function autoMap(headers: readonly string[]): ImportMapping {
  const keys = headers.map(headerKey);
  const used = new Set<number>();
  const mapping: ImportMapping = {};
  for (const field of IMPORT_FIELDS) {
    for (const alias of field.aliases) {
      const index = keys.findIndex((key, i) => !used.has(i) && key === alias);
      if (index < 0) continue;
      mapping[field.id] = index;
      used.add(index);
      break;
    }
  }
  // Only a surname column: it is the name.
  if (mapping.name === undefined && mapping.lastName !== undefined) { mapping.name = mapping.lastName; delete mapping.lastName; }
  return mapping;
}

export type ImportDraft = Pick<ClientInfo, 'name' | 'phone' | 'email' | 'address' | 'city' | 'zip' | 'province' | 'taxId'>;
export interface ImportDuplicate {
  /** An existing customer (`id`) or an earlier row of the same file (`line`). */
  id?: string;
  line?: number;
  name: string;
  reasons: DuplicateReason[];
}
export interface ImportRow { line: number; draft: ImportDraft; errors: string[]; duplicate?: ImportDuplicate }

function draftOf(cells: readonly string[], mapping: ImportMapping): ImportDraft {
  const at = (field: ImportField) => {
    const index = mapping[field];
    return index === undefined ? '' : (cells[index] ?? '').trim();
  };
  let zip = at('zip');
  // Excel drops the leading zero of an Italian postal code.
  if (/^\d{4}$/.test(zip)) zip = `0${zip}`;
  const province = at('province');
  return {
    name: normalizeCustomerName([at('name'), at('lastName')].filter(Boolean).join(' ')),
    phone: at('phone'),
    email: at('email'),
    address: at('address'),
    city: at('city'),
    zip,
    province: /^[a-z]{2}$/i.test(province) ? province.toUpperCase() : province,
    taxId: at('taxId'),
  };
}

function errorsOf(draft: ImportDraft, extraCells: boolean): string[] {
  const errors: string[] = [];
  if (!draft.name) errors.push('Manca il nome');
  if (draft.name.length > MAX_NAME) errors.push('Il nome è troppo lungo');
  if (!validCustomerEmail(draft.email)) errors.push('Email non valida');
  if (/\d[.,]\d+e\+?\d+/i.test(draft.phone)) errors.push('Telefono in formato scientifico: in Excel formatta la colonna come Testo');
  else if (!validCustomerPhone(draft.phone)) errors.push('Telefono non valido');
  if (Object.values(draft).some(value => value.length > MAX_TEXT)) errors.push('Un campo è troppo lungo');
  if (extraCells) errors.push('Più colonne dell’intestazione: controlla il separatore');
  return errors;
}

const REASONS: readonly DuplicateReason[] = ['phone', 'email', 'name'];

/** Rows of the table with their problems and the likely duplicate (most matching data first). */
export function buildPreview(table: ImportTable, mapping: ImportMapping, existing: readonly ClientInfo[]): ImportRow[] {
  type Target = { id?: string; line?: number; name: string };
  const index = new Map<string, Target[]>();
  const add = (target: Target, keys: Record<DuplicateReason, string>) => {
    for (const reason of REASONS) {
      if (!keys[reason]) continue;
      const key = `${reason}:${keys[reason]}`;
      const list = index.get(key);
      if (list) list.push(target); else index.set(key, [target]);
    }
  };
  for (const client of existing) add({ id: client.id, name: client.name }, duplicateKeys(client));

  return table.rows.map(({ line, cells }) => {
    const draft = draftOf(cells, mapping);
    const errors = errorsOf(draft, cells.slice(table.headers.length).some(Boolean));
    if (errors.length) return { line, draft, errors };
    const keys = duplicateKeys(draft);
    const found = new Map<Target, DuplicateReason[]>();
    for (const reason of REASONS) {
      for (const target of (keys[reason] && index.get(`${reason}:${keys[reason]}`)) || []) found.set(target, [...(found.get(target) ?? []), reason]);
    }
    // A saved customer wins over an earlier row, then the most matching data.
    const [best] = [...found].sort((a, b) => Number(!!b[0].id) - Number(!!a[0].id) || b[1].length - a[1].length);
    add({ line, name: draft.name }, keys);
    return { line, draft, errors, ...(best ? { duplicate: { ...best[0], reasons: best[1] } } : {}) };
  });
}

export type DuplicateChoice = 'skip' | 'merge' | 'create';
export interface ClientChange { client: ClientInfo; operation: 'createClient' | 'updateClient' }
export interface ImportPlan { changes: ClientChange[]; created: number; merged: number; skipped: number }

const MERGEABLE = ['phone', 'email', 'address', 'city', 'zip', 'province', 'taxId'] as const;

/**
 * The changes to stage. «merge» only fills empty fields of the matched customer (never overwrites);
 * a row with errors, or a duplicate with no choice, is skipped.
 */
export function planImport(
  rows: readonly ImportRow[],
  choices: Readonly<Record<number, DuplicateChoice>>,
  existing: readonly ClientInfo[],
  options: { newId?: () => string; now?: () => Date } = {},
): ImportPlan {
  const newId = options.newId ?? (() => crypto.randomUUID());
  const createdAt = (options.now?.() ?? new Date()).toISOString();
  const byId = new Map(existing.map(client => [client.id, client]));
  const byLine = new Map<number, string>(); // row -> customer it ended up in
  const changes = new Map<string, ClientChange>();
  let created = 0;
  let skipped = 0;
  const merged = new Set<string>();

  for (const row of rows) {
    const choice: DuplicateChoice = row.duplicate ? choices[row.line] ?? 'skip' : 'create';
    const targetId = row.duplicate?.id ?? (row.duplicate?.line === undefined ? undefined : byLine.get(row.duplicate.line));
    if (row.errors.length || choice === 'skip') {
      skipped++;
      if (targetId) byLine.set(row.line, targetId);
      continue;
    }
    const current = choice === 'merge' && targetId ? changes.get(targetId)?.client ?? byId.get(targetId) : undefined;
    if (choice === 'merge' && !current) { skipped++; continue; }
    if (!current) {
      const client: ClientInfo = { ...row.draft, id: newId(), createdAt, pdfLanguage: 'it' };
      changes.set(client.id, { client, operation: 'createClient' });
      byLine.set(row.line, client.id);
      created++;
      continue;
    }
    byLine.set(row.line, current.id);
    const filled = MERGEABLE.filter(field => !current[field]?.trim() && row.draft[field]);
    if (!filled.length) { skipped++; continue; }
    const operation = changes.get(current.id)?.operation ?? 'updateClient';
    changes.set(current.id, { client: { ...current, ...Object.fromEntries(filled.map(field => [field, row.draft[field]])) }, operation });
    if (operation === 'updateClient') merged.add(current.id);
  }
  return { changes: [...changes.values()], created, merged: merged.size, skipped };
}

/** Headers of the customer export: the importer maps them back without help. */
export const CLIENT_CSV_HEADERS = ['Nome', 'Telefono', 'Email', 'Indirizzo', 'Città', 'CAP', 'Provincia', 'P.IVA/CF'] as const;
export const clientCsvRow = (client: Partial<ClientInfo>): CsvValue[] =>
  [client.name, client.phone, client.email, client.address, client.city, client.zip, client.province, client.taxId];
