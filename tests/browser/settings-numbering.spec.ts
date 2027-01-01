import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Impostazioni › Numerazione (0019). Auth and Data API are mocked; the rules of the server are proven in SQL.
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const START = { prefix: '', layout: 'number', separator: '/', digits: 1, restart: 'never', next: 16 };

type Mode = 'ok' | 'missing' | 'down' | 'taken';
async function open(page: Page, baseURL: string, query = '') {
  const server = { value: { ...START }, mode: 'ok' as Mode, saves: [] as Record<string, unknown>[], hold: null as Promise<void> | null };
  const cors = { 'Access-Control-Allow-Origin': baseURL, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
  await page.clock.setFixedTime(new Date('2026-12-28T10:00:00Z'));
  await page.addInitScript(() => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true }));
  await page.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.protocol === 'blob:' || url.protocol === 'data:' || (url.origin === baseURL && !url.pathname.startsWith('/api/'))) return route.continue();
    if (!['auth.example.invalid', 'data.example.invalid'].includes(url.hostname)) return route.abort();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...cors, 'Access-Control-Allow-Headers': request.headers()['access-control-request-headers'] || '*' } });
    const reply = (status: number, json: unknown) => route.fulfill({ status, headers: cors, json });
    if (url.hostname === 'auth.example.invalid') {
      const at = '2025-01-01T00:00:00.000Z';
      return reply(200, { user: { id: 'fixture-user', name: 'Synthetic', email: 'n@example.invalid', emailVerified: true, createdAt: at, updatedAt: at },
        session: { id: 's', userId: 'fixture-user', token: 'synthetic-token', expiresAt: '2099-01-01T00:00:00.000Z', createdAt: at, updatedAt: at } });
    }
    const read = url.pathname.endsWith('/myllo_quote_numbering');
    const write = url.pathname.endsWith('/myllo_set_quote_numbering');
    if (!read && !write) return reply(200, []);
    if (read && server.hold) await server.hold;
    if (server.mode === 'missing') return reply(404, { code: 'PGRST202', message: 'function not found' });
    if (server.mode === 'down') return reply(503, { message: 'unavailable' });
    if (write) {
      const body = request.postDataJSON();
      server.saves.push(body);
      if (server.mode === 'taken') return reply(400, { code: 'MY409', message: 'MYLLO_QUOTE_NUMBER_TAKEN', details: '16' });
      server.value = { prefix: body.p_prefix, layout: body.p_layout, separator: body.p_separator, digits: body.p_digits, restart: body.p_restart, next: body.p_next ?? server.value.next };
    }
    return reply(200, server.value);
  });
  await page.goto(`/tests/visual/regression.html?view=settings-router&workspace=ws_fixture-user${query}#/impostazioni/numerazione`);
  return server;
}
const code = (page: Page) => page.locator('.numbering-code');
const audit = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(violations, JSON.stringify(violations.map(v => [v.id, v.nodes.map(n => n.target.join(' '))]))).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
};

