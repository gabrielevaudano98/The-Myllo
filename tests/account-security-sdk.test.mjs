import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthClient } from '@neon/neon-js/auth';

test('native SDK forces network identity read instead of returning cached account', async () => {
  const previous = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, options) => {
    const url = new URL(input);
    calls.push({ url, headers: new Headers(options?.headers) });
    const id = String(calls.length);
    const createdAt = new Date().toISOString();
    return Response.json({
      session: { id: 's'+id, userId: 'u'+id, token: 'synthetic-not-a-token', createdAt, updatedAt: createdAt, expiresAt: '2099-01-01' },
      user: { id: 'u'+id, emailVerified: true, email: 'synthetic@example.invalid', name: 'Synthetic', createdAt, updatedAt: createdAt },
    });
  };
  try {
    const auth = createAuthClient('https://auth.example.invalid');
    const original = await auth.getSession();
    assert.equal(original.data?.user?.id, 'u1');
    const fresh = await auth.getSession({
      query: { disableCookieCache: true },
      fetchOptions: { headers: { 'X-Force-Fetch': 'true' } },
    });
    assert.equal(fresh.data?.user?.id, 'u2');
    assert.equal(calls.length, 2);
    assert.equal(calls[1].url.searchParams.get('disableCookieCache'), 'true');
    assert.equal(calls[1].headers.has('x-force-fetch'), false);
  } finally {
    globalThis.fetch = previous;
  }
});
