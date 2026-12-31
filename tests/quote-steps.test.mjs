import assert from 'node:assert/strict';
import test from 'node:test';
import {
  blockingIssue, hasWork, nextStep, resumeStep, parseStoredStep, previousStep, QUOTE_STEPS, reviewLines, priceWarnings, sendIssues, stepCopy, stepIssue, stepProgress, stepStorageKey, SUBJECT_REQUIRED,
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
    assert.deepEqual(QUOTE_STEPS.map(step => stepCopy(step, type).label), ['Lavori', 'Prezzi', 'Documento', 'Invia']);
  }
  assert.equal(stepCopy(1, 'INTERNI').title, 'Stanze e misure');
  assert.equal(stepCopy(1, 'GENERICA').title, 'Lavori da fare');
  assert.equal(stepCopy(2, 'ESTERNI').enter, 'Prosegui ai prezzi');
});

test('only a wrong discount stops a forward move; backward moves never block', () => {
  assert.equal(stepIssue(1, { discountError: 'x' }), null);
  assert.deepEqual(stepIssue(2, { discountError: 'Sconto troppo alto' }), { step: 2, field: 'quote-discount', message: 'Sconto troppo alto' });
  assert.equal(stepIssue(3, { discountError: 'x' }), null);
  assert.equal(stepIssue(4, { discountError: 'x' }), null);
  assert.equal(blockingIssue(1, 2, { discountError: 'x' }), null);
  // Jumping from 1 to 4 stops at the failing step.
  assert.equal(blockingIssue(1, 4, { discountError: 'x' }).step, 2);
  assert.equal(blockingIssue(1, 4, { discountError: null }), null);
  assert.equal(blockingIssue(4, 1, { discountError: 'x' }), null);
  assert.equal(nextStep(4), null);
  assert.equal(previousStep(1), null);
  assert.equal(nextStep(2), 3);
});

test('resume: only valid stored steps, new key without document data, no work opens on Lavori', () => {
  assert.equal(parseStoredStep('3'), 3);
  assert.equal(parseStoredStep(null), 1);
  assert.equal(parseStoredStep('4'), 4);
  assert.equal(parseStoredStep('5'), 1);
  assert.equal(parseStoredStep('abc'), 1);
  // Not «myllo:quote-step:» or «myllo:quote-passo:»: their values belong to the older paths.
  assert.equal(stepStorageKey('uuid-1'), 'myllo:quote-fase:uuid-1');
  assert.equal(resumeStep(3, { hasWork: true }), 3);
  assert.equal(resumeStep(3, { hasWork: false }), 1);
  assert.equal(resumeStep(3, { hasWork: true, discountError: 'x' }), 2);
  assert.equal(hasWork(quote()), false);
  assert.equal(hasWork(quote({ workItems: [{ id: 'a' }] })), true);
  assert.equal(hasWork(quote({ type: 'INTERNI', workItems: [{ id: 'a' }] })), false);
  assert.equal(hasWork(quote({ type: 'INTERNI', rooms: [room('a')] })), true);
});

test('before sending: a missing title is the first error; the email is asked in its channel', () => {
  const checks = {
    errors: [{ id: 'empty', severity: 'error', target: 'items', message: 'Vuoto' }],
    warnings: [{ id: 'mail', severity: 'warning', target: 'client-email', message: 'Email' }, { id: 'company', severity: 'warning', target: 'company', message: 'Impresa' }],
  };
  const missing = sendIssues(checks, '  ');
  assert.deepEqual(missing.errors.map(issue => issue.id), ['subject', 'empty']);
  assert.equal(missing.errors[0].message, SUBJECT_REQUIRED);
  assert.deepEqual(missing.warnings.map(issue => issue.id), ['company']);
  assert.deepEqual(sendIssues({ errors: [], warnings: [] }, 'Facciata'), { errors: [], warnings: [] });
  assert.equal(checks.errors.length, 1, 'the checks are not changed');
});

test('progress summaries per type', () => {
  const generic = stepProgress(quote({ workItems: [{ id: 'a', name: 'A', price: 10, qty: 2, billing: 'fixed' }], customModules: [{ id: 'm', title: 'G', content: '' }], notes: 'Chiavi' }));
  assert.deepEqual(generic[1], { done: true, summary: '1 lavorazione' });
  assert.deepEqual(generic[3], { done: true, summary: '1 testo pronto e note per il cliente' });
  const empty = stepProgress(quote({ type: 'INTERNI' }));
  assert.deepEqual(empty[1], { done: false, summary: 'Nessuna stanza' });
  assert.deepEqual(empty[3], { done: false, summary: 'Facoltativi' });
  const incomplete = stepProgress(quote({ type: 'INTERNI', rooms: [room('a'), room('b', Number.NaN)] }));
  assert.deepEqual(incomplete[1], { done: false, summary: '2 stanze' });
});

test('review lines add up to the shared domain subtotal', () => {
  const generic = quote({ workItems: [
    { id: 'a', name: 'Rasatura', price: 12.5, qty: 3, billing: 'per_sqm' },
    { id: 'b', name: '', price: 40, billing: 'fixed' },
  ] });
  const lines = reviewLines(generic);
  assert.equal(lines[1].name, 'Lavorazione senza descrizione');
  assert.equal(lines.reduce((sum, line) => sum + line.amountCents, 0) / 100, totals(generic).subtotal);
  const rooms = quote({ type: 'INTERNI', rooms: [room('a'), room('b', 10)] });
  const roomLines = reviewLines(rooms);
  assert.equal(roomLines.reduce((sum, line) => sum + line.amountCents, 0) / 100, totals(rooms).subtotal);
  const broken = reviewLines(quote({ type: 'INTERNI', rooms: [room('c', Number.NaN)] }));
  assert.equal(broken[0].amountCents, null);
  assert.ok(broken[0].detail);
});

test('work at 0 € is said before sending, room by room and row by row, and never blocks', () => {
  const work = items => ({ id: 'q', type: 'GENERICA', rooms: [], workItems: items });
  const row = (id, patch) => ({ id, name: id, price: 10, billing: 'fixed', qty: 1, ...patch });
  assert.deepEqual(priceWarnings(work([row('A'), row('B', { price: 0 })]), 1000).map(w => [w.severity, w.target, w.itemId]), [['warning', 'price', 'B']]);
  assert.deepEqual(priceWarnings(work([row('A')]), 1000), []);
  assert.deepEqual(priceWarnings(work([]), 0), []);
  assert.equal(priceWarnings(work([row('A')]), 0)[0].target, 'discount');
  // Nothing to discount: quantity 0 or optional only.
  assert.equal(priceWarnings(work([row('A', { optional: true })]), 0)[0].target, 'works');
  assert.equal(priceWarnings(work([row('A', { qty: 0 })]), 0)[0].target, 'works');
  const extra = (id, name, price) => ({ id, name, price, type: 'fixed', quantity: 1 });
  const room = { id: 'r', name: 'Bagno', totalArea: 10, areaWalls: 10, areaCeiling: 0, extras: [extra('1', 'Rasatura', 50), extra('2', 'Stucco', 0)] };
  const [stucco, ...rest] = priceWarnings({ id: 'q', type: 'INTERNI', rooms: [room], workItems: [] }, 5000);
  assert.deepEqual([stucco.roomId, stucco.message, rest.length], ['r', 'Bagno: «Stucco» non ha un prezzo.', 0]);
});
