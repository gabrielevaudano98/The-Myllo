import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { createFakeDataApi } from '../helpers/fakeDataApi.mjs';

// #50: recoverable trash in the full app, against a synthetic PostgREST endpoint backed by the
// in-memory fake (tests/helpers/fakeDataApi.mjs), with and without migration 0003. No real auth,
// database or third-party endpoint is contacted. Synthetic data only.
const scope = 'synthetic-trash';
const customer = 'Cliente sintetico cestino';
const other = 'Secondo cliente sintetico';
const doc = (id: string, subject: string) => ({ id, date: '01/01/2026', createdAt: '2026-01-01T00:00:00.000Z', type: 'INTERNI', rooms: [], discount: 0, totalCost: 10, customModules: [], subject, schemaVersion: 1 });
const seed = () => ({
  clients: [
    { id: 'c1', user_id: scope, name: customer, created_at: '2026-01-02T00:00:00.000Z' },
    { id: 'c2', user_id: scope, name: other, created_at: '2026-01-01T00:00:00.000Z' },
  ],
  quotes: [{ id: 'q1', client_id: 'c1', user_id: scope, quote_number: 1, quote_data: doc('q1', 'Tinteggiatura sintetica'), created_at: '2026-01-03T00:00:00.000Z' }],
  company_settings: [],
});
type Fake = ReturnType<typeof createFakeDataApi>;

declare global { interface Window { trashProbe: { online: boolean } } }

/** Translate a PostgREST request (as sent by the Neon Data API client) into the fake's builder. */
async function postgrest(fake: Fake, method: string, url: URL, headers: Record<string, string>, body: unknown) {
  const table = url.pathname.split('/').at(-1)!;
  const params = url.searchParams;
  const prefer = headers.prefer || '';
  let b: any = fake.from(table);
  const select = params.get('select') || '*';
  // Migration 0010 (quote index) is not part of this scenario.
  if (/\b(gross_cents|net_cents)\b/.test(select)) return { status: 400, json: { code: '42703', message: 'column does not exist' }, extra: {} };
  if (method === 'GET') b = b.select(select);
  else if (method === 'POST') b = /resolution=merge-duplicates/.test(prefer) ? b.upsert(body, { onConflict: params.get('on_conflict') || undefined }) : b.insert(body);
  else if (method === 'PATCH') b = b.update(body);
  else if (method === 'DELETE') b = b.delete();
  if (method !== 'GET' && /return=representation/.test(prefer)) b = b.select(select);
  for (const [key, value] of params) {
    if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(key)) continue;
    if (value === 'is.null') b = b.is(key, null);
    else if (value === 'not.is.null') b = b.not(key, 'is', null);
    else if (value.startsWith('lt.')) b = b.lt(key, value.slice(3));
    else if (value.startsWith('gte.')) b = b.gte(key, value.slice(4));
    else if (value.startsWith('eq.')) b = b.eq(key, /^\d+$/.test(value.slice(3)) && key === 'revision' ? Number(value.slice(3)) : value.slice(3));
    else throw new Error(`synthetic PostgREST: unsupported filter ${key}=${value}`);
  }
  const order = params.get('order');
  if (order) { const [column, direction] = order.split(',')[0].split('.'); b = b.order(column, { ascending: direction !== 'desc' }); }
  const offset = Number(params.get('offset') ?? 0);
  if (params.has('limit')) b = params.has('offset') ? b.range(offset, offset + Number(params.get('limit')) - 1) : b.limit(Number(params.get('limit')));
  if ((headers.accept || '').includes('vnd.pgrst.object')) b = b.single();
  const result = await b;
  if (result.error) return { status: result.status && result.status >= 400 ? result.status : 400, json: result.error, extra: {} };
  const extra: Record<string, string> = {};
  if (/count=exact/.test(prefer)) extra['Content-Range'] = `${offset}-${offset + (result.data?.length ?? 0) - 1}/${result.count ?? 0}`;
  return { status: method === 'POST' ? 201 : 200, json: result.data, extra };
}

async function install(context: BrowserContext, migrated: boolean) {
  const fake = createFakeDataApi(seed(), { migrated });
  const origin = new URL(test.info().project.use.baseURL!).origin;
  const cors = {
    'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS', 'Access-Control-Expose-Headers': 'Content-Range',
  };
  await context.addInitScript(() => {
    window.trashProbe = { online: true };
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => window.trashProbe.online });
  });
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue();
    const auth = url.hostname === 'auth.example.invalid';
    const data = url.hostname === 'data.example.invalid';
    if (!auth && !data) return route.abort();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...cors, 'Access-Control-Allow-Headers': request.headers()['access-control-request-headers'] || '*' } });
    if (auth && /\/get-session\/?$/.test(url.pathname)) {
      const at = '2025-01-01T00:00:00.000Z';
      return route.fulfill({ status: 200, headers: cors, json: {
        user: { id: scope, name: 'Synthetic account', email: 'trash@example.invalid', emailVerified: true, createdAt: at, updatedAt: at },
        session: { id: 'synthetic-session', userId: scope, token: 'synthetic-token', expiresAt: '2099-01-01T00:00:00.000Z', createdAt: at, updatedAt: at },
      } });
    }
    if (!data) return route.abort();
    const response = await postgrest(fake, request.method(), url, request.headers(), request.postDataJSON?.() ?? null);
    return route.fulfill({ status: response.status, headers: { ...cors, ...response.extra }, json: response.json });
  });
  return fake;
}

