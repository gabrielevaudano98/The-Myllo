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
        }, social: async ({ disableRedirect }, { signal }) => {
          if (!disableRedirect || !signal) throw Error('Expected controlled redirect');
          document.documentElement.dataset.redirect = 'controlled';
          await delay(22_000);
          return { data: { url: 'https://oauth.example.invalid/' } };
        } },
        getSession: async options => {
          const data = session;
          if (data) document.documentElement.dataset.read = data.user.id;
          if (data?.user.id === 'resume') {
            if (!options?.fetchOptions?.signal) return { data: null, error: null };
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
});

async function submit(page: Page, name: string) {
  await page.locator('input[type=email]').fill(name + '@example.invalid');
  await page.locator('#access-password').fill('synthetic-only');
  await page.locator('button[type=submit]').click();
}

test('successful email login reads the session without a provider event', async ({ page }) => {
  await submit(page, 'valid');
  await expect(page.getByRole('heading', { name: 'Sessione valid' })).toBeVisible();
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
