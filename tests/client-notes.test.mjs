import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { changeNote, cleanRuns, dueLabel, kindAfter, newNote, NOTE_MAX, noteTasks, placeLines, readLine, sameNote, taskGroups, toLink, isAbout, notePlace, reachableNotes } from '../src/domain/clientNotes.ts';
import { NotesPage } from '../src/domain/notesPage.ts';

const now = new Date('2026-12-26T09:00:00Z');
const line = (id, position, extra = {}) => newNote({ kind: 'text', text: id, ...extra }, { id, clientId: 'c1', position, now });

test('a line keeps its identity when changed; deadline, person and tick belong to tasks only', () => {
  const later = new Date('2026-12-27T09:00:00Z');
  const task = line('n', 1, { kind: 'task', text: 'Chiavi', dueOn: '2026-12-30', dueTime: '15:00', assignee: 'u2' });
  assert.deepEqual(task, { id: 'n', clientId: 'c1', kind: 'task', text: 'Chiavi', position: 1, dueOn: '2026-12-30', dueTime: '15:00', assignee: 'u2', createdAt: now.toISOString(), updatedAt: now.toISOString() });
  const done = changeNote(task, { done: true }, now);
  assert.equal(done.doneAt, now.toISOString());
  assert.equal(changeNote(done, { text: 'Chiavi dal portiere' }, later).doneAt, now.toISOString());
  assert.equal(changeNote(done, { done: false }, later).doneAt, undefined);
  assert.equal(changeNote(task, { dueOn: null }, later).dueTime, undefined);
  assert.equal(changeNote(task, { dueOn: '2026-02-31' }, later).dueOn, undefined);
  assert.equal(changeNote(task, { dueTime: '25:00' }, later).dueTime, undefined);
  const text = changeNote(done, { kind: 'text' }, later);
  assert.equal(['dueOn', 'dueTime', 'assignee', 'doneAt'].some(key => key in text), false);
  assert.equal(text.createdAt, now.toISOString());
  assert.equal(changeNote(task, { text: 'a'.repeat(NOTE_MAX + 5) }).text.length, NOTE_MAX);
  assert.ok(sameNote(task, changeNote(task, {}, later)));
});

test('formatting is kept only when it belongs to the text, and links only when they are safe', () => {
  assert.deepEqual(cleanRuns([{ text: 'a', marks: ['bold', 'blink'] }, { text: 'b' }], 'ab'), [{ text: 'a', marks: ['bold'] }, { text: 'b' }]);
  assert.equal(cleanRuns([{ text: 'ab' }], 'ab'), undefined);
  assert.equal(cleanRuns([{ text: 'a', marks: ['bold'] }], 'ab'), undefined);
  assert.equal(cleanRuns([{ text: 'a', link: 'javascript:alert(1)' }], 'a'), undefined);
  assert.equal(cleanRuns('x', 'x'), undefined);
  assert.equal(toLink('www.colori.it/bianco'), 'https://www.colori.it/bianco');
  assert.equal(toLink('mario@example.com'), 'mailto:mario@example.com');
  assert.equal(toLink('+39 011 000-0001'), 'tel:+390110000001');
  assert.equal(toLink('javascript:alert(1)'), null);
  assert.equal(toLink('ciao'), null);
});

test('the signs typed at the start of a line', () => {
  assert.deepEqual(readLine('# Sopralluogo'), { kind: 'heading', text: 'Sopralluogo' });
  assert.deepEqual(readLine('## Colori'), { kind: 'subheading', text: 'Colori' });
  assert.deepEqual(readLine('- bianco'), { kind: 'bullet', text: 'bianco' });
  assert.deepEqual(readLine('2. bianco'), { kind: 'number', text: 'bianco' });
  assert.deepEqual(readLine('[] chiavi'), { kind: 'task', text: 'chiavi' });
  assert.deepEqual(readLine('- [x] chiavi'), { kind: 'task', text: 'chiavi', done: true });
  assert.deepEqual(readLine('-5 gradi, #3'), { kind: 'text', text: '-5 gradi, #3' });
  assert.deepEqual(readLine('2.5 metri'), { kind: 'text', text: '2.5 metri' });
  assert.equal(kindAfter('task'), 'task');
  assert.equal(kindAfter('heading'), 'text');
});

