// The app offers customer links only when the public page is switched on (#57).
import test from 'node:test';
import assert from 'node:assert/strict';
import { publicPageReady } from '../src/services/remote/publicPage.ts';

const reply = (status, body) => async () => new Response(body === undefined ? '' : JSON.stringify(body), { status });

test('503 not_configured: page off', async () => {
  assert.equal(await publicPageReady(reply(503, { status: 'not_configured' })), false);
});
test('404 for a request without token: page on', async () => {
  assert.equal(await publicPageReady(reply(404, { status: 'not_found' })), true);
});
test('other answers and network errors: unknown, keep what the device knew', async () => {
  assert.equal(await publicPageReady(reply(503, { status: 'unavailable' })), null);
  assert.equal(await publicPageReady(reply(200, '<html>')), null);
  assert.equal(await publicPageReady(async () => { throw new TypeError('offline'); }), null);
});
