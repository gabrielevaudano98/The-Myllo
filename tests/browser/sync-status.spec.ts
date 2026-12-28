import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';

const scope = 'synthetic-sync-status';
const fixtureUrl = '/tests/visual/offline-recovery.html';

async function installSyntheticSession(context: BrowserContext) {
  // Synthetic auth only. Never allow real REST, auth, mail or translation
  // requests. Local Vite assets and the two explicit fixture endpoints below
  // are the sole exceptions to the deny-by-default rule.
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
    if (url.hostname === '127.0.0.1' && url.port === '4179' && !url.pathname.startsWith('/api/')) return route.continue();
    if (url.hostname === 'auth.example.invalid') {
      const headers = {
        'Access-Control-Allow-Origin': 'http://127.0.0.1:4179',
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Allow-Headers': '*',
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
      };
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (route.request().method() === 'GET' && /\/get-session\/?$/.test(url.pathname)) {
        return route.fulfill({ status: 200, headers, json: {
          user: { id: scope, name: 'Synthetic account', email: 'sync@example.invalid', emailVerified: true, createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z' },
          session: { id: 'synthetic-session', userId: scope, token: 'synthetic-token', expiresAt: '2099-01-01T00:00:00.000Z', createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z' },
        } });
      }
    }
    return route.abort();
  });
  await context.addInitScript(() => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false }));
}

declare global {
  interface Window {
    syncStatusProbe: { online: boolean; failRead: boolean; readAttempts: number; locksAvailable: boolean; liveMutations: number; liveNode?: Element };
  }
}

async function installQueueReadProbe(page: Page) {
  await page.addInitScript(() => {
    const locks = navigator.locks;
    const probe = { online: false, failRead: true, readAttempts: 0, locksAvailable: true, liveMutations: 0 };
    window.syncStatusProbe = probe;
    // Set online state after the context's initial offline override. This does
    // not fire a synthetic reconnect event: #104's test isolates the Header's
    // queue observation/recovery from #105's app-level resume listener.
    const online = () => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => probe.online });
    online();
    document.addEventListener('DOMContentLoaded', online, { once: true });
    Object.defineProperty(navigator, 'locks', { configurable: true, get: () => probe.locksAvailable ? locks : undefined });
    const original = IDBObjectStore.prototype.openCursor;
    IDBObjectStore.prototype.openCursor = function(...args) {
      if (this.name === 'queue' && this.transaction.mode === 'readonly') {
        probe.readAttempts++;
        if (probe.failRead) throw new DOMException('Synthetic queue read failure', 'UnknownError');
      }
      return original.apply(this, args);
    };
  });
}

// Every sync state is one header icon; actions live in the panel it opens.
async function openPanel(strip: Locator) {
  const trigger = strip.locator('.workspace-sync-trigger');
  if ((await trigger.getAttribute('aria-expanded')) !== 'true') await trigger.click();
}

async function dispatchQueueChange(page: Page) {
  await page.evaluate(() => window.dispatchEvent(new Event('myllo:queue')));
}

