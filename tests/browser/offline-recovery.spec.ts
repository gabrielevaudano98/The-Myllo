import { expect, test, type BrowserContext, type Page } from '@playwright/test';

const scope = 'synthetic-offline-recovery';
const dbName = `the_myllo_offline_${scope}`;
const fixtureUrl = '/tests/visual/offline-recovery.html';

async function installSyntheticSession(context: BrowserContext) {
  // Navigation and assets are local; fake session is only for mounting the real
  // workspace. No remote data, auth, mail or translation endpoint may be used.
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
          user: { id: scope, name: 'Synthetic account', email: 'offline@example.invalid', emailVerified: true, createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z' },
          session: { id: 'synthetic-session', userId: scope, token: 'synthetic-token', expiresAt: '2099-01-01T00:00:00.000Z', createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z' },
        } });
      }
    }
    return route.abort();
  });
  // Offline app behavior (without disconnecting the local Vite test server).
  await context.addInitScript(() => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false }));
}

async function seedArchive(context: BrowserContext) {
  const seed = await context.newPage();
  await seed.goto(fixtureUrl);
  await seed.waitForFunction(() => !!window.offlineRecovery);
  await seed.evaluate(scope => window.offlineRecovery.seed(scope), scope);
  const snapshot = await seed.evaluate(scope => window.offlineRecovery.snapshot(scope), scope);
  await seed.close();
  return snapshot;
}

async function installOpenProbe(page: Page, { transientFailure = false, upgrade = false } = {}) {
  // An isolated test override emulates the next DB schema version, without
  // changing the production DB_VERSION (now 2) or deleting existing object stores.
  await page.addInitScript(({ dbName, transientFailure, upgrade }) => {
    const original = indexedDB.open.bind(indexedDB);
    const probe = { opens: 0, connection: null as IDBDatabase | null, versionchange: false, writing: false, writeCompleted: false };
    Object.assign(window, { offlineProbe: probe });
    indexedDB.open = (name, version) => {
      if (name !== dbName) return original(name, version);
      probe.opens++;
      if (transientFailure && probe.opens === 1) {
        const request = { error: new DOMException('Synthetic transient failure', 'UnknownError'), onerror: null as ((ev: Event) => void) | null };
        queueMicrotask(() => request.onerror?.(new Event('error')));
        return request as unknown as IDBOpenDBRequest;
      }
      const request = original(name, upgrade ? 3 : version);
      request.addEventListener('success', () => {
        probe.connection = request.result;
        request.result.addEventListener('versionchange', () => { probe.versionchange = true; });
      });
      return request;
    };
  }, { dbName, transientFailure, upgrade });
}

declare global {
  interface Window {
    offlineProbe: { opens: number; connection: IDBDatabase | null; versionchange: boolean; writing: boolean; writeCompleted: boolean };
    blockedConnection?: IDBDatabase;
  }
}

async function snapshotFromWorkspace(page: Page) {
  return page.evaluate(async scope => {
    const fixturePath = '/tests/visual/offline-recovery.tsx';
    const { offlineRecovery } = await import(/* @vite-ignore */ fixturePath);
    return offlineRecovery.snapshot(scope);
  }, scope);
}

async function doubleRetry(page: Page) {
  await page.getByRole('button', { name: 'Riprova', exact: true }).evaluate(button => {
    // Two synchronous click events exercise double activation before the next
    // React render can remove the retry action.
    (button as HTMLButtonElement).click();
    (button as HTMLButtonElement).click();
  });
}

test('temporary IndexedDB open failure: double retry restores the existing archive and queue', async ({ context, page }) => {
  await installSyntheticSession(context);
  const before = await seedArchive(context);
  await installOpenProbe(page, { transientFailure: true });
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('Non è stato possibile aprire l’archivio');
  expect(await page.evaluate(() => window.offlineProbe.opens)).toBe(1);
  await doubleRetry(page);
  await expect(page.getByText('Cliente sintetico archivio', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.offlineProbe.opens)).toBe(2);
  expect(await snapshotFromWorkspace(page)).toEqual(before);
  await page.screenshot({ path: test.info().outputPath('archive-restored.png') });
});

