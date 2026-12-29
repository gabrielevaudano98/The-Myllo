import assert from 'node:assert/strict';
import test from 'node:test';
import { NOTE_MAX } from '../src/domain/clientNotes.ts';
import { noteLinesFromHtml } from '../src/domain/noteFromHtml.ts';

test('a formatted note becomes rows of the internal notes, with its formatting and links', () => {
  const lines = noteLinesFromHtml('<p>Vuole <strong>iniziare</strong> a marzo &amp; pagare a rate</p><ul><li><p>Chiavi</p></li></ul><p><a href="https://example.com/">Colori</a></p>');
  assert.deepEqual(lines.map(line => line.text), ['Vuole iniziare a marzo & pagare a rate', 'Chiavi', 'Colori']);
  assert.deepEqual(lines[0].runs.find(run => run.marks)?.marks, ['bold']);
  assert.equal(lines[1].kind, 'bullet');
  assert.ok(lines[2].runs.some(run => run.link?.startsWith('https://example.com')));
});

test('nothing written gives no rows; a very long paragraph loses no word', () => {
  assert.deepEqual(noteLinesFromHtml(''), []);
  assert.deepEqual(noteLinesFromHtml('<p></p><p> </p>'), []);
  const long = 'parola '.repeat(Math.ceil(NOTE_MAX / 7) + 20).trim();
  const lines = noteLinesFromHtml(`<p>${long}</p>`);
  assert.ok(lines.length > 1 && lines.every(line => line.text.length <= NOTE_MAX));
  assert.equal(lines.map(line => line.text).join(''), long);
});
