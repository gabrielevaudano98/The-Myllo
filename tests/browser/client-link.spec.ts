import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Customer link panel in the professional's app (#57): state, «Aperto il», answers, «Revoca link».
// Auth and Data API are mocked; nothing else leaves the dev server. Synthetic data only.
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const share = {
  id: 's1', revision_id: 'r2', expires_at: '2099-01-15T23:00:00Z', revoked_at: null as string | null, created_by: 'fixture-user', created_at: '2026-12-01T10:00:00Z',
  first_opened_at: '2026-12-02T08:30:00Z', last_opened_at: '2026-12-03T17:00:00Z', open_count: 3,
};
const responses = [
  { id: 'a1', share_id: 's1', revision_id: 'r2', kind: 'accept', signer_name: 'Mario Rossi', created_at: '2026-12-04T09:00:00Z' },
  { id: 'a2', share_id: 's1', revision_id: 'r1', kind: 'question', message: 'Si può iniziare a febbraio?', created_at: '2026-12-01T12:00:00Z' },
];

async function mockNetwork(page: Page, baseURL: string, activity: () => { status: number; json: unknown }) {
  const calls: { fn: string; body: Record<string, unknown> }[] = [];
  const cors = { 'Access-Control-Allow-Origin': baseURL, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
  const state = { revoked: false };
  // Chromium reports offline in a loopback-only network namespace.
  await page.addInitScript(() => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true }));
  await page.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === baseURL && !url.pathname.startsWith('/api/')) return route.continue();
    if (url.hostname !== 'auth.example.invalid' && url.hostname !== 'data.example.invalid') return route.abort();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...cors, 'Access-Control-Allow-Headers': request.headers()['access-control-request-headers'] || '*' } });
    if (url.hostname === 'auth.example.invalid') {
      const at = '2025-01-01T00:00:00.000Z';
      return route.fulfill({ status: 200, headers: cors, json: {
        user: { id: 'fixture-user', name: 'Synthetic', email: 'link@example.invalid', emailVerified: true, createdAt: at, updatedAt: at },
        session: { id: 's', userId: 'fixture-user', token: 'synthetic-token', expiresAt: '2099-01-01T00:00:00.000Z', createdAt: at, updatedAt: at },
      } });
    }
    const fn = url.pathname.split('/').at(-1)!;
    calls.push({ fn, body: request.postDataJSON() ?? {} });
    if (fn === 'myllo_revoke_share') {
      state.revoked = true;
      return route.fulfill({ status: 200, headers: cors, json: { id: 's1', revoked_at: '2026-12-22T10:00:00Z' } });
    }
    const answer = activity();
    if (state.revoked && answer.status === 200) return route.fulfill({ status: 200, headers: cors, json: { shares: [{ ...share, revoked_at: '2026-12-22T10:00:00Z' }], responses } });
    return route.fulfill({ status: answer.status, headers: cors, json: answer.json });
  });
  return calls;
}

async function audit(page: Page) {
  await page.waitForTimeout(400);
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(violations, JSON.stringify(violations.map(v => [v.id, v.nodes.map(n => n.target.join(' '))]))).toEqual([]);
}

for (const theme of ['light', 'dark']) {
  test(`state, opening and answers, then revoke with confirmation (${theme})`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const calls = await mockNetwork(page, baseURL!, () => ({ status: 200, json: { shares: [share], responses } }));
    await page.goto(`/tests/visual/client-link.html?theme=${theme}`);
    const panel = page.getByRole('region', { name: 'Link per il cliente' });
    await expect(panel).toContainText('Link attivo, scade il 15 gennaio 2099');
    await expect(panel).toContainText('Aperto il 2 dic');
    await expect(panel).toContainText('3 aperture');
    const list = panel.getByRole('list', { name: 'Risposte del cliente' });
    await expect(list.getByRole('listitem').first()).toContainText('Accettato · Mario Rossi · 4 dic');
    await expect(list.getByRole('listitem').last()).toContainText('versione precedente');
    await expect(list).toContainText('Si può iniziare a febbraio?');
    const revoke = panel.getByRole('button', { name: 'Revoca link' });
    expect((await revoke.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await audit(page);

    await revoke.click();
    const dialog = page.getByRole('dialog', { name: 'Revocare il link?' });
    await audit(page);
    await dialog.getByRole('button', { name: 'Annulla' }).click();
    expect(calls.filter(c => c.fn === 'myllo_revoke_share')).toHaveLength(0);
    await revoke.click();
    await dialog.getByRole('button', { name: 'Revoca il link' }).click();
    await expect(panel).toContainText('Link revocato il 22 dic');
    await expect(panel.getByRole('status')).toContainText('il cliente non può più aprirlo');
    await expect(revoke).toHaveCount(0);
    expect(calls.filter(c => c.fn === 'myllo_revoke_share').map(c => c.body)).toEqual([{ p_share_id: 's1' }]);
  });
}

test('server without the customer area: nothing is shown', async ({ page, baseURL }) => {
  const calls = await mockNetwork(page, baseURL!, () => ({ status: 404, json: { code: 'PGRST202', message: 'function not found' } }));
  await page.goto('/tests/visual/client-link.html');
  await expect.poll(() => calls.length).toBeGreaterThan(0);
  await page.waitForTimeout(300);
  await expect(page.getByRole('region', { name: 'Link per il cliente' })).toHaveCount(0);
});
