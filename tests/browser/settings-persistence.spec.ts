import { readFileSync } from 'node:fs';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';

// #45: persistence of company settings across reload, offline-queued then synced, QR/URL validation and
// the displayed version, in the real app against a mocked backend. Synthetic data only; real staging is a manual check.
const scope = 'synthetic-settings';
const pkgVersion = (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version;

interface Remote { settings: Record<string, unknown> | null; upserts: number; failUpserts: number; failStatus: number; lastStatus: number }

async function installBackend(context: BrowserContext, online: boolean) {
  const origin = new URL(test.info().project.use.baseURL!).origin;
  const remote: Remote = { settings: null, upserts: 0, failUpserts: 0, failStatus: 503, lastStatus: 0 };
  await context.addInitScript(isOnline => {
    const w = window as unknown as { settingsProbe: { online: boolean } };
    // The flag survives reloads of the same tab so that a reload while offline stays offline.
    w.settingsProbe = { online: (sessionStorage.getItem('probe-online') ?? String(isOnline)) === 'true' };
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => w.settingsProbe.online });
  }, online);
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue();
    const auth = url.hostname === 'auth.example.invalid';
    const data = url.hostname === 'data.example.invalid';
    if (!auth && !data) return route.abort();
    const headers = {
      'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': request.headers()['access-control-request-headers'] || '*',
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
    };
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const respond = (json: unknown, status = 200) => route.fulfill({ status, headers, json });
    if (auth && method === 'GET' && /\/get-session\/?$/.test(url.pathname)) {
      const t = '2025-01-01T00:00:00.000Z';
      return respond({
        user: { id: scope, name: 'Synthetic account', email: 'settings@example.invalid', emailVerified: true, createdAt: t, updatedAt: t },
        session: { id: 'synthetic-session', userId: scope, token: 'synthetic-token', expiresAt: '2099-01-01T00:00:00.000Z', createdAt: t, updatedAt: t },
      });
    }
    if (!data) return route.abort();
    const table = url.pathname.split('/').at(-1);
    if (table === 'company_settings' && method === 'POST') {
      if (remote.failUpserts > 0) { remote.failUpserts--; return respond({ code: 'XX000', message: 'synthetic server failure' }, remote.failStatus); }
      remote.upserts++;
      const row = request.postDataJSON() as { settings: Record<string, unknown> };
      remote.settings = row.settings;
      return respond(row, 201);
    }
    if (table === 'company_settings' && method === 'GET') return respond({ settings: remote.settings });
    if (method === 'GET') return respond([]);
    return route.abort();
  });
  return remote;
}

async function openSettings(page: Page, slug = 'azienda', title = 'Dati aziendali') {
  await page.goto(`/#/impostazioni/${slug}`);
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
}

const setOnline = (page: Page, value: boolean) => page.evaluate(v => {
  (window as unknown as { settingsProbe: { online: boolean } }).settingsProbe.online = v;
  sessionStorage.setItem('probe-online', String(v));
  window.dispatchEvent(new Event(v ? 'online' : 'offline'));
}, value);

test('online: company data edited, saved, synced and still there after a reload', async ({ context, page }) => {
  const remote = await installBackend(context, true);
  await openSettings(page);
  const company = page.getByRole('form', { name: 'Dati aziendali' });
  await company.getByRole('textbox', { name: /Ragione sociale/ }).fill('Bottega persistente');
  await company.getByRole('textbox', { name: /Email o PEC/ }).fill('info@example.invalid');
  await company.getByRole('button', { name: 'Salva', exact: true }).click();
  await expect(company.getByRole('status').filter({ hasText: /Salvato/ })).toBeVisible();
  await expect.poll(() => remote.upserts).toBe(1);
  expect(remote.settings).toMatchObject({ name: 'Bottega persistente', email: 'info@example.invalid' });

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Dati aziendali', level: 1 })).toBeVisible();
  await expect(company.getByRole('textbox', { name: /Ragione sociale/ })).toHaveValue('Bottega persistente');
  await expect(company.getByRole('textbox', { name: /Email o PEC/ })).toHaveValue('info@example.invalid');
  await expect(company.getByRole('button', { name: 'Salva', exact: true })).toBeDisabled();
  expect(remote.upserts).toBe(1);
});

