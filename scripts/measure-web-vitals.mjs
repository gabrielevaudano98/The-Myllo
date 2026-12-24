// LCP and INP budgets (#58 C2). `npm run perf:vitals` builds the production bundle into a temporary folder,
// serves it locally with brotli and measures it in a phone-sized Chromium with 4x CPU slowdown and a
// throttled network, cold cache, median of PERF_RUNS loads. Auth and Data API are answered inside the test
// browser from the in-memory fake used by the repository tests: synthetic data, no external service.
// Set PLAYWRIGHT_CHROMIUM_EXECUTABLE to use a preinstalled Chromium. Results: perf-results/web-vitals.json.
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync } from 'node:zlib';
import { chromium } from '@playwright/test';
import { createFakeDataApi } from '../tests/helpers/fakeDataApi.mjs';

const BUDGETS = { lcpMs: 2500, inpMs: 200 };
// Chrome DevTools presets; `fast3g` is the one the budgets are judged against.
const NETWORKS = {
  fast3g: { latency: 562.5, down: 1.44e6 / 8, up: 675e3 / 8 },
  slow4g: { latency: 150, down: 1.6e6 / 8, up: 750e3 / 8 },
};
const RUNS = Number(process.env.PERF_RUNS) || 5;
const root = fileURLToPath(new URL('..', import.meta.url));

