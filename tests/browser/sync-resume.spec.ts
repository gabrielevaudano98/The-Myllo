import { expect, test, type BrowserContext, type Page } from '@playwright/test';

const scope = 'synthetic-resume';
const customerId = 'fixture-customer';
const draftId = 'fixture-draft';
const customerName = 'Cliente sintetico archivio';
const fixtureUrl = '/tests/visual/offline-recovery.html';
const updatedSubject = 'Bozza modificata prima della sospensione';

interface SyntheticRow { id: string; user_id: string; [key: string]: unknown; }
interface SyntheticQuote extends SyntheticRow { client_id: string; quote_data: { subject?: string }; quote_number: number; }

const corsHeaders = (origin: string) => ({
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Credentials': 'true',
  'Access-Control-Allow-Headers': 'authorization,content-type,prefer,x-client-info,x-neon-client-info,accept,accept-profile,content-profile',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
});

async function installSyntheticEndpoints(context: BrowserContext) {
  const origin = new URL(test.info().project.use.baseURL!).origin;
  const headers = corsHeaders(origin);
  const state = {
    expired: false,
    accountGone: false,
    shortSessionCache: false,
    freshChecks: 0,
    archiveReads: 0,
    archiveGate: null as Promise<void> | null,
    staleArchivePage: null as Page | null,
    staleArchiveGate: null as Promise<void> | null,
    customerPosts: 0,
    customerUpdates: 0,
    quotePosts: 0,
    quoteUpdates: 0,
    customers: new Map<string, SyntheticRow>(),
    quotes: new Map<string, SyntheticQuote>(),
    rejectCustomer: null as string | null,
    writeOrder: [] as string[],
  };
  // The fake network flag allows normal local Vite assets and the synthetic
  // intercepts, even when simulating a suspended/offline device. No actual
  // auth, DB, email, or third-party endpoint can be contacted.
  await context.addInitScript(() => {
    window.syncResumeProbe = { online: false, visible: true, onlineEvents: 0 };
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => window.syncResumeProbe.online });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => window.syncResumeProbe.visible ? 'visible' : 'hidden' });
    window.addEventListener('online', () => { window.syncResumeProbe.onlineEvents++; });
  });
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue();
    const auth = url.hostname === 'auth.example.invalid';
    const data = url.hostname === 'data.example.invalid';
    if (!auth && !data) return route.abort();
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: {
      ...headers, 'Access-Control-Allow-Headers': request.headers()['access-control-request-headers'] || headers['Access-Control-Allow-Headers'],
    } });
    const respond = (json: unknown, status = 200) => route.fulfill({ status, headers, json });
    if (auth && method === 'GET' && /\/get-session\/?$/.test(url.pathname)) {
      if (url.searchParams.get('disableCookieCache') === 'true') {
        state.freshChecks++;
        if (state.expired) return respond(null);
      }
      if (state.accountGone) return respond(null);
      // A stale but apparently valid SDK session remains available after
      // server expiry. Only the fresh verification may authorize replay.
      const timestamp = '2025-01-01T00:00:00.000Z';
      const token = state.shortSessionCache
        ? `synthetic.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 1 })).toString('base64')}.synthetic`
        : 'synthetic-token';
      return respond({
        user: { id: scope, name: 'Synthetic account', email: 'resume@example.invalid', emailVerified: true, createdAt: timestamp, updatedAt: timestamp },
        session: { id: 'synthetic-session', userId: scope, token, expiresAt: '2099-01-01T00:00:00.000Z', createdAt: timestamp, updatedAt: timestamp },
      });
    }
    if (!data) return route.abort();
    // This endpoint emulates the production schema before migration 0003 (#30, #50):
    // the new columns do not exist, as PostgREST reports it.
    if (/\b(revision|deleted_at|deleted_with_client)\b/.test(decodeURIComponent(url.search))) return respond({ code: '42703', message: 'column does not exist' }, 400);
    const table = url.pathname.split('/').at(-1);
    // Migration 0004 (workspaces, #55) is not applied either.
    if (table === 'workspace_members') return respond({ code: 'PGRST205', message: 'table not found' }, 404);
    if (method === 'POST' && table === 'clients') {
      state.customerPosts++;
      const row = request.postDataJSON() as SyntheticRow;
      if (state.rejectCustomer === row.id) return respond({ code: '22P02', message: 'synthetic validation failure' }, 400);
      if (state.customers.has(row.id)) return respond({ code: '23505', message: 'duplicate synthetic customer' }, 409);
      state.customers.set(row.id, row);
      state.writeOrder.push(`client:${row.id}`);
      return respond(row, 201);
    }
    if (method === 'POST' && table === 'quotes') {
      state.quotePosts++;
      const row = { ...request.postDataJSON(), quote_number: 42, created_at: '2025-01-01T00:00:00.000Z' } as SyntheticQuote;
      if (state.quotes.has(row.id)) return respond({ code: '23505', message: 'duplicate synthetic quote' }, 409);
      if (!state.customers.has(row.client_id)) return respond({ code: '23503', message: 'missing synthetic customer' }, 409);
      state.quotes.set(row.id, row);
      state.writeOrder.push(`quote:${row.id}`);
      return respond({ id: row.id, quote_number: row.quote_number }, 201);
    }
    const id = url.searchParams.get('id')?.replace(/^eq\./, '');
    if (method === 'PATCH' && table === 'clients') {
      state.customerUpdates++;
      const row = id ? state.customers.get(id) : undefined;
      if (!row) return respond({ code: 'PGRST116', message: 'missing synthetic customer' }, 406);
      Object.assign(row, request.postDataJSON());
      return respond(row);
    }
    if (method === 'PATCH' && table === 'quotes') {
      state.quoteUpdates++;
      const row = id ? state.quotes.get(id) : undefined;
      if (!row) return respond({ code: 'PGRST116', message: 'missing synthetic quote' }, 406);
      Object.assign(row, request.postDataJSON());
      return respond(row);
    }
    if (method === 'GET' && table === 'clients') {
      if (id) return respond(state.customers.get(id) || null);
      state.archiveReads++;
      if (state.staleArchiveGate && state.staleArchivePage === request.frame().page()) {
        const captured = structuredClone([...state.customers.values()]);
        await state.staleArchiveGate;
        return respond(captured);
      }
      if (state.archiveGate) await state.archiveGate;
      return respond([...state.customers.values()]);
    }
    if (method === 'GET' && table === 'quotes') {
      if (id) return respond(state.quotes.get(id) || null);
      return respond([...state.quotes.values()]);
    }
    if (method === 'GET' && table === 'company_settings') return respond({ settings: null });
    return route.abort();
  });
  return state;
}

