import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { collectPrecache, cssAssetUrls, renderKillWorker, renderWorker } from '../scripts/build-sw.mjs';
import { isIos, isNativeShell } from '../src/services/pwa.ts';

const manifest = {
  'index.html': { file: 'assets/index-a.js', css: ['assets/index-a.css'], dynamicImports: ['_editor.js'], isEntry: true },
  '_editor.js': { file: 'assets/editor-b.js', imports: ['index.html'], assets: ['assets/x.woff2'] },
  'client.html': { file: 'assets/client-c.js', isEntry: true },
};
const html = '<link rel="manifest" href="/assets/m.webmanifest" /><link href="/assets/fonts/W.woff2"><a href="//evil.example/x"></a><script src="/assets/index-a.js"></script>';

test('precache holds the app shell and its assets, lazy chunks included, never the customer area', () => {
  assert.deepEqual(collectPrecache(manifest, html), [
    '/assets/editor-b.js', '/assets/fonts/W.woff2', '/assets/index-a.css', '/assets/index-a.js', '/assets/m.webmanifest', '/assets/x.woff2', '/index.html',
  ]);
});

test('fonts loaded by the precached CSS are precached too (#58 C2: no font preload in index.html)', () => {
  const css = '@font-face{src:url("/assets/fonts/A.woff2") format("woff2")}@font-face{src:url(/assets/fonts/B.woff2)}.x{background:url(data:image/png;base64,AA)}.y{background:url(//cdn.example/z.png)}';
  assert.deepEqual(cssAssetUrls(css), ['/assets/fonts/A.woff2', '/assets/fonts/B.woff2']);
});

/** Run a generated worker against fake browser objects and collect what it does. */
function load(source, { keys = [], tabs = [] } = {}) {
  const handlers = {};
  const log = { added: [], deleted: [], put: 0, skipped: 0, unregistered: 0 };
  const cache = { addAll: async requests => { log.added.push(...requests.map(r => r.url)); }, match: async () => undefined, put: () => { log.put++; } };
  const self = {
    location: { origin: 'https://app.test' },
    addEventListener: (type, fn) => { handlers[type] = fn; },
    skipWaiting: async () => { log.skipped++; },
    registration: { unregister: async () => { log.unregistered++; } },
    clients: { claim: async () => {}, matchAll: async () => tabs },
  };
  class Request { constructor(url) { this.url = url; } }
  class Channel {
    constructor() { this.port1 = {}; this.port2 = { postMessage: data => this.port1.onmessage({ data }) }; }
  }
  const caches = { open: async () => cache, keys: async () => keys, delete: async key => { log.deleted.push(key); }, match: async () => undefined };
  vm.runInNewContext(source, { self, caches, Request, MessageChannel: Channel, URL, Set, Promise, setTimeout, clearTimeout, fetch: async () => ({ status: 200 }) });
  const run = async (type, event = {}) => {
    let done;
    handlers[type]?.({ waitUntil: p => { done = p; }, ...event });
    await done;
  };
  const intercepts = (url, { method = 'GET', mode = 'cors' } = {}) => {
    let taken = false;
    handlers.fetch({ request: { url, method, mode }, respondWith: p => { taken = true; Promise.resolve(p).catch(() => {}); } });
    return taken;
  };
  return { log, run, intercepts };
}

const worker = () => renderWorker('v2', ['/assets/index-a.js', '/index.html', '/mark.svg']);

test('install precaches and waits: no skipWaiting until asked', async () => {
  const sw = load(worker());
  await sw.run('install');
  assert.deepEqual(sw.log.added, ['/assets/index-a.js', '/index.html', '/mark.svg']);
  assert.equal(sw.log.skipped, 0);
});

test('only shell files and app navigations are answered; API, other origins and writes stay on the network', () => {
  const sw = load(worker());
  assert.equal(sw.intercepts('https://app.test/assets/index-a.js'), true);
  assert.equal(sw.intercepts('https://app.test/?auth=callback', { mode: 'navigate' }), true);
  for (const url of ['https://app.test/api/send-quote', 'https://ep.apirest.neon.tech/rest/v1/quotes', 'https://ep.neonauth.neon.tech/get-session',
    'https://storage.example/o.pdf?X-Amz-Signature=1', 'https://app.test/sw-flag.json', 'https://app.test/data.json']) assert.equal(sw.intercepts(url), false, url);
  assert.equal(sw.intercepts('https://app.test/c/token', { mode: 'navigate' }), false);
  assert.equal(sw.intercepts('https://app.test/assets/index-a.js', { method: 'POST' }), false);
  assert.doesNotMatch(worker(), /\.put\(|\.add\(/, 'no runtime caching at all');
});

test('activation is refused while any app tab is busy or silent', async () => {
  const tab = busy => ({ url: 'https://app.test/#/preventivi', postMessage: (_message, [port]) => port.postMessage({ busy }) });
  for (const [tabs, ok] of [[[tab(false), tab(false)], true], [[tab(false), tab(true)], false]]) {
    const sw = load(worker(), { tabs });
    let answer;
    await sw.run('message', { data: { type: 'myllo:activate' }, ports: [{ postMessage: data => { answer = data; } }] });
    assert.equal(answer.ok, ok);
    assert.equal(sw.log.skipped, ok ? 1 : 0);
  }
});

test('activate keeps the previous build and removes older ones', async () => {
  const sw = load(worker(), { keys: ['myllo-shell-v0', 'other', 'myllo-shell-v1', 'myllo-shell-v2'] });
  await sw.run('activate');
  assert.deepEqual(sw.log.deleted, ['myllo-shell-v0']);
});

test('kill worker clears Myllo caches and unregisters', async () => {
  const sw = load(renderKillWorker(), { keys: ['myllo-shell-v1', 'other'] });
  await sw.run('install');
  await sw.run('activate');
  assert.deepEqual(sw.log.deleted, ['myllo-shell-v1']);
  assert.equal(sw.log.unregistered, 1);
  assert.equal(sw.log.skipped, 1);
});

test('the native shell is detected from Capacitor, not from a mobile user agent', () => {
  assert.equal(isNativeShell({ location: { protocol: 'https:' } }), false);
  assert.equal(isNativeShell({ Capacitor: { isNativePlatform: () => true } }), true);
  assert.equal(isNativeShell({ Capacitor: { getPlatform: () => 'web' } }), false);
  assert.equal(isNativeShell({ location: { protocol: 'capacitor:' } }), true);
  assert.equal(isIos({ userAgent: 'iPhone' }), true);
  assert.equal(isIos({ userAgent: 'Macintosh', platform: 'MacIntel', maxTouchPoints: 5 }), true);
  assert.equal(isIos({ userAgent: 'Android' }), false);
});

test('sw.js is revalidated and the kill flag is never stored', () => {
  const { headers } = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  const header = source => headers.find(rule => rule.source === source)?.headers.find(h => h.key === 'Cache-Control')?.value;
  assert.equal(header('/sw.js'), 'no-cache');
  assert.equal(header('/sw-flag.json'), 'no-store');
});
