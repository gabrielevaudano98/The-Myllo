// CSV as Italian Excel reads and writes it (#65). Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeCsv, detectDelimiter, escapeFormula, parseCsv, parseItalianNumber, toCsv, unescapeFormula } from '../src/domain/csv.ts';

test('RFC 4180: separators, quotes and new lines inside quoted fields, empty fields', () => {
  assert.deepEqual(parseCsv('a;b;c\r\n"x;y";"dice ""sì""";"riga 1\nriga 2"\r\n;;\r\n'), [
    ['a', 'b', 'c'], ['x;y', 'dice "sì"', 'riga 1\nriga 2'], ['', '', ''],
  ]);
  assert.deepEqual(parseCsv('a,b\n1,2'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(parseCsv(''), []);
  assert.equal(detectDelimiter('Nome;Prezzo, IVA esclusa;Unità\n'), ';');
  assert.equal(detectDelimiter('"a;b",c\n'), ',');
  assert.equal(detectDelimiter('solo\n'), ';');
});

test('decoding: UTF-8 with BOM, UTF-16 and Windows-1252', () => {
  assert.equal(decodeCsv(new TextEncoder().encode('\uFEFFUnità;m²')), 'Unità;m²');
  // Windows-1252: à = E0, ² = B2, € = 80.
  assert.equal(decodeCsv(Uint8Array.from([0x55, 0x6e, 0x69, 0x74, 0xe0, 0x3b, 0x6d, 0xb2, 0x3b, 0x80])), 'Unità;m²;€');
  assert.equal(decodeCsv(Uint8Array.from([0xff, 0xfe, 0x61, 0x00, 0x3b, 0x00])), 'a;');
});

test('Italian numbers', () => {
  const cases = { '7,50': 7.5, '7.50': 7.5, '1.234,50': 1234.5, '1.234': 1234, '€ 7,00': 7, '7 €': 7, '0': 0, '12,': 12 };
  for (const [text, value] of Object.entries(cases)) assert.equal(parseItalianNumber(text), value, text);
  for (const bad of ['', '   ', 'abc', '-3', '1,2,3', '1.23,4', '=1+1', '1e5']) assert.equal(parseItalianNumber(bad), null, bad);
});

test('export escapes formulas in text only and round-trips', () => {
  const dangerous = ['=SOMMA(A1:A9)', '+39 333 1234567', '-5,50', '@cmd', '\ttab', '\rcr', '=HYPERLINK("http://x";"y")'];
  for (const text of dangerous) {
    assert.equal(escapeFormula(text), `'${text}`);
    assert.equal(unescapeFormula(escapeFormula(text)), text);
  }
  assert.equal(unescapeFormula("'ciao"), "'ciao");
  const csv = toCsv([['Nome', 'Telefono', 'Importo'], ...dangerous.map(text => [text, '+39 000', -5.5])]);
  assert.ok(csv.startsWith('\uFEFF'));
  // No cell of the file starts with a formula character, except real numbers.
  for (const row of rawCells(csv.slice(1))) assert.ok(!/^[=+@\t\r]/.test(row) && (!row.startsWith('-') || /^-\d+(,\d+)?$/.test(row)), JSON.stringify(row));
  assert.deepEqual(parseCsv(csv).slice(1).map(row => row[0]), dangerous);
  assert.deepEqual(parseCsv(csv)[1], ['=SOMMA(A1:A9)', '+39 000', '-5,5']);
});

test('export: decimal comma, quoting of separators and quotes, accents', () => {
  assert.equal(toCsv([['Perché; "sì"', 1234.5, '', null, undefined, ' x ']], { bom: false, decimals: 2 }), '"Perché; ""sì""";1234,50;;;;" x "\r\n');
});

/** Cell texts as written (quotes removed, escape prefix kept). */
function rawCells(text) {
  const cells = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"') { if (quoted && text[i + 1] === '"') { cell += '"'; i++; } else quoted = !quoted; }
    else if (!quoted && (char === ';' || char === '\r' || char === '\n')) { cells.push(cell); cell = ''; if (char === '\r') i++; }
    else cell += char;
  }
  return cells;
}