test('queue status distinguishes unreadable, waiting, replay error and confirmed empty outbox', async ({ context, page }) => {
  await installSyntheticSession(context);
  const seed = await context.newPage();
  await seed.goto(fixtureUrl);
  await seed.waitForFunction(() => !!window.offlineRecovery);
  await seed.evaluate(scope => window.offlineRecovery.seed(scope), scope);
  expect((await seed.evaluate(scope => window.offlineRecovery.snapshot(scope), scope)).queue).toHaveLength(2);
  await seed.close();
  await installQueueReadProbe(page);
  await page.goto('/');
  await expect(page.getByText('Cliente sintetico archivio', { exact: true })).toBeVisible();

  const strip = page.locator('.workspace-sync');
  const live = strip.getByRole('status');
  await expect(strip).toHaveAttribute('data-sync-state', 'read-error');
  await expect(live).toHaveText('Impossibile leggere la coda locale.');
  await expect(strip).toContainText('Nessuna verifica ancora.');
  await expect(strip.getByText('Sincronizzato')).toHaveCount(0);
  await expect(strip).not.toContainText('dati aggiornati');
  await page.screenshot({ path: test.info().outputPath('queue-read-error.png') });

  // The live region is mounted once. Repeating the same failed reading must
  // not replace it or mutate its label (which would result in repeat announces).
  await live.evaluate(node => {
    const probe = window.syncStatusProbe;
    probe.liveNode = node;
    new MutationObserver(records => { probe.liveMutations += records.length; }).observe(node, { childList: true, characterData: true, subtree: true });
  });
  const previousReadAttempts = await page.evaluate(() => window.syncStatusProbe.readAttempts);
  await dispatchQueueChange(page);
  await dispatchQueueChange(page);
  await expect.poll(() => page.evaluate(() => window.syncStatusProbe.readAttempts)).toBeGreaterThan(previousReadAttempts);
  await expect(live).toHaveText('Impossibile leggere la coda locale.');
  expect(await page.evaluate(() => window.syncStatusProbe.liveMutations)).toBe(0);

  // IDB recovery while offline uses the retry button without reloading the app.
  await page.evaluate(() => { window.syncStatusProbe.failRead = false; });
  await openPanel(strip);
  await strip.getByRole('button', { name: 'Riprova verifica' }).click();
  await expect(strip).toHaveAttribute('data-sync-state', 'offline');
  await expect(live).toContainText('2 modifiche da sincronizzare.');
  // The retry reads the queue twice (before and after the replay attempt): take the time once it has settled.
  let lastCertain: string | null = null;
  await expect.poll(async () => {
    const previous = lastCertain;
    lastCertain = await strip.locator('time').getAttribute('datetime');
    return !!lastCertain && lastCertain === previous;
  }, { intervals: [300] }).toBe(true);
  expect(await live.evaluate(node => node === window.syncStatusProbe.liveNode)).toBe(true);

  // A subsequent failure must retain the timestamp of the last certain local
  // read instead of converting the missing count to zero or updating the time.
  await page.evaluate(() => { window.syncStatusProbe.failRead = true; });
  await dispatchQueueChange(page);
  await expect(strip).toHaveAttribute('data-sync-state', 'read-error');
  await expect(strip.locator('time')).toHaveAttribute('datetime', lastCertain!);
  await expect(live).toHaveText('Impossibile leggere la coda locale.');

  await page.evaluate(() => { window.syncStatusProbe.failRead = false; window.syncStatusProbe.online = true; });
  await dispatchQueueChange(page);
  await expect(strip).toHaveAttribute('data-sync-state', 'pending');
  await expect(live).toHaveText('2 modifiche da sincronizzare.');
  await page.screenshot({ path: test.info().outputPath('queue-waiting.png') });

  // Fail closed on a browser without the lock primitive. No network upload is
  // attempted and the actual replay state becomes an explicit recoverable error.
  await page.evaluate(() => { window.syncStatusProbe.locksAvailable = false; });
  await openPanel(strip);
  await strip.getByRole('button', { name: 'Sincronizza ora' }).click();
  await expect(strip).toHaveAttribute('data-sync-state', 'sync-error');
  await expect(live).toContainText('Non è possibile coordinare la sincronizzazione');
  await openPanel(strip);
  await expect(strip.getByRole('button', { name: 'Riprova sincronizzazione' })).toBeVisible();

  // Simulate acknowledgements of both synthetic entries (no production writes).
  // The retry must perform a fresh read and resolve the engine error before the
  // neutral, truthful local-empty state can be shown.
  await page.evaluate(async scope => {
    const fixturePath = '/tests/visual/offline-recovery.tsx';
    const { offlineRecovery } = await import(/* @vite-ignore */ fixturePath);
    const entries = await offlineRecovery.offline.peekQueue(scope);
    for (const entry of entries) await offlineRecovery.offline.clearQueueItem(entry.key, scope);
    window.syncStatusProbe.locksAvailable = true;
  }, scope);
  await openPanel(strip);
  await strip.getByRole('button', { name: 'Riprova sincronizzazione' }).click();
  await expect(strip).toHaveAttribute('data-sync-state', 'confirmed');
  await expect(live).toHaveText('Sincronizzato');
  await openPanel(strip);
  await expect(strip.locator('time')).toBeVisible();
  expect(await live.evaluate(node => node === window.syncStatusProbe.liveNode)).toBe(true);
  await expect(strip).not.toContainText('dati aggiornati');
  await expect(page.getByText('Cliente sintetico archivio', { exact: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('queue-confirmed-empty.png') });
  // The open panel shows the outcome of the retry; once closed, nothing is left
  // in the header while all is well. The live region stays mounted.
  await expect(strip.locator('.workspace-sync-panel')).toContainText('Ultima sincronizzazione riuscita');
  await page.keyboard.press('Escape');
  await expect(strip.locator('.workspace-sync-trigger')).toHaveCount(0);
  await expect(strip.locator('.workspace-sync-panel')).toHaveCount(0);
  await expect(live).toHaveText('Sincronizzato');
  expect(await live.evaluate(node => node === window.syncStatusProbe.liveNode)).toBe(true);

  // A new problem brings the icon back.
  await page.evaluate(() => { window.syncStatusProbe.failRead = true; });
  await dispatchQueueChange(page);
  await expect(strip.locator('.workspace-sync-trigger')).toBeVisible();
});

test('waiting edits stay out of the header until they are stuck', async ({ context, page }) => {
  await installSyntheticSession(context);
  const seed = await context.newPage();
  await seed.goto(fixtureUrl);
  await seed.waitForFunction(() => !!window.offlineRecovery);
  await seed.evaluate(scope => window.offlineRecovery.seed(scope), scope);
  await seed.close();
  await page.clock.install();
  await installQueueReadProbe(page);
  await page.addInitScript(() => { window.syncStatusProbe.failRead = false; });
  await page.goto('/');
  const strip = page.locator('.workspace-sync');
  const trigger = strip.locator('.workspace-sync-trigger');
  await expect(strip).toHaveAttribute('data-sync-state', 'offline');
  await expect(trigger).toBeVisible();
  await page.evaluate(() => { window.syncStatusProbe.online = true; });
  await dispatchQueueChange(page);
  await expect(strip).toHaveAttribute('data-sync-state', 'pending');
  await expect(trigger).toHaveCount(0);
  await page.clock.runFor(121_000);
  await expect(strip).toHaveAttribute('data-sync-state', 'pending');
  await expect(trigger).toBeVisible();
  await trigger.click();
  await expect(strip.getByRole('button', { name: 'Sincronizza ora' })).toBeVisible();
});

test('#101 a newer-format outbox entry is kept and asks for an app update instead of being dropped', async ({ context, page }) => {
  await installSyntheticSession(context);
  const seed = await context.newPage();
  await seed.goto(fixtureUrl);
  await seed.waitForFunction(() => !!window.offlineRecovery);
  await seed.evaluate(async scope => {
    await window.offlineRecovery.seed(scope);
    // Written by a hypothetical newer build: unknown type and format revision.
    await window.offlineRecovery.offline.enqueueOperation({ v: 2, type: 'renameClient', payload: { client: { id: 'synthetic-future' } }, keys: ['client:synthetic-future'] }, scope);
  }, scope);
  await seed.close();
  await installQueueReadProbe(page);
  await page.addInitScript(() => { window.syncStatusProbe.failRead = false; });
  await page.goto('/');
  await expect(page.getByText('Cliente sintetico archivio', { exact: true })).toBeVisible();
  const strip = page.locator('.workspace-sync');
  await expect(strip).toHaveAttribute('data-sync-state', 'unsupported');
  await expect(strip.getByRole('status')).toHaveText(/Una modifica richiede una versione più recente di Myllo ed è conservata sul dispositivo/);
  await expect(strip).not.toContainText('Sincronizzato');
  await openPanel(strip);
  await strip.getByRole('button', { name: 'Aggiorna l’app', exact: true }).click();
  await expect(page.getByText('Cliente sintetico archivio', { exact: true })).toBeVisible();
  await expect(strip).toHaveAttribute('data-sync-state', 'unsupported');
  const queue = await page.evaluate(async scope => {
    const fixturePath = '/tests/visual/offline-recovery.tsx';
    const { offlineRecovery } = await import(/* @vite-ignore */ fixturePath);
    return (await offlineRecovery.offline.peekQueue(scope)).map((entry: { value: { type: string; v?: number } }) => [entry.value.type, entry.value.v ?? 1]);
  }, scope);
  expect(queue).toHaveLength(3);
  expect(queue.at(-1)).toEqual(['renameClient', 2]);
});

test('#29 a durable server wait is actionable without offering an early retry', async ({ context, page }) => {
  await installSyntheticSession(context);
  const deadline = Date.now() + 60 * 60_000;
  let writes = 0;
  await context.route('https://data.example.invalid/**', async route => {
    const request = route.request();
    const headers = {
      'Access-Control-Allow-Origin': 'http://127.0.0.1:4179',
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': request.headers()['access-control-request-headers'] ?? 'authorization,content-type,prefer,x-client-info,x-neon-client-info,accept,accept-profile,content-profile',
      'Access-Control-Allow-Methods': 'GET, PATCH, OPTIONS',
    };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    // Schema before migration 0004 (#55): there are no workspaces.
    if (new URL(request.url()).pathname.endsWith('/workspace_members')) return route.fulfill({ status: 404, headers, json: { code: 'PGRST205' } });
    if (request.method() === 'PATCH' && new URL(request.url()).pathname.endsWith('/clients')) {
      writes++;
      return route.fulfill({ status: 200, headers, json: { id: 'fixture-customer' } });
    }
    return route.abort();
  });
  const seed = await context.newPage();
  await seed.goto(fixtureUrl);
  await seed.waitForFunction(() => !!window.offlineRecovery);
  await seed.evaluate(async ({ scope, deadline }) => {
    const { offline, customer } = window.offlineRecovery;
    await window.offlineRecovery.seed(scope);
    for (const entry of await offline.peekQueue(scope)) await offline.clearQueueItem(entry.key, scope);
    const held = { v: 1, type: 'updateClient', keys: [`client:${customer.id}`], payload: { client: customer }, retryAfterAt: deadline, nextAttemptAt: deadline };
    await offline.enqueueOperation(held, scope);
  }, { scope, deadline });
  await seed.close();
  await page.clock.install();
  await installQueueReadProbe(page);
  await page.addInitScript(() => { window.syncStatusProbe.failRead = false; });
  await page.goto('/');
  await expect(page.getByText('Cliente sintetico archivio', { exact: true })).toBeVisible();
  await page.evaluate(() => { window.syncStatusProbe.online = true; });
  await dispatchQueueChange(page);
  const strip = page.locator('.workspace-sync');
  await expect(strip).toHaveAttribute('data-sync-state', 'pending');
  await expect(strip.getByRole('status')).toContainText('Il server chiede di attendere. Nuovo tentativo non prima del');
  await expect(strip.getByRole('status')).toContainText('Le modifiche restano sul dispositivo.');
  await expect(strip.locator('.workspace-sync-trigger')).toBeVisible();
  await expect(strip.locator('.workspace-sync-panel button')).toHaveCount(0);
  expect(await strip.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('queue-server-wait.png') });
  // The only tab that wrote the wait was closed. This remaining tab must wake
  // itself at the stored deadline, without a click or an online event.
  await page.clock.pauseAt(new Date(deadline - 1000));
  expect(writes).toBe(0);
  await page.clock.runFor(1000);
  await expect.poll(() => writes).toBe(1);
  await expect(strip.getByRole('status')).toHaveText('Sincronizzato');
});
