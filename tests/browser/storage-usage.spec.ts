import { expect, test, type BrowserContext } from '@playwright/test';

const scope = 'synthetic-storage-usage';
const fixtureUrl = '/tests/visual/offline-recovery.html';

async function installSyntheticSession(context: BrowserContext) {
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
    if (url.hostname === '127.0.0.1' && url.port === '4179' && !url.pathname.startsWith('/api/')) return route.continue();
    if (url.hostname === 'auth.example.invalid') {
      const headers = {
        'Access-Control-Allow-Origin': 'http://127.0.0.1:4179', 'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS',
      };
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (route.request().method() === 'GET' && /\/get-session\/?$/.test(url.pathname)) {
        return route.fulfill({ status: 200, headers, json: {
          user: { id: scope, name: 'Synthetic account', email: 'storage@example.invalid', emailVerified: true, createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z' },
          session: { id: 'synthetic-session', userId: scope, token: 'synthetic-token', expiresAt: '2099-01-01T00:00:00.000Z', createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z' },
        } });
      }
    }
    return route.abort();
  });
  await context.addInitScript(() => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false }));
}

async function seed(context: BrowserContext) {
  const page = await context.newPage();
  await page.goto(fixtureUrl);
  await page.waitForFunction(() => !!(window as any).offlineRecovery);
  await page.evaluate(async scope => { await (window as any).offlineRecovery.seed(scope); await (window as any).offlineRecovery.seedRebuildable(scope); }, scope);
  await page.close();
}

for (const withEstimate of [true, false]) {
  test(`storage panel ${withEstimate ? 'with' : 'without'} browser estimate keeps unsynced originals`, async ({ context, page }) => {
    await installSyntheticSession(context);
    await seed(context);
    await page.addInitScript(({ withEstimate }) => {
      Object.defineProperty(navigator, 'storage', { configurable: true, value: withEstimate ? { estimate: async () => ({ usage: 90 * 1024 * 1024, quota: 100 * 1024 * 1024 }) } : undefined });
    }, { withEstimate });
    await page.goto('/');
    await expect(page.getByText('Cliente sintetico archivio', { exact: true }).first()).toBeVisible();
    await page.getByRole('navigation', { name: 'Navigazione principale' }).getByRole('link', { name: 'Impostazioni' }).click();
    await page.getByRole('link', { name: 'Tema e spazio' }).click();

    const panel = page.getByTestId('storage-panel');
    await expect(panel).toBeVisible();
    if (withEstimate) {
      await expect(panel.getByTestId('storage-estimate')).toContainText('90%');
      await expect(panel.getByRole('status')).toContainText('Spazio quasi esaurito');
    } else {
      await expect(panel.getByTestId('storage-no-estimate')).toBeVisible();
    }
    await expect(panel.getByTestId('storage-local-only')).toContainText('(1)');
    await expect(panel).toContainText('Foto già salvate online');

    await panel.getByRole('button', { name: 'Libera spazio…' }).click();
    await expect(panel.getByTestId('storage-preview')).toContainText('Verrà eliminata 1 foto');
    await panel.getByRole('button', { name: 'Libera spazio', exact: true }).click();
    await expect(panel).toContainText('Liberati');
    await expect(panel.getByTestId('storage-local-only')).toContainText('(1)');
    await expect(panel.getByRole('button', { name: 'Libera spazio…' })).toHaveCount(0);
    await expect(panel.locator(':focus')).toContainText('Liberati');
  });
}