declare global {
  interface Window { syncResumeProbe: { online: boolean; visible: boolean; onlineEvents: number }; }
}

async function seedArchive(context: BrowserContext) {
  const page = await context.newPage();
  await page.goto(fixtureUrl);
  await page.waitForFunction(() => !!window.offlineRecovery);
  await page.evaluate(scope => window.offlineRecovery.seed(scope), scope);
  await page.close();
}

async function localSnapshot(page: Page) {
  return page.evaluate(async scope => {
    const fixturePath = '/tests/visual/offline-recovery.tsx';
    const { offlineRecovery } = await import(/* @vite-ignore */ fixturePath);
    return offlineRecovery.snapshot(scope);
  }, scope);
}

async function openWorkspace(page: Page) {
  await page.goto('/');
  await expect(page.getByText(customerName, { exact: true })).toBeVisible();
}

/** The job title: shown as the heading, changed in «Dati del lavoro» (opened from the summary row, #134). */
const jobTitle = (page: Page) => page.locator('.quote-editor-title');
async function fillSubject(page: Page, value: string) {
  const field = page.getByRole('textbox', { name: 'Titolo del lavoro' });
  if (!await field.isVisible()) await page.getByRole('button', { name: 'Modifica i dati del lavoro' }).click();
  await field.fill(value);
}

async function openQuote(page: Page) {
  await page.getByText(customerName, { exact: true }).click();
  await page.getByText('Bozza non sincronizzata', { exact: true }).click();
  await expect(jobTitle(page)).toHaveText('Bozza non sincronizzata');
}

async function suspend(page: Page) {
  await page.evaluate(() => {
    window.syncResumeProbe.visible = false;
    document.dispatchEvent(new Event('visibilitychange'));
    // Network returns while hidden; there is no corresponding online event.
    window.syncResumeProbe.online = true;
  });
}