// ---- production build and a static server with the /c rewrite of vercel.json ----
const dist = mkdtempSync(join(tmpdir(), 'myllo-vitals-'));
execFileSync('npx', ['vite', 'build', '--manifest', '--outDir', dist, '--emptyOutDir', '--logLevel', 'error'], {
  cwd: root, stdio: 'inherit',
  env: { ...process.env, VITE_NEON_AUTH_URL: 'https://auth.example.invalid', VITE_NEON_DATA_API_URL: 'https://data.example.invalid/rest/v1' },
});
// The service worker of `npm run build`: only the everyday reopen below lets it run.
execFileSync('node', ['scripts/build-sw.mjs', dist], { cwd: root, stdio: 'ignore' });
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const compressed = new Map();
const server = createServer((req, res) => {
  let path = normalize(new URL(req.url, 'http://localhost').pathname);
  if (path === '/') path = '/index.html';
  if (path === '/c' || path.startsWith('/c/')) path = '/client.html';
  const file = join(dist, path);
  try { if (!statSync(file).isFile()) throw new Error(); } catch { res.writeHead(404).end(); return; }
  const type = TYPES[extname(file)] ?? 'application/octet-stream';
  const text = /text|json|svg|javascript|manifest|ttf/.test(type);
  if (!compressed.has(file)) compressed.set(file, text ? brotliCompressSync(readFileSync(file)) : readFileSync(file));
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache', ...(text ? { 'Content-Encoding': 'br' } : {}) }).end(compressed.get(file));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;

// ---- synthetic account: one company, 20 customers, one two-room quote each ----
const USER = { id: 'vitals-user', email: 'vitals@example.invalid', name: 'Vitals', emailVerified: true, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' };
const WS = `ws_${USER.id}`;
const JWT = [{ alg: 'EdDSA' }, { sub: USER.id, iat: 1700000000, exp: 4102444800 }].map(p => Buffer.from(JSON.stringify(p)).toString('base64url')).join('.') + '.c2ln';
const room = (id, name) => ({ id, name, surfaceType: 'PARETI', priceMode: 'unified', paintType: 'Idropittura', paintCostPerSqm: 10,
  areaWalls: 40, areaCeiling: 0, totalArea: 40, dimensions: { length: 4, width: 6, height: 2 },
  extras: [{ id: `${id}-p`, name: 'Tinteggiatura', kind: 'painting', price: 10, type: 'per_sqm' }] });
const owned = { user_id: USER.id, workspace_id: WS, deleted_at: null, revision: 1 };
const clients = Array.from({ length: 20 }, (_, i) => ({ ...owned, id: `c${i}`, name: `Cliente Prova ${i}`, address: 'Via Prova 1', city: 'Torino', zip: '10100',
  province: 'TO', tax_id: '', email: '', phone: '', pdf_language: 'it', created_at: `2026-12-${String(i + 1).padStart(2, '0')}T09:00:00.000Z` }));
const quotes = clients.map((client, i) => {
  const data = { id: `q${i}`, schemaVersion: 1, type: 'INTERNI', subject: `Tinteggiatura ${i}`, date: '14/12/2026', createdAt: client.created_at,
    discount: 0, totalCost: 800, rooms: [room(`r${i}a`, 'Soggiorno'), room(`r${i}b`, 'Camera')], customModules: [] };
  // Columns that migration 0010 generates from quote_data.
  return { ...owned, id: data.id, client_id: client.id, quote_data: data, quote_number: i + 1, created_at: client.created_at, updated_at: client.created_at,
    subject: data.subject, quote_date: data.date, doc_created_at: data.createdAt, quote_type: data.type, schema_version: 1, gross_cents: 80000, net_cents: 80000, deleted_with_client: false };
});
const seed = { clients, quotes, company_settings: [{ ...owned, settings: { name: 'Ditta Prova', city: 'Torino', phone: '+39 011 000000' } }],
  workspace_members: [{ workspace_id: WS, user_id: USER.id, role: 'owner' }] };
const publicQuote = {
  status: 'ok', lang: 'it', company: { name: 'Ditta Prova', address: 'Via Prova 1', city: 'Torino', phone: '+39 011 000000', disclaimer: 'Pagamento a 30 giorni.' },
  client: { name: 'Cliente Prova' },
  quote: { type: 'INTERNI', date: '01/12/2026', subject: 'Tinteggiatura', discount: 0, rooms: Array.from({ length: 6 }, (_, i) => room(`p${i}`, `Stanza ${i + 1}`)), pricing: { vat: { mode: 'rate', ratePct: 10 } } },
  revision: { no: 1, printedRef: '45', sentAt: '2026-12-01T10:00:00Z', validUntil: '2027-01-15' },
  totals: {}, state: { status: 'sent', at: null }, response: null, expiresAt: '2027-01-15T23:00:00Z',
};

/** Minimal PostgREST over the fake: the filters the app sends on these screens. */
async function dataReply(db, request) {
  const url = new URL(request.url());
  const table = url.pathname.split('/').at(-1);
  if (url.pathname.includes('/rpc/')) return { status: 404, body: { code: 'PGRST202', message: 'function not found' } };
  if (request.method() !== 'GET') return { status: 200, body: [] };
  let rows = (await db.from(table)).data ?? [];
  for (const [column, expression] of url.searchParams) {
    if (['select', 'order', 'offset', 'limit'].includes(column)) continue;
    const [, operator, value] = /^(eq|is|in|not\.is)\.(.*)$/.exec(expression) ?? [];
    if (operator === 'eq') rows = rows.filter(row => String(row[column]) === value);
    else if (operator === 'is') rows = rows.filter(row => (row[column] ?? null) === null);
    else if (operator === 'not.is') rows = rows.filter(row => (row[column] ?? null) !== null);
    else if (operator === 'in') { const set = new Set(value.slice(1, -1).split(',').map(v => v.replaceAll('"', ''))); rows = rows.filter(row => set.has(String(row[column]))); }
  }
  const total = rows.length;
  const offset = Number(url.searchParams.get('offset') ?? 0);
  rows = rows.slice(offset, offset + Number(url.searchParams.get('limit') ?? 1000));
  const select = url.searchParams.get('select') ?? '*';
  if (select !== '*') rows = rows.map(row => Object.fromEntries(select.split(',').map(name => [name, row[name]])));
  const headers = { 'content-range': `${offset}-${offset + Math.max(rows.length - 1, 0)}/${total}` };
  if ((request.headers().accept ?? '').includes('vnd.pgrst.object')) {
    return rows.length === 1 ? { status: 200, body: rows[0], headers } : { status: 406, body: { code: 'PGRST116', message: 'no rows' } };
  }
  return { status: 200, body: rows, headers };
}

async function openPage(browser, network, signedIn, reuse = {}) {
  const context = reuse.context ?? await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'it-IT', serviceWorkers: reuse.serviceWorkers ?? 'block' });
  const page = await context.newPage();
  // A reopen in the same browser keeps the same account on the server side as well.
  const db = reuse.db ?? createFakeDataApi(seed, { migrated: true });
  // Answers made inside the browser skip the CDP network emulation: add one round trip by hand.
  const answer = async (route, { status = 200, body, headers = {} }) => {
    await new Promise(resolve => setTimeout(resolve, network.latency));
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body), headers: {
      'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true', 'access-control-expose-headers': 'set-auth-jwt, content-range', ...headers } });
  };
  await page.route('https://auth.example.invalid/**', route => answer(route, signedIn
    ? { headers: { 'set-auth-jwt': JWT }, body: { user: USER, session: { id: 's', userId: USER.id, token: 'synthetic', expiresAt: '2099-01-01T00:00:00Z', createdAt: USER.createdAt, updatedAt: USER.updatedAt } } }
    : { body: null }));
  await page.route('https://data.example.invalid/**', async route => answer(route, await dataReply(db, route.request())));
  await page.route('**/api/public-quote', route => answer(route, { body: route.request().method() === 'GET' ? publicQuote : { status: 'ok' } }));
  await page.addInitScript(() => {
    const vitals = window.__vitals = { lcp: 0, events: [] };
    new PerformanceObserver(list => { vitals.lcp = list.getEntries().at(-1).startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver(list => { for (const e of list.getEntries()) if (e.interactionId) vitals.events.push(e.duration); }).observe({ type: 'event', buffered: true, durationThreshold: 16 });
  });
  if (reuse.throttle === false) return { context, page, db };
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: network.latency, downloadThroughput: network.down, uploadThroughput: network.up });
  return { context, page, db };
}