test('places: lines already in order keep theirs, whatever was added or moved', () => {
  assert.deepEqual(placeLines([1, 2, 3]), [1, 2, 3]);
  assert.deepEqual(placeLines([undefined, undefined]), [1024, 2048]);
  assert.deepEqual(placeLines([5, undefined]), [5, 1029]);
  const first = placeLines([undefined, 5]);
  assert.ok(first[0] < 5 && first[1] === 5);
  const moved = placeLines([10, 40, 20, 30]);
  assert.deepEqual([moved[0], moved[2], moved[3]], [10, 20, 30]);
  assert.ok(moved[1] > 10 && moved[1] < 20);
  // Two devices gave the same place to two lines.
  const same = placeLines([1, 2, 2]);
  assert.ok(same[0] < same[1] && same[1] < same[2]);
  let page = [1024, 2048];
  let numbered = 0;
  for (let i = 0; i < 600; i++) {
    const next = placeLines([...page.slice(0, i + 1), undefined, ...page.slice(i + 1)]);
    if (next[next.length - 1] !== page[page.length - 1]) numbered++;
    assert.ok(next.every((place, index) => !index || place > next[index - 1]));
    page = next;
  }
  assert.ok(numbered <= 3, `${numbered} renumberings`);
});

test('the tasks of a page: nearest deadline first, those without one after, done apart', () => {
  const page = [
    line('text', 1), line('none', 2, { kind: 'task' }), line('day', 3, { kind: 'task', dueOn: '2026-12-27' }), line('hour', 4, { kind: 'task', dueOn: '2026-12-27', dueTime: '09:00' }),
    line('late', 5, { kind: 'task', dueOn: '2026-12-01' }), line('done', 6, { kind: 'task', doneAt: now.toISOString() }), line('blank', 7, { kind: 'task', text: '' }),
  ];
  const { todo, done } = noteTasks(page);
  assert.deepEqual(todo.map(task => task.id), ['late', 'hour', 'day', 'none']);
  assert.deepEqual(done.map(task => task.id), ['done']);
});

/** A device copy in memory, which tells the page about its changes like the hook does. */
function device(notes = []) {
  const page = new NotesPage({ clientId: 'c1' });
  const log = [];
  const store = {
    notes, fail: false,
    async save(note, isNew) { if (store.fail) throw new Error('rete'); log.push(`${isNew ? 'new' : 'save'}:${note.id}`); store.set([...store.notes.filter(other => other.id !== note.id), note]); },
    async remove(note) { log.push(`remove:${note.id}`); store.set(store.notes.filter(other => other.id !== note.id)); },
    set(next) { store.notes = next; page.receive({ notes: next, save: store.save, remove: store.remove }); },
  };
  store.set(notes);
  return { page, store, log };
}
const text = page => page.view.lines.map(note => note.text).join('|');
const written = page => page.view.lines.map(({ id, kind, text }) => ({ id, kind, text }));

test('only what changed is saved, one row per line, and an ending blank line is not', async () => {
  const { page, log } = device([line('a', 1), line('b', 2)]);
  page.write([{ id: 'a', kind: 'text', text: 'a' }, { id: 'n', kind: 'text', text: 'nuova' }, { id: 'b', kind: 'text', text: 'b' }, { id: 'z', kind: 'text', text: '' }]);
  await page.flush();
  assert.deepEqual(log, ['new:n']);
  assert.equal(page.view.saving, 'saved');
  page.write(written(page).filter(({ id }) => id !== 'a'));
  await page.flush();
  assert.deepEqual(log, ['new:n', 'remove:a']);
  assert.equal(text(page), 'nuova|b|');
  // «Annulla» brings the same line back.
  page.write([{ id: 'a', kind: 'text', text: 'a' }, ...written(page)]);
  await page.flush();
  assert.equal(log.at(-1), 'new:a');
});

test('another device changes the page: what is being written here wins, the rest follows', async () => {
  const { page, store, log } = device([line('a', 1), line('b', 2), line('c', 3)]);
  page.write([{ id: 'a', kind: 'text', text: 'a mia' }, ...written(page).slice(1)]);
  store.set([line('a', 1, { text: 'a loro' }), line('b', 2, { text: 'b loro' }), line('d', 4)]);
  assert.equal(text(page), 'a mia|b loro|d');
  await page.flush();
  assert.deepEqual(log, ['save:a']);
  // A line deleted here does not come back with a copy read before.
  page.write(written(page).slice(1));
  store.set([...store.notes]);
  assert.equal(text(page), 'b loro|d');
  await page.flush();
  assert.deepEqual(log.at(-1), 'remove:a');
});

test('a failed save keeps the writing and says so; the next attempt stores it', async () => {
  const { page, store, log } = device();
  store.fail = true;
  const id = page.append({ kind: 'task', text: 'Chiavi' });
  await page.flush();
  assert.equal(page.view.saving, 'failed');
  assert.equal(text(page), 'Chiavi');
  store.fail = false;
  page.change(id, { done: true });
  await page.flush();
  assert.equal(page.view.saving, 'saved');
  assert.deepEqual(log, [`new:${id}`]);
  assert.ok(store.notes[0].doneAt);
});

