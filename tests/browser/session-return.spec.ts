import { expect, test, type BrowserContext, type Page } from '@playwright/test';

// #4: session expiry, sign-in and account change through the real app, SDK and IndexedDB.
// Two synthetic accounts; every request to auth, data and provider hosts is answered here.
type Account = 'alfa' | 'beta';
const customers = { alfa: 'Committente Alfa', beta: 'Committente Beta' } as const;
const subjects = { alfa: 'Tinteggiatura Alfa', beta: 'Tinteggiatura Beta' } as const;
const quoteHash = '#/preventivi/quote-alfa';
const timestamp = '2025-01-01T00:00:00.000Z';

declare global { interface Window { sessionProbe: { online: boolean; visible: boolean }; releaseArchive?: () => void; releaseDrafts?: () => void } }

async function install(context: BrowserContext) {
  const origin = new URL(test.info().project.use.baseURL!).origin;
  const headers = {
    'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS', 'Access-Control-Expose-Headers': 'content-range',
  };
  const rows = (account: Account) => ({
    clients: [{ id: `client-${account}`, user_id: account, name: customers[account], address: '', city: '', zip: '', province: '', tax_id: '', email: '', phone: '', pdf_language: 'it', created_at: timestamp }] as Record<string, unknown>[],
    quotes: [{ id: `quote-${account}`, user_id: account, client_id: `client-${account}`, quote_number: account === 'alfa' ? 11 : 22, created_at: timestamp,
      quote_data: { id: `quote-${account}`, subject: subjects[account], date: '2025-01-01', createdAt: timestamp, type: 'INTERNI', rooms: [], discount: 0, totalCost: 0, customModules: [], pdfLanguage: 'it' } }] as Record<string, unknown>[],
  });
  const state = {
    account: null as Account | null,
    data: { alfa: rows('alfa'), beta: rows('beta') },
    writes: [] as { account: Account; body: string }[],
    social: null as { callbackURL: string } | null,
    magic: null as { callbackURL: string } | null,
  };
  await context.addInitScript(() => {
    window.sessionProbe = { online: true, visible: true };
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => window.sessionProbe.online });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => window.sessionProbe.visible ? 'visible' : 'hidden' });
  });
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
    if (url.origin === origin && url.pathname === '/src/pages/Login.tsx') {
      // The provider buttons depend on deployment settings: turn them on for this synthetic run only.
      const response = await route.fetch();
      const body = (await response.text()).replace(/import\.meta\.env = \{/, 'import.meta.env = {"VITE_AUTH_SOCIAL_PROVIDERS":"google","VITE_AUTH_MAGIC_LINK":"true",');
      return route.fulfill({ response, body });
    }
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue();
    if (url.hostname === 'accounts.google.com' && state.social) {
      state.account = 'alfa';
      return route.fulfill({ contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(state.social.callbackURL)})</script>` });
    }
    const auth = url.hostname === 'auth.example.invalid';
    if (!auth && url.hostname !== 'data.example.invalid') return route.abort();
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...headers, 'Access-Control-Allow-Headers': request.headers()['access-control-request-headers'] || '*' } });
    const respond = (json: unknown, status = 200, extra = {}) => route.fulfill({ status, headers: { ...headers, ...extra }, json });
    if (auth) {
      const session = () => {
        const id = state.account;
        if (!id) return null;
        // A one-second token keeps the SDK from masking the expiry with its own cache.
        const token = `synthetic.${Buffer.from(JSON.stringify({ sub: id, exp: Math.floor(Date.now() / 1000) + 1 })).toString('base64')}.synthetic`;
        return {
          user: { id, name: `Account ${id}`, email: `${id}@example.invalid`, emailVerified: true, createdAt: timestamp, updatedAt: timestamp },
          session: { id: `session-${id}`, userId: id, token, expiresAt: '2099-01-01T00:00:00.000Z', createdAt: timestamp, updatedAt: timestamp },
        };
      };
      if (/\/get-session\/?$/.test(url.pathname)) return respond(session());
      if (/\/sign-in\/email$/.test(url.pathname)) {
        state.account = request.postDataJSON().email.split('@')[0];
        const now = session()!;
        return respond({ redirect: false, token: now.session.token, user: now.user });
      }
      if (/\/sign-in\/social$/.test(url.pathname)) { state.social = request.postDataJSON(); return respond({ url: 'https://accounts.google.com/o/oauth2/v2/auth', redirect: false }); }
      if (/\/sign-in\/magic-link$/.test(url.pathname)) { state.magic = request.postDataJSON(); return respond({ status: true }); }
      if (/\/sign-out$/.test(url.pathname)) { state.account = null; return respond({ success: true }); }
      if (/\/list-accounts$/.test(url.pathname)) return respond([]);
      return route.abort();
    }
    // Rows belong to the bearer of the request, as with row-level security.
    const bearer = (request.headers().authorization || '').split('.')[1];
    const account = bearer ? JSON.parse(Buffer.from(bearer, 'base64').toString()).sub as Account : null;
    if (!account) return respond({ code: '42501', message: 'no identity' }, 401);
    // Server without 0003 and 0010: their columns are unknown.
    if (/\b(revision|deleted_at|deleted_with_client|gross_cents|net_cents)\b/.test(decodeURIComponent(url.search))) return respond({ code: '42703', message: 'column does not exist' }, 400);
    const table = url.pathname.split('/').at(-1) as 'clients' | 'quotes' | 'company_settings';
    if (table === 'company_settings') return respond({ settings: null });
    // Migration 0004 (workspaces) is not applied on this synthetic server.
    if (url.pathname.endsWith('/workspace_members')) return respond({ code: '42P01', message: 'relation does not exist' }, 404);
    const list = state.data[account][table];
    if (!list) return route.abort();
    const id = url.searchParams.get('id')?.replace(/^eq\./, '');
    if (method === 'GET') return id ? respond(list.find(row => row.id === id) ?? null) : respond(list, 200, { 'content-range': `0-${list.length - 1}/${list.length}` });
    state.writes.push({ account, body: request.postData() || '' });
    if (method === 'POST') { const row = request.postDataJSON(); list.push(row); return respond(row, 201); }
    const row = list.find(item => item.id === id);
    if (!row) return respond({ code: 'PGRST116', message: 'missing' }, 406);
    Object.assign(row, request.postDataJSON());
    return respond(row);
  });
  return state;
}

// The login form only: «Dati del lavoro» has an Email field of its own.
const email = (page: Page) => page.getByRole('textbox', { name: 'Email', exact: true }).and(page.locator(':not(#job-client-email)'));
/** The job title: shown as the heading, changed in «Dati del lavoro» (opened from the summary row, #134). */
const jobTitle = (page: Page) => page.locator('.quote-editor-title');
async function fillSubject(page: Page, value: string) {
  const field = page.getByRole('textbox', { name: 'Titolo del lavoro' });
  if (!await field.isVisible()) await page.getByRole('button', { name: 'Modifica i dati del lavoro' }).click();
  await field.fill(value);
}

async function signIn(page: Page, account: Account) {
  await email(page).fill(`${account}@example.invalid`);
  await page.locator('#access-password').fill('synthetic-only');
  await page.getByRole('button', { name: 'Accedi', exact: true }).click();
}

/** The server drops the session; the app finds out when the tab is shown again. */
async function expireAndReturn(page: Page, state: { account: Account | null }, how: 'tab' | 'online') {
  // Outlive the one-second synthetic token, or a fast run is answered from the SDK cache.
  await page.waitForTimeout(1100);
  state.account = null;
  await page.waitForTimeout(1200); // SDK token cache floor
  await page.evaluate(async how => {
    if (how === 'online') { window.sessionProbe.online = true; window.dispatchEvent(new Event('online')); return; }
    window.sessionProbe.visible = false; document.dispatchEvent(new Event('visibilitychange'));
    await new Promise(resolve => setTimeout(resolve, 50));
    window.sessionProbe.visible = true; document.dispatchEvent(new Event('visibilitychange'));
  }, how);
  await expect(email(page)).toBeVisible();
}

/** Nothing of `account` in the page, its form values, its title or its notifications. */
async function expectNothingOf(page: Page, account: Account) {
  const seen = await page.evaluate(() => [document.title, document.documentElement.outerHTML,
    ...Array.from(document.querySelectorAll<HTMLInputElement>('input, textarea'), field => field.value)].join('\n'));
  for (const text of [customers[account], subjects[account], 'Modifica in corso']) expect(seen).not.toContain(text);
}

/** Holds every write of the account's local archive, as a slow or busy device does. */
const holdArchive = (page: Page, account: Account) => page.evaluate(async account => {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(`the_myllo_offline_${account}`);
    open.onsuccess = () => resolve(open.result); open.onerror = () => reject(open.error);
  });
  let held = true;
  window.releaseArchive = () => { held = false; };
  const store = db.transaction('quotes', 'readwrite').objectStore('quotes');
  store.transaction.oncomplete = () => db.close();
  await new Promise<void>(started => {
    const spin = () => { const request = store.count(); request.onsuccess = () => { started(); if (held) spin(); }; };
    spin();
  });
}, account);

const storedSubjects = (page: Page, account: Account) => page.evaluate(async account => {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(`the_myllo_offline_${account}`);
    open.onsuccess = () => resolve(open.result); open.onerror = () => reject(open.error);
  });
  const all = await new Promise<{ quote_data: { subject?: string } }[]>((resolve, reject) => {
    const read = db.transaction('quotes').objectStore('quotes').getAll();
    read.onsuccess = () => resolve(read.result); read.onerror = () => reject(read.error);
  });
  db.close();
  return all.map(row => row.quote_data.subject);
}, account);

/** Holds the kept drafts, so that a screen is already in use when they are read. */
const holdDrafts = (page: Page) => page.evaluate(async () => {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('the_myllo_room_drafts');
    open.onsuccess = () => resolve(open.result); open.onerror = () => reject(open.error);
  });
  let held = true;
  window.releaseDrafts = () => { held = false; };
  const store = db.transaction('drafts', 'readwrite').objectStore('drafts');
  store.transaction.oncomplete = () => db.close();
  await new Promise<void>(started => {
    const spin = () => { const request = store.count(); request.onsuccess = () => { started(); if (held) spin(); }; };
    spin();
  });
});

/** How many copies of open work are kept on this device. */
const keptDrafts = (page: Page) => page.evaluate(async () => {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('the_myllo_room_drafts');
    open.onsuccess = () => resolve(open.result); open.onerror = () => reject(open.error);
  });
  const count = await new Promise<number>((resolve, reject) => {
    const read = db.transaction('drafts').objectStore('drafts').count();
    read.onsuccess = () => resolve(read.result); read.onerror = () => reject(read.error);
  });
  db.close();
  return count;
});

async function openAlfaQuote(page: Page, state: { account: Account | null }) {
  state.account = 'alfa';
  await page.goto('/' + quoteHash);
  await expect(jobTitle(page)).toHaveText(subjects.alfa);
}

test('expiry on tab switch: the same account finds the same quote and the edit not yet stored', async ({ context, page }) => {
  const state = await install(context);
  await openAlfaQuote(page, state);
  await holdArchive(page, 'alfa');
  await fillSubject(page, 'Modifica in corso, prima versione');
  await fillSubject(page, 'Modifica in corso, versione finale');
  await expireAndReturn(page, state, 'tab');
  await expectNothingOf(page, 'alfa');
  await page.screenshot({ path: test.info().outputPath('expired.png') });
  await page.evaluate(() => window.releaseArchive!());
  // The queued write was refused with the session: the archive alone would have lost it.
  await page.waitForTimeout(300);
  expect(await storedSubjects(page, 'alfa')).not.toContain('Modifica in corso, versione finale');
  await signIn(page, 'alfa');
  await expect(jobTitle(page)).toHaveText('Modifica in corso, versione finale');
  expect(new URL(page.url()).hash).toBe(quoteHash);
  await expect.poll(() => storedSubjects(page, 'alfa')).toEqual(['Modifica in corso, versione finale']);
  await expect.poll(() => (state.data.alfa.quotes[0].quote_data as { subject: string }).subject).toBe('Modifica in corso, versione finale');
  // Once stored, the kept copy is gone: a reload shows the archive, with no second recovery.
  await page.reload();
  await expect(jobTitle(page)).toHaveText('Modifica in corso, versione finale');
  await expect(page.getByText('Modifiche recuperate.')).toHaveCount(0);
});

test('expiry found when back online: an open module comes back unconfirmed and can be confirmed', async ({ context, page }) => {
  const state = await install(context);
  await openAlfaQuote(page, state);
  await page.getByRole('navigation', { name: 'Fasi del preventivo' }).getByRole('button', { name: /Prezzi e testi/ }).click();
  await page.evaluate(() => { window.sessionProbe.online = false; window.dispatchEvent(new Event('offline')); });
  await page.getByRole('button', { name: 'Scrivi un testo nuovo' }).first().click();
  const title = page.getByRole('textbox', { name: 'Titolo del testo' });
  await title.fill('Modifica in corso: garanzia');
  await expireAndReturn(page, state, 'online');
  await expectNothingOf(page, 'alfa');
  await signIn(page, 'alfa');
  await expect(title).toHaveValue('Modifica in corso: garanzia');
  await expect(title).toBeFocused();
  await page.getByRole('button', { name: 'Conferma testo' }).click();
  await expect(page.locator('.quote-module__title')).toHaveText('Modifica in corso: garanzia');
  await expect.poll(() => JSON.stringify(state.data.alfa.quotes[0].quote_data)).toContain('Modifica in corso: garanzia');
  await page.reload();
  // Without rooms the quote always opens on «Lavori».
  await page.getByRole('navigation', { name: 'Fasi del preventivo' }).getByRole('button', { name: /Prezzi e testi/ }).click();
  await expect(page.locator('.quote-module__title')).toHaveText('Modifica in corso: garanzia');
  await expect(title).toHaveCount(0);
  // A module already in the quote reopens from the heading of its step.
  await page.getByRole('button', { name: /^Modifica.*garanzia/ }).first().click();
  const editedTitle = page.getByRole('textbox', { name: 'Titolo del testo' });
  await editedTitle.fill('Modifica in corso: garanzia estesa');
  await expireAndReturn(page, state, 'tab');
  await signIn(page, 'alfa');
  await expect(editedTitle).toHaveValue('Modifica in corso: garanzia estesa');
  await expect(page.locator('#quote-step-title')).toBeFocused();
});

test('expiry while measuring a room: the room form reopens and offers the draft', async ({ context, page }) => {
  const state = await install(context);
  await openAlfaQuote(page, state);
  await page.goto('/' + quoteHash + '/stanze/nuova');
  const name = page.getByRole('textbox', { name: 'Nome stanza' });
  await name.fill('Modifica in corso: studio');
  await expireAndReturn(page, state, 'tab');
  await expectNothingOf(page, 'alfa');
  await signIn(page, 'alfa');
  expect(new URL(page.url()).hash).toBe(quoteHash + '/stanze/nuova');
  await page.getByRole('region', { name: 'Bozza stanza' }).getByRole('button', { name: 'Riprendi' }).click();
  await expect(name).toHaveValue('Modifica in corso: studio');
});

test('a quote changed elsewhere meanwhile is not overwritten by the recovered edit: the user chooses', async ({ context, page }) => {
  const state = await install(context);
  await openAlfaQuote(page, state);
  await holdArchive(page, 'alfa');
  await fillSubject(page, 'Modifica in corso, prima versione');
  await fillSubject(page, 'Modifica in corso, versione finale');
  await expireAndReturn(page, state, 'tab');
  // The held write must not reach the archive: drop its queue with the copy another device saved.
  await page.evaluate(() => window.releaseArchive!());
  await page.waitForTimeout(300);
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>(resolve => { const open = indexedDB.open('the_myllo_offline_alfa'); open.onsuccess = () => resolve(open.result); });
    await new Promise<void>(resolve => { const tx = db.transaction('queue', 'readwrite'); tx.objectStore('queue').clear(); tx.oncomplete = () => resolve(); });
    db.close();
  });
  Object.assign(state.data.alfa.quotes[0].quote_data as object, { subject: 'Versione di un altro dispositivo' });
  await signIn(page, 'alfa');
  const banner = page.getByRole('alert').filter({ hasText: 'Preventivo modificato altrove.' });
  await expect(banner).toBeVisible();
  await expect(jobTitle(page)).toHaveText('Modifica in corso, versione finale');
  expect(await storedSubjects(page, 'alfa')).toEqual(['Versione di un altro dispositivo']);
  page.on('dialog', dialog => void dialog.accept());
  // A busy device: the kept copy is deleted late, and the reload must wait for it.
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>(resolve => { const open = indexedDB.open('the_myllo_room_drafts'); open.onsuccess = () => resolve(open.result); });
    const store = db.transaction('drafts', 'readwrite').objectStore('drafts');
    const until = Date.now() + 1000;
    await new Promise<void>(started => { const spin = () => { store.count().onsuccess = () => { started(); if (Date.now() < until) spin(); }; }; spin(); });
  });
  await banner.getByRole('button', { name: 'Usa l’altra versione' }).click();
  await expect(jobTitle(page)).toHaveText('Versione di un altro dispositivo');
  await expect(banner).toHaveCount(0);
});

test('another account after an expiry sees its own archive only, and the first account still finds its edit', async ({ context, page }) => {
  const state = await install(context);
  await openAlfaQuote(page, state);
  await holdArchive(page, 'alfa');
  await fillSubject(page, 'Modifica in corso, prima versione');
  await fillSubject(page, 'Modifica in corso, versione finale');
  await expireAndReturn(page, state, 'tab');
  await page.evaluate(() => window.releaseArchive!());
  await signIn(page, 'beta');
  await expect(page.getByRole('heading', { name: 'Preventivo non trovato' })).toBeVisible();
  await expectNothingOf(page, 'alfa');
  await page.getByRole('button', { name: 'Torna ai preventivi' }).click();
  await expect(page.getByText(subjects.beta).first()).toBeVisible();
  await expectNothingOf(page, 'alfa');
  expect(await storedSubjects(page, 'beta')).toEqual([subjects.beta]);
  await page.screenshot({ path: test.info().outputPath('second-account.png') });
  await expireAndReturn(page, state, 'tab');
  await expectNothingOf(page, 'beta');
  await page.goto('/' + quoteHash);
  await signIn(page, 'alfa');
  await expect(jobTitle(page)).toHaveText('Modifica in corso, versione finale');
  expect(state.writes.filter(write => write.account === 'beta')).toEqual([]);
});

test('explicit logout, also from another tab, does not lead the next account to the previous document', async ({ context, page }) => {
  const state = await install(context);
  await openAlfaQuote(page, state);
  const other = await context.newPage();
  await other.goto('/#/impostazioni');
  // The header button: Settings shows a second one once its screen has loaded, sooner now (#58 C2).
  await other.locator('.workspace-header').getByRole('button', { name: 'Esci dall’account' }).click();
  await expect(email(other)).toBeVisible();
  expect(new URL(other.url()).hash).toBe('');
  await expect(email(page)).toBeVisible();
  await expect.poll(() => new URL(page.url()).hash).toBe('');
  await expectNothingOf(page, 'alfa');
  await signIn(page, 'beta');
  await expect(page.getByText(subjects.beta).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Preventivo non trovato' })).toHaveCount(0);
  await expectNothingOf(page, 'alfa');
});

test('Google sign-in returns to the quote that was open', async ({ context, page }) => {
  const state = await install(context);
  await page.goto('/' + quoteHash);
  await page.getByRole('button', { name: 'Continua con Google' }).click();
  await expect(jobTitle(page)).toHaveText(subjects.alfa);
  const callback = new URL(state.social!.callbackURL);
  expect(callback.origin).toBe(new URL(page.url()).origin);
  expect(callback.searchParams.get('return')).toBe('/preventivi/quote-alfa');
  expect(new URL(page.url()).hash).toBe(quoteHash);
  expect(new URL(page.url()).search).toBe('');
});

test('a magic link opened in another tab returns to the quote; a forged destination opens Home', async ({ context, page }) => {
  const state = await install(context);
  await page.goto('/' + quoteHash);
  await page.getByRole('button', { name: 'Accedi con un link via email' }).click();
  await email(page).fill('alfa@example.invalid');
  await page.getByRole('button', { name: 'Invia il link' }).click();
  await expect(page.getByRole('status')).toContainText('riceverai un link');
  state.account = 'alfa';
  const link = await context.newPage();
  await link.goto(state.magic!.callbackURL);
  await expect(jobTitle(link)).toHaveText(subjects.alfa);
  expect(new URL(link.url()).search).toBe('');
  for (const forged of ['https://evil.example/x', '//evil.example', 'javascript:alert(1)', '/sconosciuta']) {
    await link.goto('/?auth=callback&return=' + encodeURIComponent(forged));
    await expect(link.getByText(customers.alfa).first()).toBeVisible();
    const url = new URL(link.url());
    expect([url.origin, url.search, url.hash]).toEqual([new URL(page.url()).origin, '', '#/']);
  }
});

test('a customer being written when the session ends comes back to the same account only', async ({ context, page }) => {
  const state = await install(context);
  state.account = 'alfa';
  await page.goto('/#/clienti/nuovo');
  const name = page.getByRole('textbox', { name: /Nome e cognome/ });
  await name.fill('Modifica in corso Rossi');
  await expireAndReturn(page, state, 'tab');
  await signIn(page, 'beta');
  await expect(name).toHaveValue('');
  await expectNothingOf(page, 'alfa');
  await expireAndReturn(page, state, 'tab');
  await signIn(page, 'alfa');
  await expect(name).toHaveValue('Modifica in corso Rossi');
  await expect(page.getByText('Abbiamo recuperato quello che stavi scrivendo.')).toBeVisible();
});

test('edits typed before the kept copy is read win, and the older copy does not come back later', async ({ context, page }) => {
  const state = await install(context);
  await openAlfaQuote(page, state);
  await holdArchive(page, 'alfa');
  await fillSubject(page, 'Modifica in corso, superata');
  await expireAndReturn(page, state, 'tab');
  await expect.poll(() => keptDrafts(page)).toBe(1);
  await page.evaluate(() => window.releaseArchive!());
  await holdDrafts(page);
  await signIn(page, 'alfa');
  await fillSubject(page, 'Scritto dopo il rientro');
  await page.evaluate(() => window.releaseDrafts!());
  await expect.poll(() => keptDrafts(page)).toBe(0);
  await expect(jobTitle(page)).toHaveText('Scritto dopo il rientro');
  await expect.poll(() => storedSubjects(page, 'alfa')).toEqual(['Scritto dopo il rientro']);
  await page.reload();
  await expect(jobTitle(page)).toHaveText('Scritto dopo il rientro');
  await expect(page.getByRole('alert').filter({ hasText: 'Preventivo modificato altrove.' })).toHaveCount(0);
});

test('a customer typed before the kept one is read does not delete it: it is offered next time', async ({ context, page }) => {
  const state = await install(context);
  state.account = 'alfa';
  await page.goto('/#/clienti/nuovo');
  const name = page.getByRole('textbox', { name: /Nome e cognome/ });
  await name.fill('Modifica in corso Rossi');
  await expireAndReturn(page, state, 'tab');
  await expect.poll(() => keptDrafts(page)).toBe(1);
  await holdDrafts(page);
  await signIn(page, 'alfa');
  await name.fill('Altro cliente');
  await page.evaluate(() => window.releaseDrafts!());
  expect(await keptDrafts(page)).toBe(1);
  await expect(name).toHaveValue('Altro cliente');
  page.on('dialog', dialog => void dialog.accept());
  await page.reload();
  await expect(name).toHaveValue('Modifica in corso Rossi');
});