async function resume(page: Page) {
  await page.evaluate(() => {
    window.syncResumeProbe.visible = true;
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    window.dispatchEvent(new Event('focus'));
  });
}

test('wake without online event replays pending saves once and keeps the open editor and unconfirmed module intact', async ({ context, page }) => {
  const remote = await installSyntheticEndpoints(context);
  await seedArchive(context);
  await openWorkspace(page);
  await openQuote(page);
  await fillSubject(page, updatedSubject);
  await expect.poll(async () => (await localSnapshot(page)).queue.length).toBe(3);
  // #134: ready texts live in step 3 (Documento); the subject stays in the saved quote checked below.
  await page.getByRole('navigation', { name: 'Fasi del preventivo' }).getByRole('button', { name: /Documento/ }).click();
  await page.getByRole('button', { name: 'Scrivi un testo nuovo' }).click();
  const title = page.getByRole('textbox', { name: 'Titolo del testo' });
  await title.fill('Modulo ancora in modifica');
  await suspend(page);
  expect(remote.customerPosts).toBe(0);
  await resume(page);
  await expect.poll(async () => (await localSnapshot(page)).queue.length).toBe(0);
  await expect(title).toHaveValue('Modulo ancora in modifica');
  await expect(page.getByRole('button', { name: 'Conferma testo' })).toBeVisible();
  const saved = await localSnapshot(page);
  expect(saved.clients[0].quotes[0].subject).toBe(updatedSubject);
  expect(saved.clients[0].quotes[0].quoteNumber).toBe('42');
  // #74: the open editor shows the acknowledged server number.
  await expect(page.locator('.quote-editor-subject').filter({ hasText: 'Preventivo 42' })).toBeVisible();
  expect(saved.clients[0].quotes[0].rooms[0].referencePhotos).toHaveLength(1);
  expect(remote.quotes.get(draftId)?.quote_data.subject).toBe(updatedSubject);
  expect(remote.freshChecks).toBe(1);
  expect(remote.customerPosts).toBe(1);
  expect(remote.quotePosts).toBe(1);
  expect(remote.quoteUpdates).toBe(1);
  expect(remote.archiveReads).toBe(0);
  expect(await page.evaluate(() => window.syncResumeProbe.onlineEvents)).toBe(0);
  await page.screenshot({ path: test.info().outputPath('resumed-editor.png') });
});

test('#74 a quote numbered by another tab\u2019s replay shows the same number in the open editor and list', async ({ context, page }) => {
  const remote = await installSyntheticEndpoints(context);
  await seedArchive(context);
  await openWorkspace(page);
  await openQuote(page);
  await expect(page.locator('.quote-editor-subject').filter({ hasText: 'Preventivo #FIXTUR' })).toBeVisible();
  const other = await context.newPage();
  await openWorkspace(other);
  // Only the second tab comes back online and replays the creation.
  await suspend(other);
  await resume(other);
  await expect.poll(async () => (await localSnapshot(other)).queue.length).toBe(0);
  expect(remote.quotePosts).toBe(1);
  // The first tab never replayed, yet its editor adopts the number.
  await expect(page.locator('.quote-editor-subject').filter({ hasText: 'Preventivo 42' })).toBeVisible();
  expect(await page.evaluate(() => window.syncResumeProbe.online)).toBe(false);
  await fillSubject(page, 'Modifica dopo la numerazione');
  await expect.poll(async () => (await localSnapshot(page)).clients[0].quotes[0].subject).toBe('Modifica dopo la numerazione');
  expect((await localSnapshot(page)).clients[0].quotes[0].quoteNumber).toBe('42');
  await other.getByText(customerName, { exact: true }).click();
  // Only visible text: the hidden sync timestamp in the header reads "HH:42" at minute 42.
  await expect(other.getByText(/42/).filter({ visible: true }).first()).toBeVisible();
});

test('expired fresh session refuses replay and archive refresh, preserving the local queue', async ({ context, page }) => {
  const remote = await installSyntheticEndpoints(context);
  await seedArchive(context);
  await openWorkspace(page);
  const before = await localSnapshot(page);
  remote.expired = true;
  await suspend(page);
  await resume(page);
  await expect.poll(() => remote.freshChecks).toBe(1);
  await expect(page.locator('[data-sync-state]')).toHaveAttribute('data-sync-state', 'sync-error');
  expect(await localSnapshot(page)).toEqual(before);
  expect(remote.customerPosts).toBe(0);
  expect(remote.quotePosts).toBe(0);
  expect(remote.archiveReads).toBe(0);
  expect(await page.evaluate(() => window.syncResumeProbe.onlineEvents)).toBe(0);
});

