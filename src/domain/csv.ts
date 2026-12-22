// CSV as Italian Excel reads and writes it (#65): RFC 4180 quoting, «;» separator, BOM,
// Windows-1252 files, decimal comma, and no formula injection on export. Pure functions.

export type Delimiter = ';' | ',' | '\t';
export type CsvValue = string | number | null | undefined;

const BOM = '\uFEFF';

/** Text of an uploaded file: BOM (UTF-8/UTF-16), else strict UTF-8, else Windows-1252. */
export function decodeCsv(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, ''); }
  catch { return new TextDecoder('windows-1252').decode(bytes); }
}

/** Separator of the first line, outside quotes. «;» when in doubt (Italian Excel). */
export function detectDelimiter(text: string): Delimiter {
  const counts: Record<Delimiter, number> = { ';': 0, ',': 0, '\t': 0 };
  let quoted = false;
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    else if (!quoted && (char === '\n' || char === '\r')) break;
    else if (!quoted && char in counts) counts[char as Delimiter]++;
  }
  if (counts[';']) return ';';
  if (counts['\t']) return '\t';
  return counts[','] ? ',' : ';';
}

const FORMULA = /^[=+\-@\t\r]/;

/** Prefix that stops a spreadsheet from running a text cell as a formula. Numbers are never prefixed. */
export const escapeFormula = (text: string) => (FORMULA.test(text) ? `'${text}` : text);
/** Reverse of `escapeFormula` for files we (or a careful person) wrote. */
export const unescapeFormula = (text: string) => (text.startsWith("'") && FORMULA.test(text.slice(1)) ? text.slice(1) : text);

/** RFC 4180 parser: quoted fields may hold separators, quotes ("") and new lines. */
export function parseCsv(input: string, delimiter?: Delimiter): string[][] {
  const text = input.startsWith(BOM) ? input.slice(1) : input;
  const separator = delimiter ?? detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const endField = () => { row.push(unescapeFormula(field)); field = ''; };
  const endRow = () => { endField(); rows.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') field += char;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else quoted = false;
    } else if (char === '"' && field === '') quoted = true;
    else if (char === separator) endField();
    else if (char === '\n') endRow();
    else if (char === '\r') { if (text[i + 1] === '\n') i++; endRow(); }
    else field += char;
  }
  if (field !== '' || row.length) endRow();
  return rows;
}

/** «1.234,50», «7,5», «7.50», «€ 7,00». Null when empty or not a non-negative number. */
export function parseItalianNumber(input: string): number | null {
  let text = input.replace(/€|eur(o)?/gi, '').replace(/[\s\u00a0\u202f]/g, '');
  if (!text) return null;
  if (text.includes(',')) {
    if (!/^(\d+|\d{1,3}(\.\d{3})+),\d*$/.test(text)) return null;
    text = text.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(text)) text = text.replace(/\./g, '');
  if (!/^\d+(\.\d*)?$/.test(text)) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

/** CSV with BOM and CRLF. Numbers are written as numbers with a decimal comma; text is injection safe. */
export function toCsv(rows: readonly (readonly CsvValue[])[], options: { delimiter?: Delimiter; bom?: boolean; decimals?: number } = {}): string {
  const delimiter = options.delimiter ?? ';';
  const cell = (value: CsvValue) => {
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) return '';
      return (options.decimals === undefined ? String(value) : value.toFixed(options.decimals)).replace('.', ',');
    }
    const text = escapeFormula(value ?? '');
    return text.includes(delimiter) || /["\r\n]/.test(text) || /^\s|\s$/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return (options.bom === false ? '' : BOM) + rows.map(row => row.map(cell).join(delimiter)).join('\r\n') + '\r\n';
}