test('the deadline in words, on Italian days', () => {
  assert.deepEqual(dueLabel('2026-12-25', now), { text: 'Scaduta ieri', tone: 'late' });
  assert.deepEqual(dueLabel('2026-12-20', now), { text: 'Scaduta da 6 giorni', tone: 'late' });
  assert.deepEqual(dueLabel('2026-12-26', now), { text: 'Entro oggi', tone: 'today' });
  assert.deepEqual(dueLabel('2026-12-27', new Date('2026-12-26T23:30:00Z')), { text: 'Entro oggi', tone: 'today' });
  assert.equal(dueLabel('2026-12-27', now).text, 'Entro domani');
  assert.equal(dueLabel('2026-12-31', now).text, 'Entro il 31 dic');
  // 09:00 UTC is 10:00 in Italy.
  assert.deepEqual(dueLabel('2026-12-26', now, '09:59'), { text: 'Scaduta alle 09:59', tone: 'late' });
  assert.deepEqual(dueLabel('2026-12-26', now, '15:00'), { text: 'Oggi alle 15:00', tone: 'today' });
  assert.equal(dueLabel('2026-12-27', now, '08:30').text, 'Domani alle 08:30');
});

test('migration 0017 is additive, destructive to undo, and the queue is registered at startup', () => {
  const up = readFileSync('database/migrations/0017_client_notes.sql', 'utf8');
  assert.match(up, /ENABLE ROW LEVEL SECURITY/);
  assert.doesNotMatch(up, /ALTER TABLE public\.(quotes|clients|work_sites)|UPDATE public\./);
  assert.match(readFileSync('database/migrations/0017_client_notes.down.sql', 'utf8'), /^-- DISTRUTTIVO/);
  assert.match(readFileSync('src/Workspace.tsx', 'utf8'), /import '\.\/services\/outbox\/clientNoteOps';/);
});

test('a queued note waits for its customer, which may not be on the server yet', async () => {
  const source = readFileSync('src/services/outbox/clientNoteOps.ts', 'utf8');
  assert.match(source, /`client:\$\{payload\.record\.clientId\}`/);
});

test('tasks stand under the day they are for, in Italy, and empty groups are left out', () => {
  const task = (id, dueOn) => line(id, 1, { kind: 'task', ...(dueOn ? { dueOn } : {}) });
  const names = (tasks, at = now) => taskGroups(tasks, at).map(group => `${group.id}:${group.tasks.map(t => t.id).join('+')}`);
  assert.deepEqual(names([task('a', '2026-12-25'), task('b', '2026-12-26'), task('c', '2026-12-27'), task('d')]), ['late:a', 'today:b', 'next:c', 'open:d']);
  assert.deepEqual(names([task('b', '2026-12-26')], new Date('2026-12-26T23:30:00Z')), ['late:b'], 'already the 27th in Italy');
  assert.deepEqual(names([]), []);
});

test('a page is about a customer, a cantiere or a quote, and a line never changes page', () => {
  const quote = { clientId: 'c1', quoteId: 'q1' };
  const page = new NotesPage(quote);
  const saved = [];
  page.receive({ notes: [], save: note => { saved.push(note); }, remove: () => {} });
  page.append({ kind: 'task', text: 'Sconto' });
  page.change(page.view.lines[0].id, { done: true });
  assert.deepEqual([page.view.lines[0].clientId, page.view.lines[0].quoteId, 'siteId' in page.view.lines[0]], ['c1', 'q1', false]);
  assert.ok(isAbout(page.view.lines[0], quote));
  assert.ok(!isAbout(page.view.lines[0], { clientId: 'c1' }));
  return page.flush().then(() => assert.equal(saved.at(-1).quoteId, 'q1'));
});
test('tasks of a trashed customer or quote are left out, the others say where they are', () => {
  const clients = [{ info: { id: 'c1' }, quotes: [{ id: 'q1', subject: 'Facciata' }] }];
  const notes = [line('a', 1), line('b', 2, {}), ...[{ quoteId: 'q1' }, { quoteId: 'gone' }, { siteId: 's1' }].map((extra, index) => newNote({ kind: 'task', text: 'x' }, { id: `p${index}`, clientId: 'c1', position: 1, ...extra })), newNote({ kind: 'task', text: 'x' }, { id: 'z', clientId: 'c2', position: 1 })];
  const kept = reachableNotes(notes, clients);
  assert.deepEqual(kept.map(note => note.id), ['a', 'b', 'p0', 'p2']);
  assert.deepEqual(kept.map(note => notePlace(note, clients[0].quotes)), [null, null, 'Facciata', 'Cantiere']);
});
