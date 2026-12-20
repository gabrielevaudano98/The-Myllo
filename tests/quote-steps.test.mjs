import assert from 'node:assert/strict';
import test from 'node:test';
import {
  blockingIssue, nextStep, resumeStep, parseStoredStep, previousStep, reviewLines, stepCopy, stepIssue, stepProgress, stepStorageKey, SUBJECT_REQUIRED,
} from '../src/domain/quoteSteps.ts';
import { totals } from '../src/domain/quote.ts';

const room = (id, price = 8, patch = {}) => ({
  id, name: `Ambiente ${id}`, surfaceType: 'TUTTO', priceMode: 'unified', paintType: 'Idropittura',
  paintCostPerSqm: price, dimensions: { length: 0, width: 0, height: 0 }, areaWalls: 28, areaCeiling: 12, totalArea: 40,
  extras: [{ id: 'p', name: 'Tinteggiatura', type: 'per_sqm', price }], ...patch,
});
const quote = (patch = {}) => ({ id: 'q', type: 'GENERICA', date: '01/01/2026', rooms: [], workItems: [], totalCost: 0, discount: 0, ...patch });

test('same four steps and labels for every quote type', () => {
  for (const type of ['INTERNI', 'ESTERNI', 'GENERICA']) {
    assert.deepEqual([1, 2, 3, 4].map(step => stepCopy(step, type).label), ['Dati', 'Lavori', 'Condizioni', 'Riepilogo']);
  }
  assert.equal(stepCopy(2, 'INTERNI').title, 'Ambienti e misure');
  assert.equal(stepCopy(2, 'GENERICA').title, 'Voci di lavoro');
  assert.equal(stepCopy(2, 'ESTERNI').enter, 'Prosegui ai lavori');
});

test('forward moves validate every left step; backward moves never block', () => {
  assert.deepEqual(stepIssue(1, { subject: '   ' }), { step: 1, field: 'quote-subject', message: SUBJECT_REQUIRED });
  assert.equal(stepIssue(1, { subject: 'Tinteggiatura' }), null);
  assert.equal(stepIssue(2, { subject: 'x', discountError: 'Sconto troppo alto' }).field, 'quote-discount');
  assert.equal(stepIssue(3, {}), null);
  // Jumping from 1 to 4 stops at the first failing step.
  assert.equal(blockingIssue(1, 4, { subject: '', discountError: 'x' }).step, 1);
  assert.equal(blockingIssue(1, 4, { subject: 'Ok', discountError: 'x' }).step, 2);
  assert.equal(blockingIssue(1, 4, { subject: 'Ok', discountError: null }), null);
  assert.equal(blockingIssue(4, 1, { subject: '', discountError: 'x' }), null);
  assert.equal(nextStep(4), null);
  assert.equal(previousStep(1), null);
  assert.equal(nextStep(2), 3);
});

test('resume: only valid stored steps, key holds no document data', () => {
  assert.equal(parseStoredStep('3'), 3);
  assert.equal(parseStoredStep(null), 1);
  assert.equal(parseStoredStep('7'), 1);
  assert.equal(parseStoredStep('abc'), 1);
  assert.equal(stepStorageKey('uuid-1'), 'myllo:quote-step:uuid-1');
  assert.equal(resumeStep(4, { subject: 'Ok' }), 4);
  assert.equal(resumeStep(4, { subject: '' }), 1);
  assert.equal(resumeStep(3, { subject: 'Ok', discountError: 'x' }), 2);
  assert.equal(resumeStep(1, { subject: '' }), 1);
});

test('progress summaries per type', () => {
  const generic = stepProgress(quote({ subject: 'Ripristino', workItems: [{ id: 'a', name: 'A', price: 10, qty: 2, billing: 'fixed' }], customModules: [{ id: 'm', title: 'G', content: '' }] }));
  assert.deepEqual(generic[1], { done: true, summary: 'Ripristino' });
  assert.deepEqual(generic[2], { done: true, summary: '1 voce' });
  assert.deepEqual(generic[3], { done: true, summary: '1 modulo' });
  const empty = stepProgress(quote({ type: 'INTERNI' }));
  assert.equal(empty[1].done, false);
  assert.equal(empty[2].summary, 'Nessun ambiente');
  assert.equal(empty[3].summary, 'Facoltative');
  const incomplete = stepProgress(quote({ type: 'INTERNI', rooms: [room('a'), room('b', Number.NaN)] }));
  assert.equal(incomplete[2].done, false);
  assert.equal(incomplete[2].summary, '2 ambienti');
});

test('review lines add up to the shared domain subtotal', () => {
  const generic = quote({ workItems: [
    { id: 'a', name: 'Rasatura', price: 12.5, qty: 3, billing: 'per_sqm' },
    { id: 'b', name: '', price: 40, billing: 'fixed' },
  ] });
  const lines = reviewLines(generic);
  assert.equal(lines[1].name, 'Voce senza descrizione');
  assert.equal(lines.reduce((sum, line) => sum + line.amountCents, 0) / 100, totals(generic).subtotal);
  const rooms = quote({ type: 'INTERNI', rooms: [room('a'), room('b', 10)] });
  const roomLines = reviewLines(rooms);
  assert.equal(roomLines.reduce((sum, line) => sum + line.amountCents, 0) / 100, totals(rooms).subtotal);
  const broken = reviewLines(quote({ type: 'INTERNI', rooms: [room('c', Number.NaN)] }));
  assert.equal(broken[0].amountCents, null);
  assert.ok(broken[0].detail);
});
