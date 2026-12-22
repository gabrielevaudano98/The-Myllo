import { expect, test } from '@playwright/test';

// Sign-in -> sign-out round trip through the real SessionProvider with a synthetic auth client (#35).
// The stub keeps the session in sessionStorage so the reload that follows a confirmed sign-out starts logged out.
test.beforeEach(async ({ page }) => {
  await page.route(/\/src\/integrations\/neon\/client\.ts(\?.*)?$/, route => route.fulfill({
    contentType: 'application/javascript',
    body: `
      const read = () => { const id = sessionStorage.getItem('synthetic-user'); return id ? { user: { id } } : null; };
      export const dataApi = { auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } };
      export const neonAuth = {
        signIn: { email: async ({ email }) => { sessionStorage.setItem('synthetic-user', email.split('@')[0]); return { error: null }; } },
        signOut: async () => {
          if (sessionStorage.getItem('fail-sign-out') === 'yes') return { error: { code: 'NETWORK' } };
          sessionStorage.removeItem('synthetic-user');
          sessionStorage.setItem('signed-out-calls', String(Number(sessionStorage.getItem('signed-out-calls') || 0) + 1));
          return { error: null };
        },
        getSession: async () => ({ data: read(), error: null }),
      };
    `,
  }));
  await page.goto('/tests/visual/logout.html');
  await expect(page.getByRole('button', { name: 'Accedi', exact: true })).toBeVisible();
});

async function signIn(page: import('@playwright/test').Page) {
  await page.locator('input[type=email]').fill('synthetic@example.invalid');
  await page.locator('#access-password').fill('synthetic-only');
  await page.locator('button[type=submit]').click();
  await expect(page.getByRole('heading', { name: 'Sessione synthetic' })).toBeVisible();
}

test('logout ends the session, reloads to the login form and a reload stays logged out', async ({ page }) => {
  await signIn(page);
  await page.getByRole('button', { name: 'Esci dall’account' }).click();
  await expect(page.getByRole('button', { name: 'Accedi', exact: true })).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('signed-out-calls'))).toBe('1');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Accedi', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Sessione/ })).toHaveCount(0);
});

test('a failed server sign-out does not pretend the user is logged out', async ({ page }) => {
  await signIn(page);
  await page.evaluate(() => sessionStorage.setItem('fail-sign-out', 'yes'));
  await page.getByRole('button', { name: 'Esci dall’account' }).click();
  await page.waitForTimeout(300);
  await expect(page.getByRole('heading', { name: 'Sessione synthetic' })).toBeVisible();
});

test('«Esci senza salvare» gives up the unsaved work and asks only once', async ({ page }) => {
  let browserQuestions = 0;
  page.on('dialog', dialog => { browserQuestions++; void dialog.accept(); });
  await signIn(page);
  await page.getByRole('button', { name: 'Modifica' }).click();
  await page.getByRole('button', { name: 'Esci dall’account' }).click();
  expect(await page.evaluate(() => sessionStorage.getItem('draft-given-up'))).toBeNull();
  await page.getByRole('button', { name: 'Esci senza salvare' }).click();
  await expect(page.getByRole('button', { name: 'Accedi', exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('signed-out-calls'))).toBe('1');
  expect(await page.evaluate(() => sessionStorage.getItem('draft-given-up'))).toBe('yes');
  await page.waitForTimeout(300);
  expect(browserQuestions).toBe(0);
});