test('simultaneous wake in two tabs sharing IndexedDB inserts each operation once and refreshes the archive', async ({ context, page }) => {
  const remote = await installSyntheticEndpoints(context);
  await seedArchive(context);
  await openWorkspace(page);
  const other = await context.newPage();
  await openWorkspace(other);
  await Promise.all([suspend(page), suspend(other)]);
  await Promise.all([resume(page), resume(other)]);
  await expect.poll(async () => (await localSnapshot(page)).queue.length).toBe(0);
  await expect.poll(() => remote.archiveReads).toBeGreaterThanOrEqual(1);
  await expect.poll(() => remote.freshChecks).toBeGreaterThanOrEqual(2);
  expect(remote.customerPosts).toBe(1);
  expect(remote.quotePosts).toBe(1);
  expect(remote.customers.has(customerId)).toBe(true);
  expect(remote.quotes.get(draftId)?.quote_number).toBe(42);
  for (const tab of [page, other]) {
    await expect(tab.getByText(customerName, { exact: true })).toBeVisible();
    expect((await localSnapshot(tab)).queue).toEqual([]);
    expect(await tab.evaluate(() => window.syncResumeProbe.onlineEvents)).toBe(0);
  }
});


test('empty outbox still checks identity and freshness; a refresh started before opening an editor cannot replace its draft', async ({ context, page }) => {
  const remote = await installSyntheticEndpoints(context);
  await seedArchive(context);
  await openWorkspace(page);
  // Hold the first archive response to make a synthetic server-side change
  // after replay has completed, but before the read returns to the workspace.
  let release!: () => void;
  remote.archiveGate = new Promise<void>(resolve => { release = resolve; });
  await suspend(page);
  await resume(page);
  await expect.poll(() => remote.archiveReads).toBe(1);
  remote.customers.get(customerId)!.name = 'Archivio remoto aggiornato';
  release();
  remote.archiveGate = null;
  await expect(page.getByText('Archivio remoto aggiornato', { exact: true })).toBeVisible();
  expect((await localSnapshot(page)).queue).toEqual([]);
  const checksBefore = remote.freshChecks;
  remote.customers.get(customerId)!.name = 'Archivio più recente';
  await suspend(page);
  await resume(page);
  await expect(page.getByText('Archivio più recente', { exact: true })).toBeVisible();
  expect(remote.freshChecks).toBe(checksBefore + 1);
  expect(remote.customerPosts).toBe(1);
  expect(remote.quotePosts).toBe(1);
  // The next wake starts a remote read while on the dashboard, but the
  // professional opens an editor before that response arrives.
  remote.archiveGate = new Promise<void>(resolve => { release = resolve; });
  await suspend(page);
  await resume(page);
  await expect.poll(() => remote.archiveReads).toBe(3);
  await page.getByText('Archivio più recente', { exact: true }).click();
  await page.getByText('Bozza non sincronizzata', { exact: true }).click();
  await expect(jobTitle(page)).toHaveText('Bozza non sincronizzata');
  remote.quotes.get(draftId)!.quote_data.subject = 'Snapshot che non deve sostituire la bozza';
  // The held customer list is the last part of the archive read to answer: the quote list is read
  // alongside it (#58 C2), so wait for the customers.
  const responseFinished = page.waitForEvent('requestfinished', request =>
    new URL(request.url()).hostname === 'data.example.invalid' && new URL(request.url()).pathname.endsWith('/clients'));
  release();
  remote.archiveGate = null;
  await responseFinished;
  // Assert absence of a stale commit once the successful response and IDB
  // continuation have had an opportunity to complete.
  await page.waitForTimeout(300);
  await expect(jobTitle(page)).toHaveText('Bozza non sincronizzata');
  expect((await localSnapshot(page)).clients[0].quotes[0].subject).toBe('Bozza non sincronizzata');
});


