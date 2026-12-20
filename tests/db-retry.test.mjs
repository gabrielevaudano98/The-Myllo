import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const compiled = await build({
  entryPoints: ['src/services/db.ts'], bundle: true, write: false, format: 'esm',
  plugins: [{
    name: 'stub-data-api',
    setup(build) {
      build.onResolve({ filter: /integrations\/neon\/client$/ }, () => ({ path: 'stub', namespace: 'test' }));
      build.onLoad({ filter: /.*/, namespace: 'test' }, () => ({
        contents: `
          export const dataApi = { from: (...args) => globalThis.__fakeDataApi(...args) };
          export const neonAuth = { getSession: (...args) => globalThis.__fakeReplaySession(...args) };
        `,
        loader: 'js',
      }));
    },
  }],
});
const db = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));

test('a repeated client creation acknowledges only the exact existing owner record', async () => {
  const duplicate = { code: '23505', message: 'unique conflict' };
  let sameOwner = true;
  globalThis.__fakeDataApi = table => {
    assert.equal(table, 'clients');
    return {
      insert: () => ({ select: () => ({ single: async () => ({ error: duplicate }) }) }),
      select: () => ({ match: filter => {
        assert.deepEqual(filter, { id: 'c', user_id: 'u' });
        return { single: async () => sameOwner ? { data: { id: 'c' } } : { error: { code: 'PGRST116' } } };
      } }),
    };
  };
  assert.deepEqual(await db.createClient({ id: 'c' }, 'u'), { id: 'c' });
  sameOwner = false;
  await assert.rejects(db.createClient({ id: 'c' }, 'u'), error => error === duplicate);
});

const validSession = () => ({
  user: { id: 'synthetic-owner' },
  session: { userId: 'synthetic-owner', expiresAt: '2099-01-01T00:00:00.000Z' },
});

test('replay authorization bypasses the SDK and server cookie caches', async t => {
  let checks = 0;
  t.after(() => { delete globalThis.__fakeReplaySession; });
  globalThis.__fakeReplaySession = async options => {
    checks++;
    assert.deepEqual(options.query, { disableCookieCache: true });
    assert.equal(options.fetchOptions.headers['X-Force-Fetch'], 'true');
    assert.equal(options.fetchOptions.cache, 'no-store');
    assert.ok(options.fetchOptions.signal instanceof AbortSignal);
    assert.equal(options.fetchOptions.signal.aborted, false);
    return { data: validSession() };
  };
  assert.equal(await db.verifyReplaySession('synthetic-owner'), true);
  assert.equal(checks, 1);
});

test('replay denies missing, mismatched, expired and invalid session identities', async t => {
  t.after(() => { delete globalThis.__fakeReplaySession; });
  const denied = [
    null,
    { ...validSession(), user: { id: 'different-owner' } },
    { ...validSession(), session: { ...validSession().session, userId: 'different-owner' } },
    { ...validSession(), session: { ...validSession().session, expiresAt: '2000-01-01T00:00:00.000Z' } },
    { ...validSession(), session: { ...validSession().session, expiresAt: 'invalid' } },
    { user: { id: 'synthetic-owner' } },
  ];
  for (const data of denied) {
    globalThis.__fakeReplaySession = async () => ({ data });
    assert.equal(await db.verifyReplaySession('synthetic-owner'), false);
  }
});

test('replay denies unauthorized SDK results and thrown HTTP errors, including wrapped statuses', async t => {
  t.after(() => { delete globalThis.__fakeReplaySession; });
  for (const status of [401, 403]) {
    globalThis.__fakeReplaySession = async () => ({ error: { status }, data: validSession() });
    assert.equal(await db.verifyReplaySession('synthetic-owner'), false);
    for (const error of [{ status }, { error: { status } }]) {
      globalThis.__fakeReplaySession = async () => { throw error; };
      assert.equal(await db.verifyReplaySession('synthetic-owner'), false);
    }
  }
});

test('replay does not convert an uncertain session check into authorization or definite expiration', async t => {
  t.after(() => { delete globalThis.__fakeReplaySession; });
  globalThis.__fakeReplaySession = async () => ({ error: { status: 503 } });
  await assert.rejects(db.verifyReplaySession('synthetic-owner'), /REPLAY_SESSION_UNCERTAIN/);
  const networkError = new TypeError('Synthetic network error');
  globalThis.__fakeReplaySession = async () => { throw networkError; };
  await assert.rejects(db.verifyReplaySession('synthetic-owner'), error => error === networkError);
});