const lcp = async page => { await page.waitForTimeout(1500); return page.evaluate(() => window.__vitals.lcp); };
/** Slowest event of one tap, as INP counts it. 0 = under the 16 ms floor of Event Timing. */
async function tap(page, target, shown) {
  await page.waitForTimeout(1000);
  await page.evaluate(() => { window.__vitals.events.length = 0; });
  await target.tap();
  await shown.waitFor();
  await page.waitForTimeout(500);
  return page.evaluate(() => Math.max(0, ...window.__vitals.events));
}

async function measure(browser, network) {
  const out = {};
  {
    const { context, page } = await openPage(browser, network, false);
    await page.goto(`${origin}/`);
    await page.locator('input[type=email]').waitFor({ timeout: 60_000 });
    out.lcpLogin = await lcp(page);
    await context.close();
  }
  {
    const { context, page } = await openPage(browser, network, true);
    await page.goto(`${origin}/`);
    const resume = page.getByRole('button', { name: /^Riprendi preventivo/ });
    await resume.waitFor({ timeout: 60_000 });
    out.lcpHome = await lcp(page);
    const works = page.getByRole('navigation', { name: 'Fasi del preventivo' }).getByRole('button', { name: /^2 Lavori/ });
    out.inpOpenQuote = await tap(page, resume, works);
    const add = page.getByRole('button', { name: 'Aggiungi ambiente' });
    if (!await add.isVisible()) await works.tap();
    out.inpAddRoom = await tap(page, add, page.getByRole('heading', { name: 'Nuova stanza' }));
    await context.close();
  }
  {
    // Everyday reopen (#58 C2): a phone that already used Myllo, so the service worker holds the
    // app files and the archive and the verified identity are on the device. The first visit
    // (unthrottled, not measured) installs the worker and fills the archive; the reopen is measured.
    // Playwright's request routing turns off the HTTP cache, so only the worker can keep the files.
    const first = await openPage(browser, network, true, { serviceWorkers: 'allow', throttle: false });
    await first.page.goto(`${origin}/`);
    await first.page.getByRole('button', { name: /^Riprendi preventivo/ }).waitFor({ timeout: 60_000 });
    await first.page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
    await first.page.waitForTimeout(500);
    await first.page.close();
    const warm = await openPage(browser, network, true, { context: first.context, db: first.db });
    await warm.page.goto(`${origin}/`);
    await warm.page.getByRole('button', { name: /^Riprendi preventivo/ }).waitFor({ timeout: 60_000 });
    out.lcpHomeWarm = await lcp(warm.page);
    await first.context.close();
  }
  {
    const { context, page } = await openPage(browser, network, false);
    await page.goto(`${origin}/c/#${'A'.repeat(43)}`);
    await page.getByRole('heading', { level: 1, name: 'Preventivo n. 45' }).waitFor({ timeout: 60_000 });
    out.lcpClient = await lcp(page);
    // The customer page is read only since the first legal phase (no «Accetto» any more): LCP only.
    await context.close();
  }
  return out;
}

const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
const browser = await chromium.launch(executablePath ? { executablePath, args: ['--no-sandbox', '--disable-dev-shm-usage'] } : {});
const results = {};
try {
  for (const [name, network] of Object.entries(NETWORKS)) {
    const samples = [];
    for (let run = 0; run < RUNS; run++) samples.push(await measure(browser, network));
    results[name] = Object.fromEntries(Object.keys(samples[0]).map(key => {
      const values = samples.map(s => Math.round(s[key])).sort((a, b) => a - b);
      return [key, { median: values[Math.floor(values.length / 2)], min: values[0], max: values.at(-1) }];
    }));
    for (const [key, v] of Object.entries(results[name])) {
      const budget = key.startsWith('lcp') ? BUDGETS.lcpMs : BUDGETS.inpMs;
      console.log(`${name} ${key}: ${v.median} ms (${v.min}-${v.max}), budget ${budget}: ${v.median <= budget ? 'ok' : 'MISSED'}`);
    }
  }
} finally {
  await browser.close();
  server.close();
  rmSync(dist, { recursive: true, force: true });
}
mkdirSync(join(root, 'perf-results'), { recursive: true });
writeFileSync(join(root, 'perf-results/web-vitals.json'), JSON.stringify({ runs: RUNS, budgets: BUDGETS, networks: NETWORKS, results }, null, 2));
// The exit code reports a missed budget on the network the budgets are defined for.
process.exitCode = Object.entries(results.fast3g).some(([key, v]) => v.median > (key.startsWith('lcp') ? BUDGETS.lcpMs : BUDGETS.inpMs)) ? 1 : 0;