test('a stale response in one tab cannot erase a second tab’s committed edit after its queue drains', async ({ context, page }) => {
  const remote = await installSyntheticEndpoints(context);
  await seedArchive(context);
  await openWorkspace(page);
  const other = await context.newPage();
  await openWorkspace(other);
  let release!: () => void;
  remote.staleArchivePage = page;
  remote.staleArchiveGate = new Promise<void>(resolve => { release = resolve; });
  // Tab A replays and starts an archive GET of the old customer, holding its
  // response. Tab B then stages an actual edit via the customer form.
  await suspend(page);
  await resume(page);
  await expect.poll(() => remote.archiveReads).toBe(1);
  await expect.poll(async () => (await localSnapshot(page)).queue.length).toBe(0);
  // The Home rows open quotes (#220): the customer is opened from Clienti.
  await other.getByRole('navigation', { name: 'Navigazione principale' }).getByRole('link', { name: 'Clienti' }).click();
  await other.getByText(customerName, { exact: true }).click();
  await other.getByRole('button', { name: 'Modifica contatti' }).click();
  const newName = 'Cliente modificato nella seconda scheda';
  await other.getByRole('textbox', { name: /Nome e cognome/i }).fill(newName);
  await other.getByRole('button', { name: /^Salva modifiche$/i }).click();
  await expect(other.getByRole('heading', { name: newName })).toBeVisible();
  await expect.poll(async () => (await localSnapshot(other)).queue.length).toBe(1);
  await suspend(other);
  await resume(other);
  await expect.poll(async () => (await localSnapshot(other)).queue.length).toBe(0);
  expect(remote.customerUpdates).toBe(1);
  expect(remote.customers.get(customerId)?.name).toBe(newName);
  // The held customer list is the last part of the archive read to answer: the quote list is read
  // alongside it (#58 C2), so wait for the customers.
  const responseFinished = page.waitForEvent('requestfinished', request =>
    new URL(request.url()).hostname === 'data.example.invalid' && new URL(request.url()).pathname.endsWith('/clients'));
  release();
  remote.staleArchiveGate = null;
  await responseFinished;
  // The obsolete response finished, but its durable generation is no longer
  // current even though the second tab's queue is empty again.
  await page.waitForTimeout(300);
  expect((await localSnapshot(page)).clients[0].info.name).toBe(newName);
  expect((await localSnapshot(other)).clients[0].info.name).toBe(newName);
  await suspend(page);
  await resume(page);
  await expect(page.getByText(newName, { exact: true })).toBeVisible();
  expect(remote.customerPosts).toBe(1);
  expect(remote.quotePosts).toBe(1);
  expect(remote.customerUpdates).toBe(1);
});

test('if auth itself loses the account, unmount revokes the old replay scope and leaves durable work for later sign-in', async ({ context, page }) => {
  const remote = await installSyntheticEndpoints(context);
  remote.shortSessionCache = true;
  await seedArchive(context);
  await openWorkspace(page);
  await openQuote(page);
  await fillSubject(page, updatedSubject);
  await expect.poll(async () => (await localSnapshot(page)).queue.length).toBe(3);
  // The SDK's synthetic token has a one-second cache floor. Expire it before
  // returning, so the existing SessionProvider asks the server and loses the
  // account (not merely a refused replay while a stale session is present).
  remote.accountGone = true;
  await page.waitForTimeout(1200);
  await suspend(page);
  await resume(page);
  await expect(page.getByRole('textbox', { name: 'Email', exact: true })).toBeVisible();
  const checks = remote.freshChecks;
  const outcome = await page.evaluate(async scope => {
    const fixturePath = '/tests/visual/offline-recovery.tsx';
    const { offlineRecovery } = await import(/* @vite-ignore */ fixturePath);
    return offlineRecovery.offline.processQueue(scope);
  }, scope);
  expect(outcome).toBe('unauthorized');
  expect(remote.freshChecks).toBe(checks);
  expect(remote.customerPosts).toBe(0);
  expect(remote.quotePosts).toBe(0);
  expect(remote.quoteUpdates).toBe(0);
  expect(remote.archiveReads).toBe(0);
  // Inspect the old isolated IDB from a new test-only page; the signed-out
  // workspace itself must not re-open the old user's archive.
  const inspect = await context.newPage();
  await inspect.goto(fixtureUrl);
  await inspect.waitForFunction(() => !!window.offlineRecovery);
  const durable = await inspect.evaluate(async scope => {
    await window.offlineRecovery.offline.setUserScope(scope);
    return window.offlineRecovery.snapshot(scope);
  }, scope);
  expect(durable.queue).toHaveLength(3);
  expect(durable.clients[0].quotes[0].subject).toBe(updatedSubject);
  expect(durable.clients[0].quotes[0].rooms[0].referencePhotos).toHaveLength(1);
});

