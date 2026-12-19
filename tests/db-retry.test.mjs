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
          export const supabase = { from: (...args) => globalThis.__fakeDataApi(...args) };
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
