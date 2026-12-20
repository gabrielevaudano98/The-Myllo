import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyError, errorMessage, saveStatusView, formatClock } from '../src/services/errors.ts';

const http = status => Object.assign(new Error('request failed'), { status });

test('4xx maps to actionable, consistent kinds', () => {
  assert.equal(classifyError(http(400), true).kind, 'validation');
  assert.equal(classifyError(http(422), true).kind, 'validation');
  assert.equal(classifyError(http(401), true).kind, 'auth');
  assert.equal(classifyError(http(403), true).kind, 'forbidden');
  assert.equal(classifyError(http(404), true).kind, 'not-found');
  assert.equal(classifyError(http(409), true).kind, 'conflict');
  assert.equal(classifyError(http(429), true).kind, 'rate-limit');
  assert.equal(classifyError(new Error('JWT expired'), true).kind, 'auth');
});

test('5xx and gateway errors are a retryable server problem; 504/408 are timeouts', () => {
  for (const s of [500, 502, 503]) { const e = classifyError(http(s), true); assert.equal(e.kind, 'server'); assert.equal(e.retryable, true); }
  assert.equal(classifyError(http(504), true).kind, 'timeout');
  assert.equal(classifyError(http(408), true).kind, 'timeout');
});

test('timeout and abort are recognised', () => {
  assert.equal(classifyError(Object.assign(new Error('x'), { name: 'TimeoutError' }), true).kind, 'timeout');
  assert.equal(classifyError(Object.assign(new Error('x'), { name: 'AbortError' }), true).kind, 'timeout');
  assert.equal(classifyError(new Error('request timed out'), true).kind, 'timeout');
});

test('offline wins over any transport failure; online transport failure is also offline-like', () => {
  assert.equal(classifyError(new TypeError('Failed to fetch'), false).kind, 'offline');
  assert.equal(classifyError(new TypeError('Failed to fetch'), true).kind, 'offline');
  assert.equal(classifyError(new Error('whatever'), false).kind, 'offline');
});

test('a render crash is not mistaken for a network failure', () => {
  assert.equal(classifyError(new TypeError("Cannot read properties of undefined (reading 'x')"), true).kind, 'unknown');
});

test('browser storage full and new-version chunk failures', () => {
  assert.equal(classifyError(Object.assign(new Error('q'), { name: 'QuotaExceededError' }), true).kind, 'storage-full');
  assert.equal(classifyError(new TypeError('Failed to fetch dynamically imported module: /a.js'), true).kind, 'new-version');
});

test('messages are Italian, free of codes and stack, and the same for the same kind', () => {
  for (const s of [400, 401, 403, 404, 409, 429, 500, 503, 504]) {
    const m = errorMessage(http(s), true);
    assert.doesNotMatch(m, /\d{3}|\berror\b|undefined/i);
    assert.match(m, /[a-zàèéìòù]/);
  }
  assert.equal(errorMessage(http(500), true), errorMessage(http(502), true));
  assert.equal(classifyError(http(500), true).code, '500');
});

test('save states use the design-system wording', () => {
  assert.equal(saveStatusView({ state: 'saving' }).text, 'Salvataggio…');
  assert.equal(saveStatusView({ state: 'failed' }).text, 'Non salvato');
  assert.deepEqual(saveStatusView({ state: 'idle' }), { tone: 'info', text: 'Nessuna modifica da salvare', short: 'Nessuna modifica' });
  assert.deepEqual(saveStatusView({ state: 'dirty' }), { tone: 'warning', text: 'Modifiche non salvate', short: 'Non salvato' });
  assert.deepEqual(saveStatusView({ state: 'saved', at: new Date(2026, 0, 1, 9, 5), offline: true }),
    { tone: 'offline', text: 'Salvato offline · 09:05', short: 'Salvato offline', time: '09:05' });
  assert.deepEqual(saveStatusView({ state: 'saved', at: new Date(2026, 0, 1, 9, 5) }),
    { tone: 'success', text: 'Salvato sul dispositivo · 09:05', short: 'Salvato qui', time: '09:05' });
  assert.equal(formatClock(new Date(2026, 0, 1, 23, 59)), '23:59');
});