test('#30 two tabs editing the same quote: the stale tab gets an explicit conflict, never a silent overwrite', async ({ context, page }) => {
  await installSyntheticEndpoints(context);
  await seedArchive(context);
  await openWorkspace(page);
  const other = await context.newPage();
  await openWorkspace(other);
  await openQuote(page);
  await openQuote(other);
  const first = 'Modifica della prima scheda';
  await fillSubject(page, first);
  await expect.poll(async () => (await localSnapshot(page)).clients[0].quotes[0].subject).toBe(first);
  // The second tab still shows the copy it opened: its save must not win silently.
  await fillSubject(other, 'Modifica della seconda scheda');
  const banner = other.getByRole('alert').filter({ hasText: 'Preventivo modificato altrove.' });
  await expect(banner).toBeVisible();
  expect((await localSnapshot(other)).clients[0].quotes[0].subject).toBe(first);
  // Explicit choice: overwrite with the second tab's version.
  await banner.getByRole('button', { name: 'Sovrascrivi con la mia versione' }).click();
  await expect(banner).toHaveCount(0);
  await expect.poll(async () => (await localSnapshot(other)).clients[0].quotes[0].subject).toBe('Modifica della seconda scheda');
  // The archive of a tab without an open editor follows the other tab's save.
  await page.getByRole('link', { name: 'Preventivi' }).first().click();
  await expect(page.getByText('Modifica della seconda scheda').first()).toBeVisible();
});

test('#29 two tabs: a rejected operation is listed with selective retry, its dependant waits in order, independent work syncs', async ({ context, page }) => {
  const endpoints = await installSyntheticEndpoints(context);
  endpoints.rejectCustomer = customerId;
  const seed = await context.newPage();
  await seed.goto(fixtureUrl);
  await seed.waitForFunction(() => !!window.offlineRecovery);
  await seed.evaluate(async scope => {
    const { offline } = window.offlineRecovery;
    // A = new customer (rejected), C = its first quote (dependant), B = independent customer.
    await window.offlineRecovery.seed(scope);
    await offline.stageClient({ id: 'synthetic-independent', name: 'Cliente indipendente', address: '', city: '', zip: '', province: '', taxId: '', email: '', phone: '', createdAt: '2025-01-01T00:00:00.000Z' }, 'createClient', scope);
    // A create whose earlier, unconfirmed commit now holds other content on the server.
    const blockedCreate = { v: 1, type: 'createQuote', keys: ['client:synthetic-elsewhere', 'quote:synthetic-dup'],
      payload: { clientId: 'synthetic-elsewhere', quote: { id: 'synthetic-dup', subject: 'Doppione sintetico', date: '2025-01-01', type: 'INTERNI', rooms: [], discount: 0, totalCost: 0 } },
      blocked: { reason: 'conflict', at: Date.now(), code: 'MYLLO_CREATE_CONTENT_CONFLICT' } };
    await offline.enqueueOperation(blockedCreate, scope);
  }, scope);
  await seed.close();
  await context.addInitScript(() => { window.syncResumeProbe.online = true; });
  await openWorkspace(page);
  const other = await context.newPage();
  await openWorkspace(other);

  await expect.poll(() => endpoints.writeOrder).toEqual(['client:synthetic-independent']);
  expect(endpoints.quotePosts).toBe(0);
  const strip = other.locator('.workspace-sync');
  await expect(strip).toHaveAttribute('data-sync-state', 'blocked');
  await strip.locator('.workspace-sync-trigger').click();
  const list = strip.getByRole('list', { name: 'Modifiche rifiutate dal server' });
  const rejected = list.getByRole('listitem').filter({ hasText: 'Nuovo cliente: Cliente sintetico archivio' });
  await expect(rejected).toContainText('dati non accettati dal server');
  const duplicate = list.getByRole('listitem').filter({ hasText: 'Nuovo preventivo: Doppione sintetico' });
  await expect(duplicate).toContainText('un salvataggio precedente è arrivato sul server senza conferma e lì il contenuto ora è diverso');
  await expect(duplicate.getByRole('button', { name: 'Sovrascrivi con la mia versione' })).toBeVisible();
  await expect(duplicate.getByRole('button', { name: 'Usa la versione del server' })).toBeVisible();
  await expect(duplicate.getByRole('button', { name: 'Riprova' })).toHaveCount(0);
  await other.screenshot({ path: test.info().outputPath('queue-blocked-selective.png') });

  // The server now accepts A: a selective retry from the second tab sends A, then its dependant C.
  endpoints.rejectCustomer = null;
  await rejected.getByRole('button', { name: 'Riprova' }).click();
  await expect.poll(() => endpoints.writeOrder).toEqual(['client:synthetic-independent', `client:${customerId}`, `quote:${draftId}`]);
  await expect(rejected).toHaveCount(0);
  // The first tab follows through the shared queue; only the conflict remains.
  const first = page.locator('.workspace-sync');
  await first.locator('.workspace-sync-trigger').click();
  await expect(first.getByRole('listitem')).toHaveCount(1);
  await first.getByRole('button', { name: 'Usa la versione del server' }).click();
  await expect(first.getByRole('status')).toHaveText('Sincronizzato');
  await expect(strip.getByRole('status')).toHaveText('Sincronizzato');
  expect((await localSnapshot(page)).queue).toHaveLength(0);
  expect(endpoints.quotePosts).toBe(1);
});