test('offline: save is queued locally, survives a reload, then syncs once when the network is back', async ({ context, page }) => {
  const remote = await installBackend(context, true);
  await openSettings(page);
  await setOnline(page, false);
  const company = page.getByRole('form', { name: 'Dati aziendali' });
  await company.getByRole('textbox', { name: /Ragione sociale/ }).fill('Bottega offline');
  await company.getByRole('button', { name: 'Salva', exact: true }).click();
  await expect(company.getByRole('status')).toContainText(/Salvato offline/);
  expect(remote.upserts).toBe(0);

  await page.reload();
  await expect(company.getByRole('textbox', { name: /Ragione sociale/ })).toHaveValue('Bottega offline');
  expect(remote.upserts).toBe(0);

  await setOnline(page, true);
  await expect.poll(() => remote.upserts, { timeout: 20_000 }).toBe(1);
  expect(remote.settings).toMatchObject({ name: 'Bottega offline' });
  await page.reload();
  await expect(company.getByRole('textbox', { name: /Ragione sociale/ })).toHaveValue('Bottega offline');
  expect(remote.upserts).toBe(1);
});

test('QR address: invalid values are refused and not saved, a valid one is normalised and persisted', async ({ context, page }) => {
  const remote = await installBackend(context, true);
  await openSettings(page, 'pdf', 'Condizioni e QR del PDF');
  const pdf = page.getByRole('form', { name: 'Condizioni e QR del PDF' });
  const site = pdf.getByRole('textbox', { name: /Sito web per il QR code/ });
  const save = pdf.getByRole('button', { name: /^Salva/ });
  for (const bad of ['ftp://esempio.invalid', 'javascript:alert(1)', 'due parole.it']) {
    await site.fill(bad);
    await site.blur();
    await expect(site).toHaveAttribute('aria-invalid', 'true');
    await save.click();
    await expect(site).toBeFocused();
  }
  expect(remote.upserts).toBe(0);
  await site.fill('esempio.invalid/preventivi');
  await expect(site).not.toHaveAttribute('aria-invalid', 'true');
  await expect(pdf.getByRole('group', { name: 'Anteprima piè di pagina del PDF' })).toContainText('esempio.invalid/preventivi');
  await save.click();
  await expect(pdf.getByRole('status').filter({ hasText: /Salvato/ })).toBeVisible();
  await page.reload();
  await expect(pdf.getByRole('textbox', { name: /Sito web per il QR code/ })).toHaveValue(/esempio\.invalid\/preventivi/);
});

test('the version shown in Informazioni is the package.json version', async ({ context, page }) => {
  await installBackend(context, true);
  await openSettings(page, 'app', 'Aspetto e spazio');
  await expect(page.getByTestId('app-version')).toContainText(`v${pkgVersion}`);
});

for (const status of [503, 401, 422]) {
  test(`#47 remote ${status} on sync: local save is kept, never shown as synced, input intact`, async ({ context, page }) => {
    const remote = await installBackend(context, true);
    remote.failUpserts = 1000;
    remote.failStatus = status;
    await openSettings(page);
    const company = page.getByRole('form', { name: 'Dati aziendali' });
    const name = company.getByRole('textbox', { name: /Ragione sociale/ });
    await name.fill('Bottega con errore remoto');
    await company.getByRole('button', { name: 'Salva', exact: true }).click();
    await expect(company.getByRole('status').filter({ hasText: /Salvato/ })).toBeVisible();
    const sync = page.locator('[data-sync-state]');
    // Never "confirmed" while the server refuses; the state leaves "syncing" (no endless spinner).
    await expect(sync).not.toHaveAttribute('data-sync-state', /^(syncing|unknown)$/, { timeout: 20_000 });
    await expect(sync).not.toHaveAttribute('data-sync-state', 'confirmed');
    expect(remote.upserts).toBe(0);
    await expect(name).toHaveValue('Bottega con errore remoto');
    await page.reload();
    await expect(name).toHaveValue('Bottega con errore remoto');
    if (status === 422) {
      // A permanent rejection is parked as blocked until a manual retry, never retried blindly.
      await expect(sync).toHaveAttribute('data-sync-state', 'blocked');
      return;
    }
    // Server recovers: the queued change reaches it exactly once.
    remote.failUpserts = 0;
    await setOnline(page, false);
    await setOnline(page, true);
    await expect.poll(() => remote.upserts, { timeout: 30_000 }).toBe(1);
    expect(remote.settings).toMatchObject({ name: 'Bottega con errore remoto' });
  });
}
