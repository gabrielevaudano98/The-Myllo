import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Before the first customer link (legal phase 1): private/company choice, data agreement accepted by the
// Titolare with a checkbox that is never preselected, copy to keep. Auth and Data API are mocked.
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function mockNetwork(page: Page, baseURL: string, { acceptStatus = 200, missing = false } = {}) {
  const accepted: Record<string, unknown>[] = [];
  const cors = { 'Access-Control-Allow-Origin': baseURL, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
  await page.addInitScript(() => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true }));
  await page.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.protocol === 'blob:' || (url.origin === baseURL && !url.pathname.startsWith('/api/'))) return route.continue();
    if (url.hostname !== 'auth.example.invalid' && url.hostname !== 'data.example.invalid') return route.abort();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...cors, 'Access-Control-Allow-Headers': request.headers()['access-control-request-headers'] || '*' } });
    if (url.hostname === 'auth.example.invalid') {
      const at = '2025-01-01T00:00:00.000Z';
      return route.fulfill({ status: 200, headers: cors, json: {
        user: { id: 'fixture-user', name: 'Synthetic', email: 'link@example.invalid', emailVerified: true, createdAt: at, updatedAt: at },
        session: { id: 's', userId: 'fixture-user', token: 'synthetic-token', expiresAt: '2099-01-01T00:00:00.000Z', createdAt: at, updatedAt: at },
      } });
    }
    if (missing) return route.fulfill({ status: 404, headers: cors, json: { code: 'PGRST205', message: 'table not found' } });
    if (url.pathname.endsWith('/myllo_accept_agreement')) {
      const body = request.postDataJSON();
      accepted.push(body);
      if (acceptStatus !== 200) return route.fulfill({ status: acceptStatus, headers: cors, json: { code: '42501', message: 'MYLLO_FORBIDDEN' } });
      return route.fulfill({ status: 200, headers: cors, json: { version: body.p_version, accepted_at: '2026-12-22T21:30:00Z', accepted_by: 'fixture-user', text_sha256: body.p_text_sha256, controller: body.p_controller } });
    }
    return route.fulfill({ status: 200, headers: cors, json: [] });
  });
  return accepted;
}

async function audit(page: Page) {
  await page.waitForTimeout(400);
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(violations, JSON.stringify(violations.map(v => [v.id, v.nodes.map(n => n.target.join(' '))]))).toEqual([]);
}

for (const theme of ['light', 'dark']) {
  test(`the Titolare reads and accepts the agreement, then chooses who the customer is (${theme})`, async ({ page, baseURL }) => {
    const accepted = await mockNetwork(page, baseURL!);
    await page.goto(`/tests/visual/client-link-setup.html?theme=${theme}`);
    await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);
    await expect(page.getByText('Indica se il cliente è un privato o un’azienda.')).toBeVisible();
    await audit(page);

    await page.getByRole('button', { name: 'Leggi l’accordo' }).click();
    const dialog = page.getByRole('dialog', { name: 'Accordo sui dati dei clienti' });
    await expect(dialog).toContainText('Bozza per prove interne');
    await expect(dialog).toContainText('decisione (UE) 2021/915');
    const box = dialog.getByRole('checkbox', { name: /lo accetto per conto di Ditta Colori/ });
    await expect(box).not.toBeChecked();
    await expect(dialog.getByText('Bozza per prove interne')).toBeInViewport(); // the text opens from the top
    await dialog.getByRole('button', { name: 'Accetta l’accordo' }).click();
    await expect(dialog.getByRole('alert')).toHaveText('Per continuare spunta la casella.');
    expect(accepted).toHaveLength(0);
    await audit(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

    await box.check();
    await dialog.getByRole('button', { name: 'Accetta l’accordo' }).click();
    await expect(dialog).toHaveCount(0);
    expect(accepted).toEqual([{ p_workspace_id: 'ws', p_version: expect.stringMatching(/^dpa-/), p_text_sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
      p_controller: { name: 'Ditta Colori', address: 'Via Roma 1, Torino', vat: '01234567890', email: 'info@ditta.example' } }]);

    await page.getByRole('radio', { name: 'Privato' }).click();
    await expect(page.getByText(/diritto di recesso di 14 giorni/)).toBeVisible();
    await expect(page.getByText('Link pronto')).toBeVisible();
  });
}

test('incomplete profile comes first; a collaborator is sent to the Titolare', async ({ page, baseURL }) => {
  await mockNetwork(page, baseURL!);
  await page.goto('/tests/visual/client-link-setup.html?profile=missing');
  await expect(page.getByText('Manca: partita IVA.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Completa profilo' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Leggi l’accordo' })).toHaveCount(0);
  await page.goto('/tests/visual/client-link-setup.html?member=1');
  await expect(page.getByText(/Il Titolare deve accettare l’accordo/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Leggi l’accordo' })).toHaveCount(0);
});

test('settings section: a failed acceptance is explained, the copy can be downloaded after it', async ({ page, baseURL }) => {
  await mockNetwork(page, baseURL!, { acceptStatus: 403 });
  await page.goto('/tests/visual/client-link-setup.html?section=1');
  await page.getByRole('button', { name: 'Leggi e accetta' }).click();
  const dialog = page.getByRole('dialog', { name: 'Accordo sui dati dei clienti' });
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Accetta l’accordo' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Accordo non registrato');

  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await mockNetwork(page, baseURL!);
  await dialog.getByRole('button', { name: 'Accetta l’accordo' }).click();
  const section = page.getByRole('region', { name: 'Accordo sui dati dei clienti' });
  await expect(section).toContainText('Accettato il 22 dicembre 2026');
  await audit(page);
  const download = page.waitForEvent('download');
  await section.getByRole('button', { name: 'Scarica la copia' }).click();
  const text = readFileSync(await (await download).path(), 'utf8');
  expect(text).toContain('P. IVA 01234567890');
  expect(text).toContain('Allegato IV'.toUpperCase());
});

test('server without the migration: the section is not shown', async ({ page, baseURL }) => {
  await mockNetwork(page, baseURL!, { missing: true });
  await page.goto('/tests/visual/client-link-setup.html?section=1');
  await page.waitForTimeout(800);
  await expect(page.getByRole('region', { name: 'Accordo sui dati dei clienti' })).toHaveCount(0);
});
