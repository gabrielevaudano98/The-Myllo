import { expect, test, type Page } from '@playwright/test';

// Synthetic SDK deliberately ignores cancellation, including during getSession.
// No network request is made to an auth service.
test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-01-01T10:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T10:01:00Z'));
  await page.route(/\/src\/integrations\/neon\/client\.ts(\?.*)?$/, route => route.fulfill({
    contentType: 'application/javascript',
    body: `
      const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
      let session = null;
      export const supabase = { auth: { onAuthStateChange: () => ({
        data: { subscription: { unsubscribe() {} } }
      }) } };
      export const neonAuth = {
        signIn: { email: async ({ email }, { signal }) => {
          const root = document.documentElement.dataset;
          root.attempts = String(Number(root.attempts || 0) + 1);
          signal.addEventListener('abort', () => { root.aborted = 'yes'; });
          const name = email.split('@')[0];
          if (name === 'invalid') return { error: { code: 'INVALID_EMAIL_OR_PASSWORD' } };
          if (name === 'late' || name === 'late-error') await delay(22000);
          if (name === 'late-error') return { error: { code: 'INVALID_PASSWORD' } };
          if (name === 'slow-read') await delay(15000);
          if (name === 'retry') await delay(5000);
          session = { user: { id: name } };
          return { error: null };
        }, magicLink: async ({ email, callbackURL, errorCallbackURL }, { signal }) => {
          const root = document.documentElement.dataset;
          root.magicRequests = String(Number(root.magicRequests || 0) + 1);
          root.magicCallback = new URL(callbackURL).searchParams.get('auth');
          root.magicErrorCallback = new URL(errorCallbackURL).searchParams.get('auth');
          return email.startsWith('unknown@') ? { error: { status: 404 } } : { error: null };
        }, social: async ({ disableRedirect }, { signal }) => {
          if (!disableRedirect || !signal) throw Error('Expected controlled redirect');
          document.documentElement.dataset.redirect = 'controlled';
          const scenario = new URLSearchParams(location.search).get('social');
          const urls = {
            valid: 'https://accounts.google.com/o/oauth2/v2/auth',
            lookalike: 'https://accounts.google.com.evil.example.invalid/',
            userinfo: 'https://attacker@accounts.google.com/',
            port: 'https://accounts.google.com:444/',
            http: 'http://accounts.google.com/',
            malformed: 'not-a-url'
          };
          if (scenario) return { data: { url: urls[scenario] } };
          await delay(22_000);
          return { data: { url: 'https://accounts.google.com/o/oauth2/v2/auth' } };
        } },
        requestPasswordReset: async () => {
          const root = document.documentElement.dataset;
          root.resetRequests = String(Number(root.resetRequests || 0) + 1);
          return { error: null };
        },
        getSession: async options => {
          const fresh = options?.query?.disableCookieCache === true &&
            options?.fetchOptions?.headers?.['X-Force-Fetch'] === 'true' &&
            options?.fetchOptions?.cache === 'no-store';
          const root = document.documentElement.dataset;
          root.freshRead = fresh ? 'yes' : 'no';
          root.sessionReads = String(Number(root.sessionReads || 0) + 1);
          const data = session;
          // Initial online and interactive reads would receive a stale SDK
          // identity without cache bypass. Routine offline/wake reads use the
          // cached local workspace policy and have separate DATA replay checks.
          if (!fresh && ((root.sessionReads === '1' && navigator.onLine) || data)) {
            return { data: { user: { id: 'stale-cache' } }, error: null };
          }
          if (root.nextSlowRead === 'yes') {
            root.nextSlowRead = 'started';
            options.fetchOptions.signal.addEventListener('abort', () => { root.backgroundAborted = 'yes'; });
            await delay(7000);
          }
          if (data) document.documentElement.dataset.read = data.user.id;
          if (data?.user.id === 'resume') {
            root.resumeReads = String(Number(root.resumeReads || 0) + 1);
            if (root.resumeReads !== '1') return { data: null, error: null };
            await delay(1000);
          }
          if (data?.user.id === 'slow-read') await delay(7000);
          return { data, error: null };
        }
      };
    `,
  }));
  await page.goto('/tests/visual/auth.html');
  await expect(page.getByRole('button', { name: 'Accedi', exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-fresh-read', 'yes');
});

async function submit(page: Page, name: string) {
  await page.locator('input[type=email]').fill(name + '@example.invalid');
  await page.locator('#access-password').fill('synthetic-only');
  await page.locator('button[type=submit]').click();
}

test('successful email login reads the session without a provider event', async ({ page }) => {
  await submit(page, 'valid');
  await expect(page.getByRole('heading', { name: 'Sessione valid' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-fresh-read', 'yes');
});

test('invalid credentials leave a usable form and a recovery action', async ({ page }) => {
  await submit(page, 'invalid');
  await expect(page.getByRole('alert')).toContainText('Email o password non corrette');
  await expect(page.getByRole('button', { name: 'Password dimenticata?' })).toBeEnabled();
  await expect(page.locator('input[type=email]')).toHaveValue('invalid@example.invalid');
  await submit(page, 'valid');
  await expect(page.getByRole('heading', { name: 'Sessione valid' })).toBeVisible();
});

for (const name of ['late', 'late-error', 'slow-read']) {
  test('timeout ignores stale ' + name + ' completion during a retry', async ({ page }) => {
    await submit(page, name);
    const root = page.locator('html');
    await page.locator('form').evaluate(form => (form as HTMLFormElement).requestSubmit());
    await expect(root).toHaveAttribute('data-attempts', '1');
    await page.clock.fastForward(15_000);
    if (name === 'slow-read') await expect(root).toHaveAttribute('data-read', name);
    await page.clock.fastForward(5_100);
    await expect(page.getByRole('alert')).toContainText('troppo tempo');
    await expect(root).toHaveAttribute('data-aborted', 'yes');
    await submit(page, 'retry');
    await page.clock.fastForward(2_500);
    await expect(page.locator('button[type=submit]')).toBeDisabled();
    await expect(page.getByRole('alert')).toHaveCount(0);
    if (name === 'late') await expect(root).not.toHaveAttribute('data-read', 'late');
    await page.clock.fastForward(3_000);
    await expect(page.getByRole('heading', { name: 'Sessione retry' })).toBeVisible();
    await expect(root).toHaveAttribute('data-attempts', '2');
  });
}

test('resuming a tab does not replace the interactive session check', async ({ page }) => {
  await submit(page, 'resume');
  await expect(page.locator('html')).toHaveAttribute('data-read', 'resume');
  await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
  await page.clock.fastForward(1100);
  await expect(page.getByRole('heading', { name: 'Sessione resume' })).toBeVisible();
});

test('expired social sign-in cannot navigate away from a retry', async ({ page }) => {
  const social = page.getByRole('button', { name: /Google/ });
  test.skip(!await social.count(), 'Requires VITE_AUTH_SOCIAL_PROVIDERS=google on the local test server');
  await social.click();
  await expect(page.locator('html')).toHaveAttribute('data-redirect', 'controlled');
  await page.clock.fastForward(20_100);
  await submit(page, 'retry');
  await page.clock.fastForward(5500);
  await expect(page.getByRole('heading', { name: 'Sessione retry' })).toBeVisible();
});


for (const scenario of ['lookalike', 'userinfo', 'port', 'http', 'malformed']) {
  test('social sign-in rejects authorization URL: ' + scenario, async ({ page }) => {
    const social = page.getByRole('button', { name: /Google/ });
    test.skip(!await social.count(), 'Requires VITE_AUTH_SOCIAL_PROVIDERS=google on the local test server');
    // Never let an unexpected navigation contact a real provider.
    let externalRequests = 0;
    const localOrigin = new URL(page.url()).origin;
    await page.route(url => url.origin !== localOrigin, async route => {
      if (route.request().isNavigationRequest()) externalRequests++;
      await route.abort();
    });
    await page.goto('/tests/visual/auth.html?social=' + scenario);
    await social.click();
    await expect(page.getByRole('alert')).toContainText('Non è stato possibile completare la richiesta');
    expect(externalRequests).toBe(0);
    await expect(social).toBeEnabled();
  });
}

test('social sign-in follows the exact approved authorization origin', async ({ page }) => {
  const social = page.getByRole('button', { name: /Google/ });
  test.skip(!await social.count(), 'Requires VITE_AUTH_SOCIAL_PROVIDERS=google on the local test server');
  await page.route('https://accounts.google.com/**', route => route.fulfill({ contentType: 'text/html', body: '<h1>Mock OAuth</h1>' }));
  await page.goto('/tests/visual/auth.html?social=valid');
  await social.click();
  await expect(page.getByRole('heading', { name: 'Mock OAuth' })).toBeVisible();
});

test('magic link error offers a neutral manual recovery and a password alternative without sending anything', async ({ page }) => {
  const magic = page.getByRole('button', { name: 'Accedi con un link via email' });
  test.skip(!await magic.count(), 'Requires VITE_AUTH_MAGIC_LINK=true on the local test server');
  await page.goto('/tests/visual/auth.html?auth=magic-error&error=INVALID_TOKEN');
  const root = page.locator('html');
  await expect(page.getByRole('alert')).toContainText('Non è stato possibile usare il link');
  await expect(page.getByRole('alert')).toBeFocused();
  await expect(page.getByRole('button', { name: 'Richiedi un nuovo link' })).toBeEnabled();
  expect(new URL(page.url()).searchParams.has('error')).toBe(false);
  await expect(page.getByRole('button', { name: 'Accedi con la password' })).toBeEnabled();
  await expect(root).not.toHaveAttribute('data-magic-requests', /.+/);
  await page.getByRole('button', { name: 'Accedi con la password' }).click();
  await expect(page.getByRole('button', { name: 'Accedi', exact: true })).toBeEnabled();
});

test('magic link uses a distinct error callback and cooldown survives changing modes', async ({ page }) => {
  const magic = page.getByRole('button', { name: 'Accedi con un link via email' });
  test.skip(!await magic.count(), 'Requires VITE_AUTH_MAGIC_LINK=true on the local test server');
  const root = page.locator('html');
  await magic.click();
  await page.locator('input[type=email]').fill('unknown@example.invalid');
  await page.getByRole('button', { name: 'Invia il link' }).click();
  await expect(root).toHaveAttribute('data-magic-requests', '1');
  await expect(root).toHaveAttribute('data-magic-callback', 'callback');
  await expect(root).toHaveAttribute('data-magic-error-callback', 'magic-error');
  await expect(page.getByRole('status')).toContainText('Se esiste un account associato');
  await page.getByRole('button', { name: 'Accedi con la password' }).click();
  await page.getByRole('button', { name: 'Password dimenticata?' }).click();
  // A different channel is available; returning to magic must retain its cooldown.
  await expect(page.getByRole('button', { name: 'Invia le istruzioni' })).toBeEnabled();
  await page.getByRole('button', { name: 'Torna all’accesso' }).click();
  await magic.click();
  await expect(page.locator('input[type=email]')).toHaveValue('unknown@example.invalid');
  await expect(page.locator('button[type=submit]')).toBeDisabled();
  await page.locator('form').evaluate(form => (form as HTMLFormElement).requestSubmit());
  await expect(root).toHaveAttribute('data-magic-requests', '1');
  await page.clock.fastForward(61_000);
  await page.getByRole('button', { name: 'Invia il link' }).click();
  await expect(root).toHaveAttribute('data-magic-requests', '2');
});


test('interactive sign-in cancels a stale background session read even if the SDK ignores abort', async ({ page }) => {
  const root = page.locator('html');
  await root.evaluate(el => { (el as HTMLElement).dataset.nextSlowRead = 'yes'; window.dispatchEvent(new Event('pageshow')); });
  await expect(root).toHaveAttribute('data-next-slow-read', 'started');
  const reads = await root.getAttribute('data-session-reads');
  await page.evaluate(() => { window.dispatchEvent(new Event('online')); window.dispatchEvent(new Event('pageshow')); });
  await expect(root).toHaveAttribute('data-session-reads', reads!);
  await expect(root).not.toHaveAttribute('data-background-aborted', 'yes');
  await submit(page, 'valid');
  await expect(root).toHaveAttribute('data-background-aborted', 'yes');
  await expect(page.getByRole('heading', { name: 'Sessione valid' })).toBeVisible();
  await page.clock.fastForward(8000);
  await expect(page.getByRole('heading', { name: 'Sessione valid' })).toBeVisible();
});


test('offline bootstrap and its ordinary wake retain the cached restoration policy', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'onLine', { configurable: true,
      get: () => document.documentElement?.dataset.testOnline === 'yes' });
  });
  await page.goto('/tests/visual/auth.html');
  const root = page.locator('html');
  await expect(page.getByRole('button', { name: 'Accedi', exact: true })).toBeVisible();
  await expect(root).toHaveAttribute('data-fresh-read', 'no');
  const reads = Number(await root.getAttribute('data-session-reads'));
  await root.evaluate(el => {
    (el as HTMLElement).dataset.testOnline = 'yes';
    window.dispatchEvent(new Event('online'));
  });
  await expect.poll(async () => Number(await root.getAttribute('data-session-reads'))).toBeGreaterThan(reads);
  await expect(root).toHaveAttribute('data-fresh-read', 'no');
  // An explicit successful login after resume must still force a fresh read.
  await submit(page, 'valid');
  await expect(page.getByRole('heading', { name: 'Sessione valid' })).toBeVisible();
  await expect(root).toHaveAttribute('data-fresh-read', 'yes');
});
