import { expect, test, type Page } from '@playwright/test';

const fixtureUrl = '/tests/visual/account-security.html';
const calls = (page: Page) => page.evaluate(() => window.accountSecurityFixture.counts());
const panel = (page: Page) => page.locator('#security-card');
const device = (page: Page, name: string) => panel(page).locator('li').filter({ hasText: name });
const revoke = (page: Page, name: string) => device(page, name).getByRole('button', { name: 'Revoca accesso' });
const confirm = (page: Page) => page.getByRole('button', { name: 'Conferma revoca' });
const refresh = (page: Page) => page.getByRole('button', { name: 'Aggiorna elenco' });
const link = (page: Page) => page.getByRole('button', { name: 'Collega Google' });

async function openPanel(page: Page) {
  await panel(page).getByRole('button', { name: /Sicurezza dell/ }).click();
}
async function loaded(page: Page) {
  await expect(page.getByText('Questo dispositivo', { exact: true })).toBeVisible();
  await expect(device(page, 'Computer Windows')).toBeVisible();
  await expect(device(page, 'Dispositivo Android')).toBeVisible();
  await expect(refresh(page)).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.context().route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
    if (url.hostname === '127.0.0.1' && url.port === '4179' && !url.pathname.startsWith('/api/')) return route.continue();
    return route.abort();
  });
  await page.goto(fixtureUrl);
  await page.waitForFunction(() => !!window.accountSecurityFixture);
});