test('the next code follows every choice and is saved as shown', async ({ page, baseURL }) => {
  const server = await open(page, baseURL!);
  await expect(code(page)).toHaveText('16');
  await expect(page.getByRole('radio', { name: 'Mai' })).toHaveCount(0); // a plain number cannot start again
  await page.getByRole('radio', { name: /^Anno e numero/ }).check();
  await expect(code(page)).toHaveText('2026/16');
  await expect(page.getByText('Dal 1° gennaio si riparte da 2027/1.')).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Ogni anno' })).toBeChecked();
  // The examples are what one compares: none is cut.
  expect(await page.locator('.numbering-example').evaluateAll(nodes => nodes.filter(n => n.scrollWidth > n.clientWidth).length)).toBe(0);
  await page.getByRole('button', { name: 'Salva' }).click();
  await expect(page.getByText(/^Salvato · /)).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused(); // «Salva» is gone
  await expect(page.getByRole('button', { name: 'Salva' })).toHaveCount(0);
  expect(server.saves[0]).toMatchObject({ p_workspace_id: 'ws_fixture-user', p_layout: 'year_number', p_restart: 'year', p_next: null });

  await page.getByLabel('Prossimo numero').fill('84');
  await page.getByLabel('Testo iniziale').fill('PREV-');
  await page.getByLabel('Zeri davanti').selectOption('3');
  await page.getByLabel('Segno tra anno e numero').selectOption('-');
  await expect(code(page)).toHaveText('PREV-2026-084');
  await audit(page);
  await page.getByRole('button', { name: 'Salva' }).click();
  await expect(page.getByText(/^Salvato · /)).toBeVisible();
  expect(server.saves[1]).toMatchObject({ p_prefix: 'PREV-', p_digits: 3, p_separator: '-', p_next: 84 });
  await expect(page.getByLabel('Prossimo numero')).toHaveValue('84');

  // The index tells it too.
  await page.locator('.settings-head').getByRole('button', { name: 'Impostazioni' }).click();
  await expect(page.getByRole('link', { name: /^Numerazione/ })).toContainText('Prossimo PREV-2026-084');
});

test('wrong and used numbers are explained on the field', async ({ page, baseURL }) => {
  const server = await open(page, baseURL!, '&theme=dark');
  const next = page.getByLabel('Prossimo numero');
  await next.fill('0');
  await expect(page.getByText('Scrivi un numero intero da 1 in su.')).toBeVisible();
  await expect(code(page)).toHaveText('16');
  await page.getByRole('button', { name: 'Salva' }).click();
  await expect(next).toBeFocused();
  expect(server.saves).toHaveLength(0);

  server.mode = 'taken';
  await next.fill('3');
  await page.getByRole('button', { name: 'Salva' }).click();
  await expect(page.getByText('Il codice 3 è già di un altro preventivo. Il primo numero libero è 16.')).toBeVisible();
  await expect(next).toBeFocused();
  await audit(page);
  await page.getByRole('button', { name: 'Scarta' }).click();
  await expect(next).toHaveValue('16');
  await expect(page.getByText(/è già di un altro preventivo/)).toHaveCount(0);
});

test('unsaved choices ask before leaving; a failed save keeps them', async ({ page, baseURL }) => {
  const server = await open(page, baseURL!);
  await page.getByRole('radio', { name: /^Anno, mese e numero/ }).check();
  await expect(code(page)).toHaveText('2026/12-16');
  server.mode = 'down';
  await page.getByRole('button', { name: 'Salva' }).click();
  await expect(page.getByText('Le tue scelte sono ancora qui.')).toBeVisible();
  await expect(code(page)).toHaveText('2026/12-16');
  await page.locator('.settings-head').getByRole('button', { name: 'Impostazioni' }).click();
  await expect(page.getByRole('alertdialog', { name: 'Uscire senza salvare?' })).toBeVisible();
});

test('a server without the choice says so', async ({ page, baseURL }) => {
  const server = await open(page, baseURL!);
  server.mode = 'missing';
  await page.reload();
  await expect(page.getByText(/non è ancora disponibile/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Salva' })).toHaveCount(0);
});

test('the search leads to a field, also while the numbering is still on its way', async ({ page, baseURL }) => {
  const server = await open(page, baseURL!);
  await expect(code(page)).toHaveText('16');
  let release = () => {};
  server.hold = new Promise<void>(resolve => { release = resolve; });
  await page.goto('/tests/visual/regression.html?view=settings-router&workspace=ws_fixture-user#/impostazioni');
  await page.reload();
  await page.getByRole('searchbox').fill('zeri');
  await page.getByRole('link', { name: /^Zeri davanti/ }).click();
  await expect(page.getByRole('status', { name: 'Caricamento della numerazione' })).toBeVisible();
  release();
  await expect(page.getByLabel('Zeri davanti')).toBeFocused();
});