test('one future-version quote does not block ten valid ones and is never written back', async () => {
  const writes = [];
  const valid = Array.from({ length: 10 }, (_, i) => ({
    id: `q${i}`, client_id: 'c1', quote_number: i + 1, created_at: '2025-01-01T00:00:00Z',
    quote_data: { id: `q${i}`, rooms: [], discount: 0, totalCost: 100, schemaVersion: 1 },
  }));
  const future = { id: 'qf', client_id: 'c1', quote_number: 99, created_at: '2025-01-02T00:00:00Z',
    quote_data: { id: 'qf', schemaVersion: 99, rooms: 'new-format', extra: { keep: true } } };
  const broken = { id: 'qb', client_id: 'c1', quote_number: 100, quote_data: null };
  const before = JSON.stringify(future);
  globalThis.__fakeDataApi = table => {
    const rows = table === 'clients' ? [{ id: 'c1', name: 'Synthetic' }] : [...valid, future, broken];
    const q = { select: () => q, eq: () => q, order: async () => ({ data: rows, error: null }),
      update: () => { writes.push('update'); return q; }, upsert: () => { writes.push('upsert'); return q; } };
    return q;
  };
  const [client] = await db.getClientsWithQuotes('u');
  assert.equal(client.quotes.length, 10);
  assert.deepEqual(client.unreadableQuotes.map(u => [u.id, u.reason, u.quoteNumber]),
    [['qf', 'future-version', '99'], ['qb', 'invalid-shape', '100']]);
  assert.equal(JSON.stringify(future), before);
  assert.equal(client.unreadableQuotes[0].raw, future.quote_data);
  assert.deepEqual(writes, []);
});

test('pinned Neon SDK preserves HTTP status outside the error but does not expose Retry-After headers', async () => {
  // Use the real pinned SDK transport with a synthetic token and custom fetch.
  // No external network or provider configuration is accessed.
  const { createClient } = await import('@neon/neon-js');
  const { classifyRemoteError } = await import('../src/domain/syncRetry.ts');
  let status = 429;
  const client = createClient({ dataApi: {
    url: 'https://data.example.invalid/rest/v1', getToken: async () => 'synthetic-token',
    options: { global: { fetch: async () => new Response(JSON.stringify({ message: 'Synthetic rejection' }), {
      status, headers: { 'Retry-After': '60', 'Content-Type': 'application/json' },
    }) } },
  } });
  globalThis.__fakeDataApi = table => client.from(table);
  for (const [httpStatus, kind] of [[429, 'transient'], [503, 'transient'], [401, 'auth'], [403, 'permanent']]) {
    status = httpStatus;
    await assert.rejects(db.updateClient({ id: 'synthetic-client' }, 'synthetic-owner'), error => {
      assert.equal(error.status, status);
      assert.equal(classifyRemoteError(error).kind, kind);
      assert.equal(error.retryAfter, undefined, 'SDK hides the raw header; do not claim end-to-end Retry-After support');
      return true;
    });
  }
});

test('create quote propagates a transient ownership check and does not issue the insert', async () => {
  globalThis.__fakeDataApi = table => {
    assert.equal(table, 'clients', 'no insert after a failed ownership check');
    const query = { select: () => query, eq: () => query, single: async () => ({ status: 503, error: { message: 'Synthetic unavailable' } }) };
    return query;
  };
  await assert.rejects(db.createQuote('c', { id: 'q' }, 'u'), error => error.status === 503);
});

test('an uncertain duplicate-client reconciliation is retried rather than classified as a conflict', async () => {
  const duplicate = { code: '23505', message: 'unique conflict' };
  globalThis.__fakeDataApi = () => ({
    insert: () => ({ select: () => ({ single: async () => ({ status: 409, error: duplicate }) }) }),
    select: () => ({ match: () => ({ single: async () => ({ status: 429, error: { message: 'Synthetic throttle' } }) }) }),
  });
  await assert.rejects(db.createClient({ id: 'c' }, 'u'), error => error.status === 429);
});