test('lists methods and devices, confirms single and other-device revocations, preserves current on reload and never renders tokens', async ({ page }) => {
  await openPanel(page);
  await loaded(page);
  await expect(page.getByText('Email e password', { exact: true })).toBeVisible();
  await expect(device(page, 'Mac').getByRole('button', { name: 'Revoca accesso' })).toHaveCount(0);
  await expect(device(page, 'Computer Windows')).toContainText(/2025/);
  expect(await page.locator('body').innerText()).not.toContain('fixture-only-not-a-real-token');
  await revoke(page, 'Computer Windows').click();
  await expect(confirm(page)).toBeVisible();
  await page.getByRole('button', { name: 'Annulla', exact: true }).click();
  expect((await calls(page)).revoke).toBe(0);
  await revoke(page, 'Computer Windows').click();
  await confirm(page).click();
  await expect(device(page, 'Computer Windows')).toHaveCount(0);
  await expect(device(page, 'Mac')).toContainText('Questo dispositivo');
  expect((await calls(page)).revoke).toBe(1);
  const freshReads = await calls(page);
  expect(freshReads.bypassReads).toBe(freshReads.session);
  expect(freshReads.forceFetchReads).toBe(freshReads.session);
  await page.getByRole('button', { name: 'Esci dagli altri dispositivi' }).click();
  await confirm(page).click();
  await expect(device(page, 'Dispositivo Android')).toHaveCount(0);
  expect((await calls(page)).revokeOthers).toBe(1);
  await expect(device(page, 'Mac')).toContainText('Questo dispositivo');
  await page.reload();
  await openPanel(page);
  await expect(device(page, 'Mac')).toContainText('Questo dispositivo');
  await expect(device(page, 'Computer Windows')).toHaveCount(0);
  await expect(device(page, 'Dispositivo Android')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Revoca accesso' })).toHaveCount(0);
  expect(await page.locator('body').innerText()).not.toContain('fixture-only-not-a-real-token');
  await page.screenshot({ path: test.info().outputPath('device-list-synthetic.png') });
});

test('revoke is rejected for a stale session identity, unverified email or old authentication; verified recent current session may retry', async ({ page }) => {
  await openPanel(page);
  await loaded(page);
  for (const options of [{ id: 'fixture-changed' }, { id: 'fixture-current', userId: 'fixture-other' }, { userId: 'fixture-user', verified: false }, { verified: true, age: 16 * 60_000 }]) {
    await revoke(page, 'Computer Windows').click();
    await page.evaluate(options => window.accountSecurityFixture.setSession(options), options);
    await confirm(page).click();
    await expect.poll(async () => (await calls(page)).revoke).toBe(0);
    await expect(page.getByText(/Accedi di nuovo|Verifica prima|accedi nuovamente/i).first()).toBeVisible();
    // Reset server state and reload confirmed session/list before next scenario.
    await page.evaluate(() => window.accountSecurityFixture.setSession({ id: 'fixture-current', userId: 'fixture-user', verified: true, age: 0 }));
    if (await page.getByRole('button', { name: 'Annulla', exact: true }).isVisible()) await page.getByRole('button', { name: 'Annulla', exact: true }).click();
    await refresh(page).click();
    await loaded(page);
  }
  await revoke(page, 'Computer Windows').click();
  await confirm(page).click();
  await expect(device(page, 'Computer Windows')).toHaveCount(0);
  expect((await calls(page)).revoke).toBe(1);
});

test('Google linking requires a newly verified matching identity and only announces a confirmed provider list', async ({ page }) => {
  await openPanel(page);
  await loaded(page);
  for (const options of [{ id: 'fixture-changed' }, { id: 'fixture-current', userId: 'fixture-other' }, { userId: 'fixture-user', verified: false }, { verified: true, age: 16 * 60_000 }]) {
    await page.evaluate(options => window.accountSecurityFixture.setSession(options), options);
    await link(page).click();
    await expect(page.getByText(/Accedi di nuovo|Verifica prima|accedi nuovamente/i).first()).toBeVisible();
    expect((await calls(page)).link).toBe(0);
    await page.evaluate(() => window.accountSecurityFixture.setSession({ id: 'fixture-current', userId: 'fixture-user', verified: true, age: 0 }));
    await refresh(page).click();
    await loaded(page);
  }
  await link(page).click();
  await expect(page.getByText('Google', { exact: true })).toBeVisible();
  await expect(link(page)).toHaveCount(0);
  expect((await calls(page)).link).toBe(1);
  expect((await calls(page)).safeLinkRequests).toBe(1);
  expect(await page.locator('body').innerText()).not.toContain('fixture-only-not-a-real-token');
});

test('list rejection and timeout leave actions unavailable; a late response from a timed-out request cannot overwrite the refreshed list', async ({ page }) => {
  await page.evaluate(() => window.accountSecurityFixture.setListMode('reject'));
  await openPanel(page);
  await expect(page.getByText(/Non riesco a leggere le sessioni|sessioni non disponibili|elenco non disponibile/i).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Revoca accesso' })).toHaveCount(0);
  await page.evaluate(() => window.accountSecurityFixture.setListMode('hold'));
  await page.clock.install();
  const previous = (await calls(page)).list;
  await refresh(page).click();
  await expect.poll(async () => (await calls(page)).list).toBeGreaterThan(previous);
  await page.clock.fastForward(21_000);
  await expect(page.getByText(/troppo tempo/i).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Revoca accesso' })).toHaveCount(0);
  // The pending list snapshot contains the old devices. The fresh request
  // returns a deliberately missing current session; resolving the old list
  // afterward must not re-enable any device action.
  await page.evaluate(() => { window.accountSecurityFixture.setListMode('success'); window.accountSecurityFixture.setCurrentMissing(true); });
  await refresh(page).click();
  await expect(refresh(page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Revoca accesso' })).toHaveCount(0);
  await page.evaluate(() => window.accountSecurityFixture.resolveList());
  await expect(page.getByRole('button', { name: 'Revoca accesso' })).toHaveCount(0);
  await page.evaluate(() => window.accountSecurityFixture.setCurrentMissing(false));
  await refresh(page).click();
  await loaded(page);
});


test('provider rejection or unchanged device list is not announced as a successful revocation', async ({ page }) => {
  await openPanel(page);
  await loaded(page);
  for (const mode of ['false', 'unchanged'] as const) {
    await page.evaluate(mode => window.accountSecurityFixture.setRevokeMode(mode), mode);
    await revoke(page, 'Computer Windows').click();
    await confirm(page).click();
    await expect(refresh(page)).toBeVisible();
    await expect(page.getByText('Accesso revocato.', { exact: true })).toHaveCount(0);
    await expect(page.getByText(/revoca non|impossibile revocare|revoca rifiutata|revoca.*non confermata|Non riesco a confermare la revoca/i).first()).toBeVisible();
    if (await page.getByRole('button', { name: 'Annulla', exact: true }).isVisible()) await page.getByRole('button', { name: 'Annulla', exact: true }).click();
    await refresh(page).click();
    await loaded(page);
  }
  expect((await calls(page)).revoke).toBe(2);
});


test('link request without a confirmed provider or with an unsafe redirect does not announce success or navigate', async ({ page }) => {
  await openPanel(page);
  await loaded(page);
  for (const mode of ['unconfirmed', 'unsafe'] as const) {
    await page.evaluate(mode => window.accountSecurityFixture.setLinkMode(mode), mode);
    await link(page).click();
    await expect(refresh(page)).toBeVisible();
    await expect(page.getByText('Google collegato. Ora puoi accedere con Google.', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Google', { exact: true })).toHaveCount(0);
    expect(new URL(page.url()).pathname).toBe(fixtureUrl);
  }
  expect((await calls(page)).link).toBe(2);
  expect((await calls(page)).safeLinkRequests).toBe(2);
});


test('mixed ownership in session or method records is rejected without revealing account details', async ({ page }) => {
  await openPanel(page);
  await loaded(page);
  for (const owner of ['session', 'account'] as const) {
    await page.evaluate(owner => window.accountSecurityFixture.setMixedOwner(owner), owner);
    await refresh(page).click();
    await expect(page.getByText('Non riesco a leggere le sessioni.', { exact: false })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Revoca accesso' })).toHaveCount(0);
    await expect(link(page)).toHaveCount(0);
    await expect(device(page, 'Computer Windows')).toHaveCount(0);
  }
  await page.evaluate(() => window.accountSecurityFixture.setMixedOwner('none'));
  await refresh(page).click();
  await loaded(page);
  expect((await calls(page)).revoke + (await calls(page)).link).toBe(0);
});

test('a timed-out fresh identity check cannot dispatch a late mutation after retry', async ({ page }) => {
  await openPanel(page);
  await loaded(page);
  await page.clock.install();
  await revoke(page, 'Computer Windows').click();
  await page.evaluate(() => window.accountSecurityFixture.setSessionMode('hold'));
  const previous = (await calls(page)).session;
  await confirm(page).click();
  await expect.poll(async () => (await calls(page)).session).toBeGreaterThan(previous);
  await page.clock.fastForward(21_000);
  await expect(page.getByText(/troppo tempo/i).first()).toBeVisible();
  expect((await calls(page)).revoke).toBe(0);
  await page.evaluate(() => { window.accountSecurityFixture.setSessionMode('success'); window.accountSecurityFixture.resolveSession(); });
  await refresh(page).click();
  await loaded(page);
  expect((await calls(page)).revoke).toBe(0);
});
