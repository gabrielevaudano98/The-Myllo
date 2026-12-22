// File purge of the daily cron (#61, #63; ADR 0013 §4) against a mocked Neon SQL endpoint and a mocked
// S3 storage. The database rules (30 days, 24 hours, pinned) are proven by database/tests/0012_attachment_purge.sql.
import test from 'node:test';
import assert from 'node:assert/strict';
import cron, { PURGE_BATCH } from '../api/cron/maintenance.ts';

const ENV = {
  CRON_SECRET: 'cron-synthetic-secret', MAINTENANCE_DATABASE_URL: 'postgresql://m:synthetic@db.example.invalid/myllo', // secret-scan:ignore (dati sintetici)
  AWS_ACCESS_KEY_ID: 'AKIDSYNTHETIC', AWS_SECRET_ACCESS_KEY: 'synthetic-secret', AWS_ENDPOINT_URL_S3: 'https://store.example.invalid',
  AWS_REGION: 'eu-central-1', ATTACHMENTS_BUCKET: 'attachments',
};
const key = n => `o/00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** `db` is the queue; `storage(key)` returns the HTTP status of the DELETE. */
async function run({ env = ENV, db = [], storage = () => 204, claimError, authorization = `Bearer ${ENV.CRON_SECRET}` } = {}) {
  const saved = { ...process.env };
  for (const name of Object.keys(ENV)) delete process.env[name];
  Object.assign(process.env, env);
  const queue = [...db];
  const sql = []; const deletes = []; const logs = [];
  const previous = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const target = new URL(String(url));
    if (target.hostname === 'store.example.invalid') {
      assert.equal(init.method, 'DELETE');
      const name = target.pathname.replace('/attachments/', '');
      deletes.push(name);
      return new Response(null, { status: storage(name) });
    }
    assert.equal(target.href, 'https://db.example.invalid/sql');
    const { query, params } = JSON.parse(init.body);
    sql.push({ query, params });
    if (query.includes('purge_claim')) {
      if (claimError) return new Response(JSON.stringify(claimError), { status: 400 });
      return new Response(JSON.stringify({ rows: [{ r: queue.slice(0, params[0]) }] }));
    }
    if (query.includes('purge_done')) {
      for (const done of JSON.parse(params[0])) queue.splice(queue.indexOf(done), 1);
      return new Response(JSON.stringify({ rows: [{ r: JSON.parse(params[0]).length }] }));
    }
    return new Response(JSON.stringify({ rows: [{ r: { throttle_deleted: 0, ip_cleared: 0 } }] }));
  };
  const original = [console.error, console.warn, console.log];
  console.error = console.warn = console.log = (...args) => logs.push(args.join(' '));
  let status; let body;
  try {
    await cron({ method: 'GET', headers: { authorization } }, { status(c) { status = c; return this; }, json(v) { body = v; }, setHeader() {} });
  } finally {
    globalThis.fetch = previous; [console.error, console.warn, console.log] = original; process.env = saved;
  }
  return { status, body, sql, deletes, queue, logs: logs.join('\n') };
}

test('deletes the claimed objects, then takes only those out of the queue; keys are not logged', async () => {
  const r = await run({ db: [key(1), key(2), key(3)], storage: name => name === key(2) ? 500 : name === key(3) ? 404 : 204 });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.files, { status: 'ok', deleted: 2, failed: 1 });
  assert.deepEqual(r.queue, [key(2)], 'a failed delete stays queued');
  assert.deepEqual(JSON.parse(r.sql.at(-1).params[1]), [key(2)]);
  assert.ok(!r.logs.includes(key(1)));
  const again = await run({ db: r.queue });
  assert.deepEqual(again.queue, [], 'the next run finishes');
});

test('bounded batch; an empty queue calls neither the storage nor «done»', async () => {
  const many = await run({ db: Array.from({ length: PURGE_BATCH + 20 }, (_, i) => key(i)) });
  assert.equal(many.deletes.length, PURGE_BATCH);
  assert.equal(many.queue.length, 20);
  const none = await run();
  assert.equal(none.deletes.length, 0);
  assert.ok(!none.sql.some(s => s.query.includes('purge_done')));
});

test('a key that is not server-generated is never signed', async () => {
  const r = await run({ db: ['o/../secret', 'logo.png'] });
  assert.equal(r.deletes.length, 0);
  assert.deepEqual(r.body.files, { status: 'ok', deleted: 0, failed: 2 });
});

test('no storage variables, or database without the functions: skipped, the rest of the maintenance runs', async () => {
  const { AWS_SECRET_ACCESS_KEY: _omit, ...noStorage } = ENV;
  const off = await run({ env: noStorage, db: [key(1)] });
  assert.equal(off.status, 200);
  assert.deepEqual(off.body.files, { status: 'not_configured' });
  assert.equal(off.sql.length, 1);
  const old = await run({ claimError: { code: '42883', message: 'function does not exist' } });
  assert.equal(old.status, 200);
  assert.deepEqual(old.body.files, { status: 'unavailable' });
  const broken = await run({ claimError: { code: 'XX000' } });
  assert.equal(broken.status, 502);
});

test('secret and database URL required before anything is deleted', async () => {
  for (const [options, status] of [[{ env: {} }, 503], [{ authorization: 'Bearer wrong' }, 401]]) {
    const r = await run({ db: [key(1)], ...options });
    assert.equal(r.status, status);
    assert.equal(r.sql.length + r.deletes.length, 0);
  }
});
