// api/attachments.ts against mocked Data API, object storage and SQL endpoint.
// The mock Data API scopes rows by token (RLS itself is proven in database/tests/0006).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import handler, { MAX_ATTACHMENT_BYTES, resetRateLimit } from '../api/attachments.ts';

const env = {
  VITE_NEON_DATA_API_URL: 'https://data.example.invalid', MAINTENANCE_DATABASE_URL: 'postgresql://m:synthetic@db.example.invalid/myllo', // secret-scan:ignore (dati sintetici)
  AWS_ACCESS_KEY_ID: 'AKIDSYNTHETIC', AWS_SECRET_ACCESS_KEY: 'synthetic-secret', AWS_ENDPOINT_URL_S3: 'https://store.example.invalid',
  AWS_REGION: 'eu-central-1', ATTACHMENTS_BUCKET: 'attachments',
};
const content = Buffer.from('synthetic-jpeg-bytes');
const sha256 = createHash('sha256').update(content).digest('hex');
const file = { kind: 'reference', mime: 'image/jpeg', bytes: content.length, sha256, quoteId: 'quote-a' };

const rows = new Map(); // id -> row with owner
const objects = new Map(); // storage path -> { bytes, mime, checksum }
let calls = [];
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
function mockFetch(input, init = {}) {
  const url = new URL(String(input));
  const method = init.method ?? 'GET';
  calls.push(`${method} ${url.host}${url.pathname}`);
  if (url.host === 'data.example.invalid') {
    const user = init.headers.Authorization.slice('Bearer '.length);
    const id = url.searchParams.get('id')?.slice(3);
    const visible = rows.get(id)?.owner === user ? [rows.get(id)] : [];
    if (method === 'GET') return json(visible);
    if (method === 'PATCH') {
      if (visible[0]?.pinned) return json({ code: 'P0001', message: 'myllo_attachment_pinned' }, 400);
      for (const row of visible) row.deleted_at = 'now';
      return json(visible);
    }
    const body = JSON.parse(init.body);
    assert.ok(!('object_key' in body) && !('status' in body), 'server-owned columns are never sent');
    if (body.quote_id && body.quote_id !== `quote-${user}`) return json({ code: '23503', message: 'myllo_parent_not_found' }, 409);
    if (rows.has(body.id)) return json({ code: '23505' }, 409);
    const row = { ...body, owner: user, object_key: `o/${randomUUID()}`, status: 'pending', deleted_at: null };
    rows.set(body.id, row);
    return json([row], 201);
  }
  if (url.host === 'store.example.invalid') {
    const stored = objects.get(url.pathname);
    if (method === 'DELETE') { objects.delete(url.pathname); return new Response(null, { status: 204 }); }
    assert.equal(method, 'HEAD');
    if (!stored) return new Response(null, { status: 404 });
    return new Response(null, { headers: { 'content-length': String(stored.bytes), 'content-type': stored.mime, 'x-amz-checksum-sha256': stored.checksum } });
  }
  if (url.host === 'db.example.invalid') {
    const [id] = JSON.parse(init.body).params;
    rows.get(id).status = 'ready';
    return json({ rows: [{ '?column?': 1 }] });
  }
  throw new Error('Unexpected request in isolated test');
}