test('blocked upgrade: close the other tab and retry, preserving drafts, image data and the outbox', async ({ context, page }) => {
  await installSyntheticSession(context);
  const before = await seedArchive(context);
  const blocker = await context.newPage();
  await blocker.goto(fixtureUrl);
  // Legacy client intentionally does not handle versionchange, like a tab
  // running code from before the recovery fix.
  await blocker.evaluate(dbName => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open(dbName, 2);
    request.onsuccess = () => { window.blockedConnection = request.result; resolve(); };
    request.onerror = () => reject(request.error);
  }), dbName);
  await installOpenProbe(page, { upgrade: true });
  await page.goto('/');
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('Chiudi le altre schede di Myllo e poi premi Riprova.');
  await page.screenshot({ path: test.info().outputPath('upgrade-blocked-action.png') });
  await blocker.close();
  await doubleRetry(page);
  await expect(page.getByText('Cliente sintetico archivio', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.offlineProbe.connection?.version)).toBe(3);
  expect(await snapshotFromWorkspace(page)).toEqual(before);
});

test('two tabs: versionchange releases a connection after an active write, preserving draft, photo and outbox after reopening', async ({ context, page }) => {
  await installSyntheticSession(context);
  const before = await seedArchive(context);
  await installOpenProbe(page);
  await page.goto('/');
  await expect(page.getByText('Cliente sintetico archivio', { exact: true })).toBeVisible();
  await page.evaluate(async scope => {
    const probe = window.offlineProbe;
    const db = probe.connection!;
    const original = db.transaction.bind(db);
    db.transaction = (stores, mode, options) => {
      const tx = original(stores, mode, options);
      if (mode === 'readwrite' && Array.isArray(stores) && stores.includes('quotes') && stores.includes('queue')) {
        // Force a real transaction overlap: hold this read/write transaction
        // open with read requests until the second tab asks for an upgrade.
        const keepalive = () => {
          const request = tx.objectStore('quotes').get('fixture-draft');
          request.onsuccess = () => {
            probe.writing = true;
            if (!probe.versionchange) keepalive();
          };
        };
        keepalive();
        tx.addEventListener('complete', () => { probe.writeCompleted = true; db.transaction = original; });
      }
      return tx;
    };
    const fixturePath = '/tests/visual/offline-recovery.tsx';
    const { offlineRecovery } = await import(/* @vite-ignore */ fixturePath);
    // Production mutation, not a raw write, so draft and outbox commit atomically.
    void offlineRecovery.offline.stageQuote(offlineRecovery.customer.id, { ...offlineRecovery.draft, subject: 'Bozza salvata durante aggiornamento' }, scope);
  }, scope);
  await page.waitForFunction(() => window.offlineProbe.writing && !window.offlineProbe.writeCompleted);
  const upgraded = await context.newPage();
  await installOpenProbe(upgraded, { upgrade: true });
  await upgraded.goto('/');
  await expect(upgraded.getByText('Cliente sintetico archivio', { exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.offlineProbe.versionchange && window.offlineProbe.writeCompleted)).toBe(true);
  expect(await upgraded.evaluate(() => window.offlineProbe.connection?.version)).toBe(3);
  await expect(page.getByText(/Un’altra scheda sta aggiornando l’archivio locale/)).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('old-tab-reload-notice.png') });
  const rejected = await page.evaluate(async scope => {
    const fixturePath = '/tests/visual/offline-recovery.tsx';
    const { offlineRecovery } = await import(/* @vite-ignore */ fixturePath);
    try {
      await offlineRecovery.offline.stageQuote(offlineRecovery.customer.id, { ...offlineRecovery.draft, subject: 'Must not be written' }, scope);
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  }, scope);
  expect(rejected).toBe('OFFLINE_DB_VERSION_CHANGED');
  const after = await snapshotFromWorkspace(upgraded);
  expect(after.clients[0].quotes[0].subject).toBe('Bozza salvata durante aggiornamento');
  expect(after.clients[0].quotes[0].rooms[0].referencePhotos).toEqual(before.clients[0].quotes[0].rooms[0].referencePhotos);
  expect(after.queue).toHaveLength(before.queue.length + 1);
  expect(after.queue.slice(0, before.queue.length)).toEqual(before.queue);
  expect(after.queue.at(-1).value.payload.quote.subject).toBe('Bozza salvata durante aggiornamento');
  await upgraded.reload();
  await expect(upgraded.getByText('Cliente sintetico archivio', { exact: true })).toBeVisible();
  expect(await snapshotFromWorkspace(upgraded)).toEqual(after);
});
