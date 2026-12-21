import test from 'node:test';
import assert from 'node:assert/strict';
import { returningErrors, serviceError } from '../src/integrations/neon/answers.ts';

// The shape the pinned SDK throws: its own code outside, the service's answer in `.error`.
const thrown = answer => Object.assign(new Error('Invalid login credentials'), { code: 'invalid_credentials', status: 400, error: answer });
const answer = { code: 'INVALID_EMAIL_OR_PASSWORD', message: 'Invalid email or password', status: 401 };

test('a refusal of the service is returned with its original code and status', async () => {
  const client = returningErrors({ signIn: { email: async () => { throw thrown(answer); } } });
  assert.deepEqual(await client.signIn.email({}), { data: null, error: answer });
});

test('answers, arguments and plain values pass through unchanged', async () => {
  const client = returningErrors({ version: 1, getSession: async input => ({ data: input, error: null }), now: () => 5 });
  assert.deepEqual(await client.getSession({ a: 1 }), { data: { a: 1 }, error: null });
  assert.equal(client.now(), 5);
  assert.equal(client.version, 1);
});

test('network failures and cancellations still reject', async () => {
  const offline = new TypeError('Failed to fetch');
  await assert.rejects(returningErrors({ call: async () => { throw offline; } }).call(), error => error === offline);
  assert.equal(serviceError(new DOMException('Aborted', 'AbortError')), null);
  assert.equal(serviceError({ error: 'text' }), null);
  assert.equal(serviceError(null), null);
});
