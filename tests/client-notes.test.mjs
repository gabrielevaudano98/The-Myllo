import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { changeNote, dueLabel, insertLines, kindAfter, moveNote, newNote, NOTE_MAX, readLine, sortNotes } from '../src/domain/clientNotes.ts';

const now = new Date('2026-12-26T09:00:00Z');
const line = (id, position, extra = {}) => newNote({ kind: 'text', text: id, ...extra }, { id, clientId: 'c1', position, now });

test('a line keeps its identity when changed; deadline and tick belong to tasks only', () => {
  const later = new Date('2026-12-27T09:00:00Z');
  const task = line('n', 1, { kind: 'task', text: 'Chiavi', dueOn: '2026-12-30' });
  assert.deepEqual(task, { id: 'n', clientId: 'c1', kind: 'task', text: 'Chiavi', position: 1, dueOn: '2026-12-30', createdAt: now.toISOString(), updatedAt: now.toISOString() });
  const done = changeNote(task, { done: true }, now);
  assert.equal(done.doneAt, now.toISOString());
  assert.equal(changeNote(done, { text: 'Chiavi dal portiere' }, later).doneAt, now.toISOString());
  assert.equal(changeNote(done, { done: false }, later).doneAt, undefined);
  assert.equal(changeNote(task, { dueOn: null }, later).dueOn, undefined);
  assert.equal(changeNote(task, { dueOn: '2026-02-31' }, later).dueOn, undefined);
  const text = changeNote(done, { kind: 'text' }, later);
  assert.equal('dueOn' in text || 'doneAt' in text, false);
  assert.equal(text.createdAt, now.toISOString());
  assert.equal(line('n', 1, { dueOn: '2026-12-30' }).dueOn, undefined);
  assert.equal(changeNote(task, { text: 'a'.repeat(NOTE_MAX + 5) }).text.length, NOTE_MAX);
});

test('the signs typed at the start of a line', () => {
  assert.deepEqual(readLine('# Sopralluogo'), { kind: 'heading', text: 'Sopralluogo' });
  assert.deepEqual(readLine('- bianco'), { kind: 'bullet', text: 'bianco' });
  assert.deepEqual(readLine('[] chiavi'), { kind: 'task', text: 'chiavi' });
  assert.deepEqual(readLine('- [x] chiavi'), { kind: 'task', text: 'chiavi', done: true });
  assert.deepEqual(readLine('-5 gradi, #3'), { kind: 'text', text: '-5 gradi, #3' });
  assert.deepEqual(readLine('due', 'bullet'), { kind: 'bullet', text: 'due' });
  assert.equal(kindAfter('task'), 'task');
  assert.equal(kindAfter('heading'), 'text');
});

test('writing in the middle keeps the order and touches other lines only when no room is left', () => {
  let page = [line('a', 1024), line('b', 2048)];
  let last = 'a';
  let moves = 0;
  for (let i = 0; i < 600; i++) {
    const { added, moved } = insertLines(page, last, [{ kind: 'text', text: String(i) }], 'c1', now);
    if (moved.length) moves++;
    const ids = new Set(moved.map(note => note.id));
    page = sortNotes([...page.filter(note => !ids.has(note.id)), ...moved, ...added]);
    last = added[0].id;
  }
  assert.deepEqual(page.map(note => note.text), ['a', ...Array.from({ length: 600 }, (_, i) => String(i)), 'b']);
  assert.ok(moves <= 3, `${moves} renumberings`);
  assert.equal(new Set(page.map(note => note.position)).size, 602);
  const end = insertLines([line('a', 5)], null, [{ kind: 'task', text: 'x' }, { kind: 'text', text: 'y' }], 'c1', now);
  assert.deepEqual(end.added.map(note => note.position), [1029, 2053]);
});

test('moving a line swaps it with its neighbour, also when two devices gave them the same place', () => {
  const page = [line('a', 1), line('b', 2), line('c', 2)];
  const after = (id, by) => { const moved = moveNote(page, id, by, now); return sortNotes([...page.filter(n => !moved.some(m => m.id === n.id)), ...moved]).map(n => n.id).join(''); };
  assert.equal(after('a', 1), 'bac');
  assert.equal(after('c', -1), 'acb');
  assert.equal(after('b', 1), 'acb');
  assert.deepEqual(moveNote(page, 'a', -1), []);
  assert.deepEqual(moveNote(page, 'c', 1), []);
});

test('the deadline in words, on Italian days', () => {
  assert.deepEqual(dueLabel('2026-12-25', now), { text: 'Scaduta ieri', tone: 'late' });
  assert.deepEqual(dueLabel('2026-12-20', now), { text: 'Scaduta da 6 giorni', tone: 'late' });
  assert.deepEqual(dueLabel('2026-12-26', now), { text: 'Entro oggi', tone: 'today' });
  assert.deepEqual(dueLabel('2026-12-27', new Date('2026-12-26T23:30:00Z')), { text: 'Entro oggi', tone: 'today' });
  assert.equal(dueLabel('2026-12-27', now).text, 'Entro domani');
  assert.equal(dueLabel('2026-12-31', now).text, 'Entro il 31 dic');
});

test('migration 0017 is additive, destructive to undo, and the queue is registered at startup', () => {
  const up = readFileSync('database/migrations/0017_client_notes.sql', 'utf8');
  assert.match(up, /ENABLE ROW LEVEL SECURITY/);
  assert.doesNotMatch(up, /ALTER TABLE public\.(quotes|clients)|UPDATE public\.|work_sites/);
  assert.match(readFileSync('database/migrations/0017_client_notes.down.sql', 'utf8'), /^-- DISTRUTTIVO/);
  assert.match(readFileSync('src/Workspace.tsx', 'utf8'), /import '\.\/services\/outbox\/clientNoteOps';/);
});

test('a queued note waits for its customer, which may not be on the server yet', async () => {
  const source = readFileSync('src/services/outbox/clientNoteOps.ts', 'utf8');
  assert.match(source, /`client:\$\{payload\.record\.clientId\}`/);
});
