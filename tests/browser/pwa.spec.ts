// The service worker exists only in a production build, so this spec builds one and serves it
// from a local server. The second server stands in for Neon Auth and the Data API (another
// origin). Nothing leaves the machine.
import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';

const scope = 'synthetic-pwa';
const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };

let dist = '';
let app: Server;
let backend: Server;
let appUrl = '';
let backendUrl = '';
// Switches flipped by the tests.
const server = { down: false, kill: false, release: '' };

const listen = (instance: Server) => new Promise<string>(resolve => instance.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${(instance.address() as AddressInfo).port}`)));

test.describe.configure({ mode: 'serial' });
test.skip(({ viewport }) => viewport?.width !== 1280, 'one build and one browser are enough');

test.beforeAll(async ({}, info) => {
  if (info.project.name !== 'desktop') return;
  test.setTimeout(180_000);
  backend = createServer((req, res) => {
    if (server.down) return req.socket.destroy();
    res.setHeader('Access-Control-Allow-Origin', appUrl);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Headers', req.headers['access-control-request-headers'] ?? '*');
    if (req.method === 'OPTIONS') return res.writeHead(204).end();
    res.setHeader('Content-Type', 'application/json');
    if (/\/get-session/.test(req.url ?? '')) return res.end(JSON.stringify({
      user: { id: scope, name: 'Synthetic account', email: 'pwa@example.invalid', emailVerified: true, createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z' },
      session: { id: 's', userId: scope, token: 't', expiresAt: '2099-01-01T00:00:00.000Z', createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z' },
    }));
    // Data API: unavailable, so the workspace comes from the local archive (an answered empty read
    // would replace the seeded rows) and a queued change stays queued.
    res.writeHead(503).end('{}');
  });
  backendUrl = await listen(backend);
  app = createServer((req, res) => {
    if (server.down) return req.socket.destroy();
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    res.setHeader('Cache-Control', 'no-cache');
    if (path.startsWith('/api/')) return res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"private":"synthetic"}');
    if (path === '/sw-flag.json') return res.writeHead(200, { 'Content-Type': types['.json'] }).end(JSON.stringify({ kill: server.kill }));
    const file = join(dist, path === '/' ? 'index.html' : path);
    if (!file.startsWith(dist) || !existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' });
    res.end(path === '/sw.js' ? `${readFileSync(file, 'utf8')}${server.release}` : readFileSync(file));
  });
  appUrl = await listen(app);
  dist = mkdtempSync(join(tmpdir(), 'myllo-pwa-'));
  const env = { ...process.env, VITE_NEON_AUTH_URL: `${backendUrl}/auth`, VITE_NEON_DATA_API_URL: `${backendUrl}/rest/v1` };
  execFileSync('npx', ['vite', 'build', '--manifest', '--outDir', dist, '--emptyOutDir'], { env, stdio: 'pipe' });
  execFileSync('node', ['scripts/build-sw.mjs', dist], { env, stdio: 'pipe' });
});

test.afterAll(() => {
  app?.close();
  backend?.close();
  if (dist) rmSync(dist, { recursive: true, force: true });
});

test.beforeEach(() => Object.assign(server, { down: false, kill: false, release: '' }));

/** One row in the local archive of the synthetic account (created by the app on first open). */
const seed = (page: Page, store: string, row: object) => page.evaluate(({ scope, store, row }) => new Promise<void>((resolve, reject) => {
  const open = indexedDB.open(`the_myllo_offline_${scope}`);
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const tx = open.result.transaction(store, 'readwrite');
    if (store === 'queue') tx.objectStore(store).add(row); else tx.objectStore(store).put(row);
    tx.oncomplete = () => { open.result.close(); resolve(); };
    tx.onabort = () => reject(tx.error);
  };
}), { scope, store, row });

// The workspace opens from the local archive, as in the other specs: the fake Data API holds none.
async function openControlled(page: Page) {
  await page.goto(appUrl);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect(page.getByRole('alert')).toContainText('aprire l’archivio');
  await seed(page, 'clients', { id: 'c-pwa', name: 'Cliente sintetico' });
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await expect(page.getByRole('navigation').first()).toBeVisible();
  // The first install claims the page too: there is no older build to warn about.
  await expect(page.locator('[data-pwa="outdated"]')).toHaveCount(0);
}

async function deploy(page: Page, release: string) {
  server.release = `\n// ${release}\n`;
  await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())!.update(); });
  await expect(page.locator('[data-pwa="update"]')).toBeVisible();
}

const cachedUrls = (page: Page) => page.evaluate(async () => {
  const urls: string[] = [];
  for (const name of await caches.keys()) for (const request of await (await caches.open(name)).keys()) urls.push(request.url);
  return urls;
});

const waiting = (page: Page) => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting);

