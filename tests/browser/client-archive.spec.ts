import { expect, test } from '@playwright/test';

const fixture = '/tests/visual/client-archive.html';
const longName = /^Costruzioni_Edili_Internazionali/;

test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return (['blob:', 'data:'].includes(url.protocol) || url.hostname === '127.0.0.1') ? route.continue() : route.abort();
  });
});

test('long client name wraps without horizontal overflow and keeps the menu reachable', async ({ page }) => {
  await page.goto(fixture);
  await expect(page.getByText(longName).first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  const menuButton = page.getByRole('button', { name: /Altre azioni per Costruzioni_Edili/ });
  await expect(menuButton).toBeVisible();
  const box = await menuButton.boundingBox();
  expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
});

test('overflow menu: aria state, Escape closes and returns focus, delete keeps its accessible name', async ({ page }) => {
  await page.goto(fixture);
  const trigger = page.getByRole('button', { name: 'Altre azioni per Zeta' });
  await expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', { name: 'Elimina cliente Zeta' })).toHaveCount(0);
  await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  const item = page.getByRole('menuitem', { name: 'Elimina cliente Zeta' });
  await expect(item).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toBeFocused();
  await trigger.click();
  await page.getByRole('menuitem', { name: 'Elimina cliente Zeta' }).click();
  await expect(page.getByTestId('deleted')).toHaveText('b');
});

test('chosen sort persists across reload', async ({ page }) => {
  await page.goto(fixture);
  await page.getByRole('combobox', { name: 'Ordina elenco' }).selectOption('alphabetical_reverse');
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Ordina elenco' })).toHaveValue('alphabetical_reverse');
  await expect(page.locator('[data-client-id]').first()).toHaveAttribute('data-client-id', 'b');
});
