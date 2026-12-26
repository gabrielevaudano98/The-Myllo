// Notifications on the devices: what they say, the scheduled sender against a mocked database and push
// service, and the service worker. When something is due is proven by database/tests/0018_notifications.sql.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as webpush from 'web-push';
import cron, { LEAD_MINUTES } from '../api/cron/notifications.ts';
import { dueMessages } from '../src/domain/notifications.ts';
import { renderWorker } from '../scripts/build-sw.mjs';

const task = (n, extra = {}) => ({ item: `note:${n}`, due: '2026-06-15', kind: 'task', clientId: `c${n}`, client: `Cliente ${n}`, text: `Attività ${n}`, ...extra });
const call = { item: 'call:q1', due: '2026-06-15', kind: 'call', clientId: 'c9', quoteId: 'q1', client: 'Maria Prova' };

test('a task with a time speaks for itself, the things of the day come together', () => {
  const messages = dueMessages([task(1, { time: '15:30', due: '2026-06-15 15:30' }), task(2), call, task(3), task(4), task(5)]);
  assert.deepEqual(messages.map(m => m.title), ['Alle 15:30: Attività 1', 'Oggi hai 5 cose da fare']);
  assert.equal(messages[0].body, 'Cliente 1');
  assert.equal(messages[0].url, '/#/clienti/c1');
  assert.equal(messages[1].body, 'Attività 2 (Cliente 2)\nRichiama Maria Prova\nAttività 3 (Cliente 3)\ne altre 2');
  assert.equal(messages[1].url, '/#/attivita');
  assert.equal(messages[1].items.length, 5);
});

test('one thing alone is said plainly; long texts are cut; nothing due, nothing sent', () => {
  assert.deepEqual(dueMessages([]), []);
  const [only] = dueMessages([call]);
  assert.equal(only.title, 'Richiama Maria Prova');
  assert.equal(only.body, 'Da richiamare oggi');
  const [long] = dueMessages([task(1, { text: `riga\n${'a'.repeat(500)}` })]);
  assert.ok(long.title.length <= 100 && long.title.endsWith('…') && !long.title.includes('\n'));
  assert.equal(dueMessages([task(1, { time: '00:10', tomorrow: true })])[0].title, 'Domani alle 00:10: Attività 1');
});

const keys = webpush.generateVAPIDKeys();
const device = (id, host = 'fcm.googleapis.com') => {
  const ecdh = createECDH('prime256v1');
  return { id, endpoint: `https://${host}/send/${id}`, p256dh: ecdh.generateKeys().toString('base64url'), auth: randomBytes(16).toString('base64url') };
};
const ENV = { CRON_SECRET: 'cron-synthetic-secret', MAINTENANCE_DATABASE_URL: 'postgresql://m:synthetic@db.example.invalid/myllo', VITE_PUSH_PUBLIC_KEY: keys.publicKey, PUSH_PRIVATE_KEY: keys.privateKey }; // secret-scan:ignore (dati sintetici)

/** `answer(id)` is the status of the push service for a device. */
async function run({ env = ENV, people = [], answer = () => 201, authorization = `Bearer ${ENV.CRON_SECRET}` } = {}) {
  const saved = { ...process.env };
  for (const name of [...Object.keys(ENV), 'VERCEL_ENV', 'PUBLIC_APP_URL']) delete process.env[name];
  Object.assign(process.env, env);
  const sql = []; const pushes = []; const logs = [];
  const previous = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const target = new URL(String(url));
    if (target.hostname === 'db.example.invalid') {
      const { query, params } = JSON.parse(init.body);
      sql.push({ query, params });
      return new Response(JSON.stringify({ rows: [{ r: query.includes('claim') ? people : 0 }] }));
    }
    const id = target.pathname.split('/').at(-1);
    pushes.push({ id, headers: init.headers, body: Buffer.from(init.body), redirect: init.redirect });
    const status = answer(id);
    if (status === 'down') throw new TypeError('network');
    return new Response(null, { status });
  };
  const original = [console.error, console.warn, console.log];
  console.error = console.warn = console.log = (...args) => logs.push(args.join(' '));
  let status; let body;
  try {
    await cron({ method: 'GET', headers: { authorization } }, { status(c) { status = c; return this; }, json(v) { body = v; }, setHeader() {} });
  } finally {
    globalThis.fetch = previous; [console.error, console.warn, console.log] = original; process.env = saved;
  }
  return { status, body, sql, pushes, logs: logs.join('\n') };
}