test('the app reopens offline and nothing but the shell is cached', async ({ page }) => {
  await openControlled(page);
  await page.evaluate(async backendUrl => {
    await fetch('/api/send-quote');
    await fetch(`${backendUrl}/rest/v1/quotes`, { credentials: 'include' });
    await fetch(`${backendUrl}/auth/get-session`, { credentials: 'include' });
    await fetch('/sw-flag.json');
  }, backendUrl);
  const urls = await cachedUrls(page);
  expect(urls.length).toBeGreaterThan(5);
  for (const url of urls) {
    expect(url.startsWith(appUrl), url).toBe(true);
    expect(new URL(url).pathname).toMatch(/^\/(index\.html|mark\.svg|assets\/[^?]+)$/);
  }
  server.down = true;
  await page.reload();
  // The shell and the entry chunk come from the cache. The session cannot be verified without
  // a network: the app says so, and the last verified identity still opens its local archive.
  await expect(page.locator('.session-banner')).toContainText('Non riesco a verificare la sessione');
  await expect(page.getByRole('navigation').first()).toBeVisible();
  await expect(page.getByText('Cliente sintetico').first()).toBeVisible();
  // Every lazy chunk is available offline too.
  const chunks = (await cachedUrls(page)).filter(url => url.endsWith('.js'));
  expect(await page.evaluate(urls => Promise.all(urls.map(url => fetch(url).then(response => response.status))), chunks)).toEqual(chunks.map(() => 200));
  expect(chunks.some(url => /QuoteEditor|pdfService/.test(url))).toBe(true);
  // Another identity (or none verified on this device) never opens an archive offline.
  await page.evaluate(() => localStorage.setItem('myllo.verifiedIdentity', 'someone-else'));
  await page.reload();
  await expect(page.locator('.session-banner')).toContainText('Non riesco a verificare la sessione');
  await expect(page.getByRole('navigation')).toHaveCount(0);
  server.down = false;
  await page.getByRole('button', { name: 'Riprova' }).click();
  await expect(page.getByRole('navigation').first()).toBeVisible();
});

test('an update waits while a form is unsaved, here or in another tab, then applies', async ({ context, page }) => {
  await openControlled(page);
  await page.goto(`${appUrl}/#/clienti/nuovo`);
  const name = page.locator('#workspace-main input').first();
  await name.fill('Cliente sintetico bozza');
  await deploy(page, 'release-2');
  const banner = page.locator('[data-pwa="update"]');
  await banner.getByRole('button', { name: 'Aggiorna' }).click();
  await expect(banner).toContainText('Salva o chiudi il lavoro in corso');
  await expect(name).toHaveValue('Cliente sintetico bozza');
  expect(await waiting(page)).toBe(true);

  const second = await context.newPage();
  await second.goto(appUrl);
  await expect(second.locator('[data-pwa="update"]')).toBeVisible();
  await second.locator('[data-pwa="update"]').getByRole('button', { name: 'Aggiorna' }).click();
  await expect(second.locator('[data-pwa="update"]')).toContainText('un’altra scheda');
  expect(await waiting(second)).toBe(true);

  await name.fill('');
  await Promise.all([second.waitForEvent('load'), second.locator('[data-pwa="update"]').getByRole('button', { name: 'Aggiorna' }).click()]);
  await expect.poll(() => waiting(second)).toBe(false);
  await expect(second.locator('[data-pwa="update"]')).toHaveCount(0);
  // The tab that did not ask is not reloaded.
  await expect(page).toHaveURL(/clienti\/nuovo/);
  // It says that it still runs the old build, and reloads only when nothing can be lost.
  const outdated = page.locator('[data-pwa="outdated"]');
  await expect(outdated).toContainText('versione vecchia');
  await name.fill('Altra bozza');
  await outdated.getByRole('button', { name: 'Ricarica' }).click();
  await expect(outdated).toContainText('Salva o chiudi il lavoro in corso');
  await expect(name).toHaveValue('Altra bozza');
  await name.fill('');
  await Promise.all([page.waitForEvent('load'), outdated.getByRole('button', { name: 'Ricarica' }).click()]);
  await expect(outdated).toHaveCount(0);
});

test('an update waits while the outbox has a pending change', async ({ page }) => {
  await openControlled(page);
  await seed(page, 'queue', { type: 'createClient', payload: { client: { id: 'c-queued', name: 'Sintetico in coda' } }, ts: Date.now() });
  await deploy(page, 'release-3');
  await page.locator('[data-pwa="update"]').getByRole('button', { name: 'Aggiorna' }).click();
  await expect(page.locator('[data-pwa="update"]')).toContainText('modifiche da sincronizzare');
  expect(await waiting(page)).toBe(true);
});

test('kill flag: the page unregisters the worker and empties the caches', async ({ page }) => {
  await openControlled(page);
  server.kill = true;
  await page.reload();
  await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
  await expect.poll(() => cachedUrls(page)).toEqual([]);
});

test('kill worker: a broken build is replaced without the page asking', async ({ page }) => {
  await openControlled(page);
  // @ts-expect-error plain script without type declarations
  const { renderKillWorker } = await import('../../scripts/build-sw.mjs');
  const file = join(dist, 'sw.js');
  const original = readFileSync(file, 'utf8');
  writeFileSync(file, renderKillWorker());
  try {
    await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())!.update(); });
    await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
    await expect.poll(() => cachedUrls(page)).toEqual([]);
  } finally {
    writeFileSync(file, original);
  }
});

test('install guide appears after the first quote and stays dismissed', async ({ page }) => {
  await openControlled(page);
  await expect(page.locator('[data-pwa="install"]')).toHaveCount(0);
  await seed(page, 'quotes', { id: 'q-pwa', client_id: 'c-pwa', quote_data: { id: 'q-pwa', type: 'Interni', date: '', rooms: [], discount: 0, totalCost: 0 } });
  await page.evaluate(() => window.dispatchEvent(new Event('myllo:queue')));
  await page.evaluate(() => {
    const event = new Event('beforeinstallprompt', { cancelable: true });
    Object.assign(event, { prompt: async () => {}, userChoice: Promise.resolve({ outcome: 'dismissed' }) });
    window.dispatchEvent(event);
  });
  const guide = page.locator('[data-pwa="install"]');
  await expect(guide).toBeVisible();
  await guide.getByRole('button', { name: 'Non ora' }).click();
  await expect(guide).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('myllo:install-guide-dismissed'))).toBe('1');
});
