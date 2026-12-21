import test from 'node:test';
import assert from 'node:assert/strict';
import { interpretSendResponse, unreachableOutcome } from '../src/domain/quoteEmailOutcome.ts';

const expected = { recipient: 'fixture@example.com', quoteNumber: '42', quoteId: 'q' };
const accepted = { sent: true, status: 'accepted', recipient: 'fixture@example.com', quoteId: 'q', quoteNumber: '42', document: { sha256: 'abc', bytes: 10 } };

test('accepted names the authoritative recipient and number and does not claim delivery', () => {
  const outcome = interpretSendResponse(true, 200, accepted, expected);
  assert.equal(outcome.kind, 'accepted');
  assert.match(outcome.message, /n\. 42 accettato dal servizio email per l’invio a fixture@example\.com/);
  assert.match(outcome.message, /consegna non è ancora confermata/);
  assert.doesNotMatch(outcome.message, /consegnat[oa] a|recapitat/);
  assert.equal(outcome.documentRef, 'abc');
});

test('server recipient wins over the local state in the message', () => {
  const outcome = interpretSendResponse(true, 200, { ...accepted, recipient: 'server@example.com' }, expected);
  assert.match(outcome.message, /server@example\.com/);
  assert.doesNotMatch(outcome.message.split('Attenzione')[0], /fixture@example\.com/);
  assert.match(outcome.message, /Attenzione/);
});

test('legacy or incomplete success is unknown and asks to verify', () => {
  for (const body of [{ sent: true, recipient: 'x@example.com' }, {}, { ...accepted, quoteId: 'other' }]) {
    const outcome = interpretSendResponse(true, 200, body, expected);
    assert.equal(outcome.kind, 'unknown');
    assert.equal(outcome.retry, 'verify');
  }
  assert.equal(unreachableOutcome().kind, 'unknown');
});

test('refusals distinguish stale data, safe retry and unknown outcome', () => {
  const changed = interpretSendResponse(false, 409, { sent: false, code: 'RECIPIENT_CHANGED', retry: 'after-review', error: 'Cambiato' }, expected);
  assert.deepEqual([changed.kind, changed.retry, changed.stale, changed.message], ['not-sent', 'after-review', true, 'Cambiato']);
  const missing = interpretSendResponse(false, 409, { code: 'RECIPIENT_MISSING', retry: 'after-review' }, expected);
  assert.equal(missing.stale, true);
  // #28: a total that differs from the synchronized quote means the server copy is behind.
  const total = interpretSendResponse(false, 409, { sent: false, code: 'QUOTE_TOTAL_MISMATCH', retry: 'after-review', error: 'Totale' }, expected);
  assert.deepEqual([total.kind, total.retry, total.stale], ['not-sent', 'after-review', true]);
  const down = interpretSendResponse(false, 503, { code: 'EMAIL_PROVIDER_UNAVAILABLE', retry: 'safe', error: 'Non disponibile' }, expected);
  assert.deepEqual([down.kind, down.retry, down.stale], ['not-sent', 'safe', false]);
  const timeout = interpretSendResponse(false, 504, {}, expected);
  assert.deepEqual([timeout.kind, timeout.retry], ['unknown', 'verify']);
});
