import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Home «Da fare» and the three numbers (#64, #66) on the synthetic fixture: no auth, no network.
const fixture = '/tests/visual/home.html';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

test.beforeEach(async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
    if (url.origin === baseURL && !url.pathname.startsWith('/api/')) return route.continue();
    return route.abort();
  });
});

async function audit(page: Page) {
  await page.waitForTimeout(400);
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(violations, JSON.stringify(violations.map(v => [v.id, v.nodes.map(n => n.target.join(' '))]))).toEqual([]);
  const { content, viewport } = await page.evaluate(() => ({ content: document.documentElement.scrollWidth, viewport: window.innerWidth }));
  expect(content).toBeLessThanOrEqual(viewport + 1);
}

for (const theme of ['light', 'dark']) {
  test(`numbers and to-do, axe at 390px (${theme})`, async ({ page }) => {
    await page.goto(`${fixture}?todo=full&theme=${theme}`);
    const stats = page.getByRole('region', { name: 'I tuoi preventivi in numeri' });
    await expect(stats.getByRole('button', { name: /In attesa di risposta/ })).toContainText('4');
    await expect(stats).toContainText('IVA esclusa');
    await expect(stats).toContainText('IVA inclusa');
    await expect(page.getByRole('heading', { name: 'Da richiamare', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Scadono entro 3 giorni' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Email non consegnate' })).toBeVisible();
    await audit(page);
    await stats.getByRole('button', { name: /In attesa di risposta/ }).click();
    await audit(page);
    for (const control of await page.locator('.home-stat__button, .home-todo__open, .home-todo .ui-menu > button, .home-todo__actions > *').all()) {
      const box = (await control.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    }
  });
}

test('a number opens its list, a reminder can be set from it, a row opens the quote', async ({ page }) => {
  await page.goto(`${fixture}?todo=full`);
  const awaiting = page.getByRole('button', { name: /In attesa di risposta/ });
  await awaiting.click();
  await expect(awaiting).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('button', { name: /Ricordami di richiamare Dario Fittizio/ }).click();
  await page.getByRole('menuitem', { name: 'Richiamare tra 3 giorni' }).click();
  await expect(page.getByRole('button', { name: /Ricordami di richiamare Dario Fittizio/ })).toHaveCount(0);
  await expect(page.locator('#home-stat-list')).toContainText('richiamo 17 dic');
  await page.locator('#home-stat-list').getByRole('button', { name: /Dario Fittizio/ }).click();
  await expect(page).toHaveURL(/q4/);
});

test('«Fatto» and «Rimanda» remove the row; nothing left hides the group', async ({ page }) => {
  await page.goto(`${fixture}?todo=full`);
  await expect(page.getByRole('link', { name: 'Chiama Anna Esempio' })).toHaveAttribute('href', 'tel:+390110000010');
  // Who to call is said once: in «Da fare», not again among the numbers.
  await expect(page.getByRole('region', { name: 'I tuoi preventivi in numeri' })).not.toContainText('richiamare oggi');
  await page.getByRole('button', { name: 'Fatto: richiamo di Anna Esempio' }).click();
  await page.getByRole('button', { name: 'Altre azioni per il richiamo di Bruno Campione' }).click();
  await page.getByRole('menuitem', { name: 'Rimanda: scegli la data' }).click();
  await page.getByLabel('Data').fill('2026-12-20');
  await page.getByRole('dialog').getByRole('button', { name: 'Rimanda' }).click();
  await expect(page.getByRole('heading', { name: 'Da richiamare', exact: true })).toHaveCount(0);
});

test('the calendar file is downloaded from a follow-up row', async ({ page }) => {
  await page.goto(`${fixture}?todo=full`);
  await page.getByRole('button', { name: 'Altre azioni per il richiamo di Anna Esempio' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Aggiungi al calendario' }).click();
  expect((await download).suggestedFilename()).toBe('richiamo.ics');
});

test('nothing sent yet: an invitation, never zeros, no to-do section', async ({ page }) => {
  await page.goto(`${fixture}?todo=invite`);
  await expect(page.getByText('Quando invii un preventivo')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Da fare' })).toHaveCount(0);
  await expect(page.getByText('0,00 €', { exact: true })).toHaveCount(0);
  await audit(page);
});
