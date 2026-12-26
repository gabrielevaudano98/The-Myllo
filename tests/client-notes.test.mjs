import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildNote, dueLabel, markNote, NOTE_MAX, noteError, splitNotes } from '../src/domain/clientNotes.ts';

const now = new Date('2026-12-26T09:00:00Z');
const note = (id, extra = {}, at = now) => ({ ...buildNote({ text: id, ...extra }, { id, clientId: 'c1', now: at }) });

test('a note needs text, keeps its identity when changed and drops an invalid deadline', () => {
  assert.equal(noteError({ text: '  ' }), 'Scrivi la nota.');
  assert.match(noteError({ text: 'a'.repeat(NOTE_MAX + 1) }), /al massimo 2000/);
  assert.equal(noteError({ text: 'Chiavi' }), null);
  const first = buildNote({ text: ' Chiavi ', dueOn: '2026-12-30' }, { id: 'n', clientId: 'c1', now });
  assert.deepEqual(first, { id: 'n', clientId: 'c1', text: 'Chiavi', dueOn: '2026-12-30', createdAt: now.toISOString(), updatedAt: now.toISOString() });
  const later = new Date('2026-12-27T09:00:00Z');
  const edited = buildNote({ text: 'Chiavi dal portiere', dueOn: '' }, { clientId: 'other', previous: markNote(first, true, now), now: later });
  assert.deepEqual(edited, { id: 'n', clientId: 'c1', text: 'Chiavi dal portiere', doneAt: now.toISOString(), createdAt: now.toISOString(), updatedAt: later.toISOString() });
  assert.equal(markNote(edited, false, later).doneAt, undefined);
  assert.equal(buildNote({ text: 'x', dueOn: '2026-02-31' }, { clientId: 'c1' }).dueOn, undefined);
});

test('to do by deadline, then newest; done by last ticked', () => {
  const old = new Date('2026-12-01T09:00:00Z');
  const { open, done } = splitNotes([
    note('old', {}, old), note('new'), note('far', { dueOn: '2027-01-10' }), note('near', { dueOn: '2026-12-24' }),
    markNote(note('d1'), true, old), markNote(note('d2'), true, now),
  ]);
  assert.deepEqual(open.map(n => n.id), ['near', 'far', 'new', 'old']);
  assert.deepEqual(done.map(n => n.id), ['d2', 'd1']);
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
