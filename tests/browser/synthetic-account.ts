import type { Page } from '@playwright/test';

export const SYNTHETIC_ACCOUNT = 'synthetic-rich-text';
const timestamp = '2025-01-01T00:00:00.000Z';

/** The whole local app with a synthetic signed-in account. Never sends a request to an actual provider. */
export async function mockSyntheticAccount(page: Page, baseURL: string | undefined) {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    const req = route.request();
    if (['blob:', 'data:'].includes(url.protocol)) return route.continue();
    if (url.origin === baseURL && !url.pathname.startsWith('/api/')) return route.continue();
    if (url.hostname === 'auth.example.invalid') {
      const headers = {
        'Access-Control-Allow-Origin': baseURL!,
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Allow-Headers': req.headers()['access-control-request-headers'] || '*',
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
      };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (req.method() === 'GET' && /\/get-session\/?$/.test(url.pathname)) {
        return route.fulfill({ status: 200, headers, json: {
          user: { id: SYNTHETIC_ACCOUNT, name: 'Account sintetico', email: 'template@example.invalid', emailVerified: true, createdAt: timestamp, updatedAt: timestamp },
          session: { id: 'synthetic-session', userId: SYNTHETIC_ACCOUNT, token: 'synthetic-token', expiresAt: '2099-01-01T00:00:00.000Z', createdAt: timestamp, updatedAt: timestamp },
        } });
      }
    }
    return route.abort();
  });
}

/** Opens the app offline on a synthetic archive kept on the device. */
export async function openSyntheticApp(page: Page, hash: string) {
  await page.addInitScript(() => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false }));
  // The archive is seeded, so a failed real first fetch is not misrepresented as an empty collection.
  await page.goto('/tests/visual/offline-recovery.html');
  await page.waitForFunction(() => !!window.offlineRecovery);
  await page.evaluate(scope => window.offlineRecovery.seed(scope), SYNTHETIC_ACCOUNT);
  await page.goto(hash);
}