test('each device of the person gets the message, encrypted and signed; nothing personal in the logs', async () => {
  const r = await run({ people: [{ user: 'u1', items: [task(1)], devices: [device('a'), device('b', 'web.push.apple.com')] }] });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { status: 'ok', sent: 1, gone: 0, retry: 0 });
  assert.deepEqual(r.sql.map(s => s.params), [[LEAD_MINUTES]], 'nothing to report back');
  assert.deepEqual(r.pushes.map(p => p.id).sort(), ['a', 'b']);
  for (const push of r.pushes) {
    assert.match(push.headers.Authorization, /^vapid t=/);
    assert.equal(push.headers['Content-Encoding'], 'aes128gcm');
    assert.equal(push.redirect, 'error');
    assert.ok(!push.body.includes('Attività 1') && !push.body.includes('Cliente 1'));
  }
  assert.ok(!/Cliente|Attività|fcm|u1/.test(r.logs), r.logs);
});

test('a device that is gone is forgotten; what reached nobody is tried again; our own bad key costs no device', async () => {
  const r = await run({
    people: [
      { user: 'u1', items: [task(1)], devices: [device('gone'), device('ok')] },
      { user: 'u2', items: [task(2), task(3)], devices: [device('down')] },
      { user: 'u3', items: [call], devices: [device('refused')] },
      { user: 'u4', items: [task(4)], devices: [device('gone4')] },
    ],
    answer: id => id.startsWith('gone') ? 410 : id === 'down' ? 'down' : id === 'refused' ? 403 : 201,
  });
  assert.deepEqual(r.body, { status: 'ok', sent: 1, gone: 2, retry: 3 });
  const [gone, retry] = r.sql.at(-1).params.map(value => JSON.parse(value));
  assert.deepEqual(gone.sort(), ['gone', 'gone4']);
  assert.deepEqual(retry.map(item => `${item.user} ${item.item}`).sort(), ['u2 note:2', 'u2 note:3', 'u3 call:q1']);
});

test('only the scheduler, only in production, only with its keys', async () => {
  assert.equal((await run({ authorization: 'Bearer no' })).status, 401);
  for (const env of [{}, { ...ENV, PUSH_PRIVATE_KEY: '' }, { ...ENV, VERCEL_ENV: 'preview' }]) {
    const r = await run({ env, people: [{ user: 'u1', items: [task(1)], devices: [device('a')] }] });
    assert.equal(r.status, 503);
    assert.equal(r.sql.length + r.pushes.length, 0);
  }
  assert.equal((await run({ env: { ...ENV, VERCEL_ENV: 'production' } })).status, 200);
});

test('the schedule fits the Hobby plan: every 15 minutes, Italian daytime', () => {
  const { schedules } = JSON.parse(readFileSync('vercel.json', 'utf8'));
  assert.deepEqual(schedules, { notifications: { path: '/api/cron/notifications', requestMethod: 'GET', schedule: '*/15 5-22 * * *', timezone: 'Europe/Rome' } });
  assert.ok(LEAD_MINUTES >= 30, 'two runs can be 30 minutes apart: a time is announced before, never after');
});

function worker({ tabs = [] } = {}) {
  const handlers = {}; const log = { shown: [], opened: [], posted: [], focused: 0 };
  const self = {
    location: { origin: 'https://app.test' }, addEventListener: (type, fn) => { handlers[type] = fn; },
    registration: { showNotification: async (title, options) => { log.shown.push({ title, ...options }); } },
    clients: { matchAll: async () => tabs.map(url => ({ url, postMessage: data => log.posted.push(data), focus: async () => { log.focused++; } })), openWindow: async url => { log.opened.push(url); } },
  };
  vm.runInNewContext(renderWorker('v1', ['/index.html']), { self, caches: {}, Request: class {}, URL, Set, Promise, setTimeout, clearTimeout, MessageChannel: class {} });
  const fire = async (type, event) => { let done; handlers[type]({ waitUntil: p => { done = p; }, ...event }); await done; };
  return { log, fire };
}
const tap = url => ({ notification: { data: { url }, close() {} } });

test('service worker: every push shows something; a tap opens the app at the right place and nowhere else', async () => {
  const sw = worker();
  await sw.fire('push', { data: { json: () => ({ title: 'Alle 15:30: Chiavi', body: 'Maria', url: '/#/clienti/c1', tag: 't' }) } });
  await sw.fire('push', { data: { json: () => { throw new SyntaxError(); } } });
  await sw.fire('push', {});
  assert.deepEqual(sw.log.shown.map(n => n.title), ['Alle 15:30: Chiavi', 'Myllo', 'Myllo']);
  await sw.fire('notificationclick', tap('/#/clienti/c1'));
  await sw.fire('notificationclick', tap('https://evil.example/'));
  assert.deepEqual(sw.log.opened, ['/#/clienti/c1', '/']);
  // The page of the customer (/c) is not the app: it must not be taken over.
  const open = worker({ tabs: ['https://app.test/c/token', 'https://app.test/#/preventivi'] });
  await open.fire('notificationclick', tap('/#/attivita'));
  assert.deepEqual(open.log.posted.map(m => m.url), ['/#/attivita']);
  assert.equal(open.log.focused, 1);
  assert.equal(open.log.opened.length, 0);
});