const row = (fake: Fake, table: string, id: string) => (fake.tables[table] || []).find((r: { id: string }) => r.id === id);

async function deleteCustomer(page: Page, name: string, expectText: RegExp) {
  await page.goto('/#/clienti');
  // On a phone «Elimina cliente» is in the client sheet, not in the row.
  if (page.viewportSize()!.width < 600) await page.locator('[data-client-id] .arch-row__main', { hasText: name }).click();
  await page.getByRole('button', { name: `Altre azioni per ${name}` }).click();
  await page.getByRole('menuitem', { name: 'Elimina cliente' }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText(expectText);
  await dialog.getByRole('button', { name: 'Elimina cliente' }).click();
  // Commit now instead of waiting out the undo window (same path as leaving the page).
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
}

async function openTrash(page: Page) {
  await page.goto('/#/impostazioni');
  await page.getByRole('link', { name: 'Eliminati' }).click();
  await expect(page.getByRole('heading', { name: 'Eliminati', level: 1 })).toBeVisible();
}

test('migrated: delete a customer, restore it offline from Eliminati, then delete it permanently', async ({ context, page }) => {
  const fake = await install(context, true);
  await page.goto('/');
  await expect(page.getByText(customer).first()).toBeVisible();

  await deleteCustomer(page, customer, /Eliminati: potrai ripristinarli per 30 giorni/);
  await expect.poll(() => Boolean(row(fake, 'clients', 'c1')?.deleted_at)).toBe(true);
  expect(row(fake, 'quotes', 'q1').deleted_with_client).toBe(true);

  await openTrash(page);
  const item = page.getByTestId('trash-client').filter({ hasText: customer });
  await expect(item).toContainText('1 preventivo');
  await expect(item).toContainText('Restano 30 giorni');
  await page.screenshot({ path: test.info().outputPath('trash.png'), fullPage: true });

  // Restore while offline: applied on the device at once, sent through the outbox later.
  await page.evaluate(() => { window.trashProbe.online = false; window.dispatchEvent(new Event('offline')); });
  await page.getByRole('button', { name: `Ripristina ${customer}` }).click();
  await expect(page.getByTestId('trash-client')).toHaveCount(0);
  expect(row(fake, 'clients', 'c1').deleted_at).toBeTruthy();
  await page.evaluate(() => { window.trashProbe.online = true; window.dispatchEvent(new Event('online')); });
  await expect.poll(() => row(fake, 'clients', 'c1')?.deleted_at ?? null).toBeNull();
  expect(row(fake, 'quotes', 'q1').deleted_at).toBeNull();
  await page.goto('/#/clienti');
  await expect(page.locator('[data-client-id]', { hasText: customer })).toBeVisible();

  await deleteCustomer(page, customer, /Eliminati/);
  await expect.poll(() => Boolean(row(fake, 'clients', 'c1')?.deleted_at)).toBe(true);
  await openTrash(page);
  await page.getByRole('button', { name: `Elimina definitivamente ${customer}` }).click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText(`Eliminare definitivamente “${customer}”?`);
  await expect(confirm).toContainText('il suo preventivo');
  await expect(confirm).toContainText('Non si potrà annullare');
  await expect(confirm.getByTestId('confirm-details')).toContainText('Tinteggiatura sintetica');
  await confirm.getByRole('button', { name: 'Elimina definitivamente' }).click();
  await expect.poll(() => row(fake, 'clients', 'c1') ?? null).toBeNull();
  expect(fake.tables.quotes).toHaveLength(0);
  await expect(page.getByText('Nessun elemento eliminato')).toBeVisible();
  expect(row(fake, 'clients', 'c2')).toBeTruthy();
});

test('migrated: Svuota Eliminati asks with the impact and empties the trash', async ({ context, page }) => {
  const fake = await install(context, true);
  await page.goto('/#/clienti');
  await expect(page.getByText(other).first()).toBeVisible();
  await deleteCustomer(page, other, /Andrà negli Eliminati/);
  await expect.poll(() => Boolean(row(fake, 'clients', 'c2')?.deleted_at)).toBe(true);
  await openTrash(page);
  await page.getByRole('button', { name: 'Svuota Eliminati' }).click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText('1 cliente con i suoi preventivi');
  await confirm.getByRole('button', { name: 'Annulla' }).click();
  expect(row(fake, 'clients', 'c2')).toBeTruthy();
  await page.getByRole('button', { name: 'Svuota Eliminati' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Svuota definitivamente' }).click();
  await expect.poll(() => row(fake, 'clients', 'c2') ?? null).toBeNull();
  expect(row(fake, 'clients', 'c1')).toBeTruthy();
});

test('baseline (migration not applied): deletion stays final after the undo window, the trash says so', async ({ context, page }) => {
  const fake = await install(context, false);
  await page.goto('/#/clienti');
  await expect(page.getByText(other).first()).toBeVisible();
  await deleteCustomer(page, other, /poi l’eliminazione sarà definitiva/);
  await expect.poll(() => row(fake, 'clients', 'c2') ?? null).toBeNull();
  expect(fake.calls.some(c => c.op !== 'select' && JSON.stringify(c).includes('deleted_at'))).toBe(false);
  await openTrash(page);
  await expect(page.getByText('Eliminati non ancora attivo')).toBeVisible();
  await expect(page.getByText('Nessun elemento eliminato')).toBeVisible();
});