interface CopiedQuote { id: string; quoteNumber?: string; rooms: { name: string; referencePhotos?: unknown[] }[] }
test('«Crea una copia» saves a draft for the same client and for a new one, and both reach the server', async ({ context, page }) => {
  const remote = await installSyntheticEndpoints(context);
  await seedArchive(context);
  await openWorkspace(page);
  await openQuote(page);
  const original = (await localSnapshot(page)).clients[0].quotes[0];
  const copy = async () => {
    await page.getByRole('button', { name: 'Altre azioni', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Crea una copia' }).click();
    return page.getByRole('dialog', { name: 'Crea una copia' });
  };
  let sheet = await copy();
  await expect(sheet.getByText('Stesso cliente')).toBeVisible();
  await sheet.getByLabel('Titolo della copia').fill('Copia stesso cliente');
  await sheet.getByRole('button', { name: 'Crea copia' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(jobTitle(page)).toHaveText('Copia stesso cliente');

  sheet = await copy();
  await sheet.getByRole('button', { name: 'Cambia' }).click();
  await sheet.getByRole('button', { name: 'Aggiungi nuovo cliente' }).click();
  await sheet.getByLabel('Nome del nuovo cliente').fill('Persona inventata');
  await sheet.getByLabel('Titolo della copia').fill('Copia altro cliente');
  await sheet.getByRole('button', { name: 'Crea copia' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(jobTitle(page)).toHaveText('Copia altro cliente');
  await expect(page.getByText('Persona inventata').first()).toBeVisible();

  const { clients } = await localSnapshot(page) as { clients: { info: { id: string; name: string }; quotes: CopiedQuote[] }[] };
  const same = clients.find(c => c.info.id === customerId)!.quotes;
  const other = clients.find(c => c.info.name === 'Persona inventata')!.quotes;
  expect(same).toHaveLength(2);
  expect(other).toHaveLength(1);
  expect(same.find(q => q.id === draftId)).toEqual(original);
  for (const made of [same.find(q => q.id !== draftId)!, other[0]]) {
    expect(made.rooms.map(r => r.name)).toEqual((original as CopiedQuote).rooms.map(r => r.name));
    expect(made.rooms.every(r => !r.referencePhotos?.length)).toBe(true);
    expect(made.quoteNumber).toBeFalsy();
  }
  await suspend(page);
  await resume(page);
  await expect.poll(async () => (await localSnapshot(page)).queue.length).toBe(0);
  expect(remote.quotes.size).toBe(3);
  expect(remote.customers.size).toBe(2);
  expect(remote.quotes.get(other[0].id)?.client_id).not.toBe(customerId);
});