async function call(body, { user = 'a', method = 'POST', token = `Bearer ${user}`, overrides = {} } = {}) {
  const previous = { fetch: globalThis.fetch, env: { ...process.env }, error: console.error };
  Object.assign(process.env, env);
  for (const [name, value] of Object.entries(overrides)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
  globalThis.fetch = mockFetch;
  console.error = () => {};
  const out = {};
  const res = { status(code) { out.status = code; return this; }, json(value) { out.body = value; } };
  try { await handler({ method, headers: token ? { authorization: token } : {}, body }, res); }
  finally { globalThis.fetch = previous.fetch; process.env = previous.env; console.error = previous.error; }
  return out;
}

const put = (id, override = {}) => {
  const row = rows.get(id);
  objects.set(`/attachments/${row.object_key}`, { bytes: content.length, mime: 'image/jpeg', checksum: Buffer.from(sha256, 'hex').toString('base64'), ...override });
};
const mine = { ...file, quoteId: 'quote-a' };
const create = async (extra = {}) => {
  const id = randomUUID();
  const response = await call({ op: 'upload', id, ...mine, ...extra });
  assert.equal(response.status, 200, JSON.stringify(response.body));
  return { id, ...response.body };
};

test.beforeEach(() => { rows.clear(); objects.clear(); calls = []; resetRateLimit(); });

test('401 without a session, 503 while the provider is not configured, nothing is contacted', async () => {
  assert.equal((await call({}, { token: null })).status, 401);
  for (const name of ['AWS_SECRET_ACCESS_KEY', 'ATTACHMENTS_BUCKET', 'MAINTENANCE_DATABASE_URL']) {
    const response = await call({ op: 'upload', id: randomUUID(), ...mine }, { overrides: { [name]: undefined } });
    assert.equal(response.status, 503);
    assert.equal(response.body.code, 'NOT_CONFIGURED');
  }
  assert.deepEqual(calls, []);
});

test('upload signs a PUT only after the row passed RLS, then complete marks it ready and url signs a GET', async () => {
  const { id, upload } = await create();
  assert.match(upload.url, /^https:\/\/store\.example\.invalid\/attachments\/o\/[0-9a-f-]{36}\?/);
  assert.equal(upload.headers['Content-Type'], 'image/jpeg');
  assert.equal((await call({ op: 'url', id })).body.code, 'NOT_READY');
  put(id);
  assert.deepEqual((await call({ op: 'complete', id })).body, { id, status: 'ready' });
  const signed = await call({ op: 'url', id });
  assert.equal(signed.status, 200);
  assert.match(signed.body.url, /X-Amz-Expires=300&/);
});

test('another company gets 404 for url, complete, delete and re-upload of the same id', async () => {
  const { id } = await create();
  put(id);
  await call({ op: 'complete', id });
  for (const op of ['url', 'complete', 'delete']) {
    const response = await call({ op, id }, { user: 'b' });
    assert.equal(response.status, 404, op);
    assert.ok(!JSON.stringify(response.body).includes('o/'));
  }
  assert.equal((await call({ op: 'upload', id, ...file, quoteId: 'quote-b' }, { user: 'b' })).status, 404);
  assert.equal((await call({ op: 'upload', id: randomUUID(), ...mine }, { user: 'b' })).body.code, 'PARENT_NOT_FOUND');
});

test('a key or status supplied by the caller is ignored', async () => {
  const forged = 'o/11111111-1111-4111-8111-111111111111';
  const { id, upload } = await create({ object_key: forged, objectKey: forged, status: 'ready' });
  assert.ok(!upload.url.includes(forged));
  assert.notEqual(rows.get(id).object_key, forged);
  assert.equal((await call({ op: 'url', id: forged })).status, 400);
});

test('complete without the object is rejected; a different object is deleted and rejected', async () => {
  const { id } = await create();
  const missing = await call({ op: 'complete', id });
  assert.equal(missing.status, 409);
  assert.equal(missing.body.code, 'OBJECT_MISSING');
  for (const wrong of [{ bytes: 5 }, { mime: 'text/html' }, { checksum: 'AAAA' }, { checksum: '' }]) {
    put(id, wrong);
    assert.equal((await call({ op: 'complete', id })).body.code, 'OBJECT_MISMATCH', JSON.stringify(wrong));
    assert.equal(objects.size, 0);
  }
  assert.equal(rows.get(id).status, 'pending');
  assert.ok(!calls.some(entry => entry.includes('/sql')));
});

test('mime, size and field limits are enforced before anything is signed', async () => {
  const cases = [
    [{ mime: 'image/svg+xml' }, 415], [{ mime: 'image/heic' }, 415], [{ mime: 'application/pdf' }, 415], [{ kind: 'revision_pdf' }, 415],
    [{ bytes: MAX_ATTACHMENT_BYTES + 1 }, 413], [{ bytes: 0 }, 400], [{ sha256: 'x' }, 400], [{ visibility: 'public' }, 400],
    [{ caption: 'x'.repeat(501) }, 400], [{ kind: 'other' }, 400], [{ quoteId: 'a&select=*' }, 400],
  ];
  for (const [override, status] of cases) assert.equal((await call({ op: 'upload', id: randomUUID(), ...mine, ...override })).status, status, JSON.stringify(override));
  assert.deepEqual(calls, []);
});

test('the same id resumes; different bytes under it are refused; a pinned file stays', async () => {
  const { id } = await create();
  assert.equal((await call({ op: 'upload', id, ...mine })).body.status, 'pending');
  assert.equal((await call({ op: 'upload', id, ...mine, bytes: 3 })).body.code, 'ID_CONFLICT');
  rows.get(id).pinned = true;
  assert.equal((await call({ op: 'delete', id })).body.code, 'PINNED');
  rows.get(id).pinned = false;
  assert.equal((await call({ op: 'delete', id })).status, 200);
  assert.equal((await call({ op: 'url', id })).status, 404);
});
