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

test('overflow menu: aria state, Escape closes and returns focus, delete is the last danger item', async ({ page }) => {
  await page.goto(fixture);
  const trigger = page.getByRole('button', { name: 'Altre azioni per Zeta' });
  await expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('menuitem', { name: 'Elimina cliente' })).toHaveCount(0);
  await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  const menu = page.getByRole('menu', { name: 'Altre azioni per Zeta' });
  await expect(menu.getByRole('menuitem').first()).toBeFocused();
  await expect(menu.getByRole('menuitem').last()).toHaveText('Elimina cliente');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toBeFocused();
  await trigger.click();
  await menu.getByRole('menuitem', { name: 'Elimina cliente' }).click();
  await expect(page.getByTestId('deleted')).toHaveText('b');
});

test('contact actions only for contacts that exist', async ({ page }) => {
  await page.goto(fixture);
  await page.getByRole('button', { name: 'Altre azioni per Álvaro' }).click();
  const menu = page.getByRole('menu', { name: 'Altre azioni per Álvaro' });
  await expect(menu.getByRole('menuitem', { name: 'Chiama' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Scrivi email' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Altre azioni per Zeta' }).click();
  await expect(page.getByRole('menu', { name: 'Altre azioni per Zeta' }).getByRole('menuitem', { name: 'Chiama' })).toHaveCount(0);
});

test('empty archive and zero results are different states', async ({ page }) => {
  await page.goto(fixture + '?view=empty');
  await expect(page.getByRole('heading', { name: 'Nessun cliente ancora' })).toBeVisible();
  await expect(page.getByRole('searchbox')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Aggiungi il primo cliente' })).toBeVisible();
  await page.goto(fixture);
  await page.getByRole('searchbox').fill('nessuno qui');
  await expect(page.getByRole('heading', { name: 'Nessun cliente corrisponde a “nessuno qui”' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: '0 di 3 clienti' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancella ricerca' }).click();
  await expect(page.locator('[data-client-id]')).toHaveCount(3);
  // Accent-insensitive search
  await page.getByRole('searchbox').fill('ALVARO');
  await expect(page.locator('[data-client-id]')).toHaveCount(1);
});

test('client sheet: actionable contacts, registry data and quote rows with a delete menu', async ({ page }) => {
  await page.goto(fixture + '?view=sheet');
  await expect(page.getByRole('heading', { level: 1, name: 'Álvaro' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Chiama/ })).toHaveAttribute('href', 'tel:+390141000000');
  await expect(page.getByRole('link', { name: /Scrivi a/ })).toHaveAttribute('href', 'mailto:alvaro@example.com');
  await expect(page.getByText('Via Esempio 1, 14100 Asti (AT)')).toBeVisible();
  for (const link of await page.locator('.client-sheet__contact').all()) expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  // Contacts beside the quotes on desktop, above them on phones.
  const info = (await page.getByRole('region', { name: 'Contatti' }).boundingBox())!;
  const quotes = (await page.getByRole('region', { name: 'Preventivi', exact: true }).boundingBox())!;
  if (page.viewportSize()!.width >= 1100) expect(quotes.x).toBeGreaterThanOrEqual(info.x + info.width);
  else expect(quotes.y).toBeGreaterThanOrEqual(info.y + info.height);
  await page.getByRole('button', { name: 'Altre azioni per Tinteggiatura appartamento 70 m²' }).click();
  await page.getByRole('menuitem', { name: 'Elimina preventivo' }).click();
  await expect(page.getByTestId('created')).toHaveText('delete:q4');
  await page.getByRole('button', { name: 'Nuovo preventivo' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nuovo preventivo' });
  await expect(dialog.getByRole('radio', { name: 'Interni' })).toBeChecked();
  await dialog.getByRole('radio', { name: 'Altri lavori' }).check();
  await expect(dialog.getByRole('textbox', { name: 'Titolo del preventivo' })).toHaveValue('Lavori di finitura');
  await dialog.getByRole('textbox', { name: 'Titolo del preventivo' }).fill('Cancello');
  await dialog.getByRole('button', { name: 'Crea preventivo' }).click();
  await expect(page.getByTestId('created')).toHaveText('c:GENERICA:Cancello');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});

test('chosen sort persists across reload', async ({ page }) => {
  await page.goto(fixture);
  await page.getByRole('combobox', { name: 'Ordina elenco' }).selectOption('alphabetical_reverse');
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Ordina elenco' })).toHaveValue('alphabetical_reverse');
  await expect(page.locator('[data-client-id]').first()).toHaveAttribute('data-client-id', 'b');
});

test('long list: 50 rows at a time, "Mostra altri" announces and moves focus, search reaches hidden rows', async ({ page }) => {
  await page.goto(fixture + '?many=120');
  const rows = page.locator('[data-client-id]');
  await expect(rows).toHaveCount(50);
  await expect(page.getByRole('status').filter({ hasText: '123 clienti' })).toBeVisible();
  const more = page.getByRole('button', { name: /^Mostra altri/ });
  await expect(more).toHaveText('Mostra altri (50 di 73)');
  await more.click();
  await expect(rows).toHaveCount(100);
  await expect(page.locator('[aria-live="polite"]').filter({ hasText: 'Mostrati 100 di 123 clienti' })).toBeAttached();
  await expect(rows.nth(50).locator('.arch-row__main')).toBeFocused();
  await page.getByRole('button', { name: /^Mostra altri/ }).click();
  await expect(rows).toHaveCount(123);
  await expect(page.getByRole('button', { name: /^Mostra altri/ })).toHaveCount(0);
  await expect(rows.nth(100).locator('.arch-row__main')).toBeFocused();
  // Search filters the full list, including rows that were never shown, and resets the window.
  await page.getByRole('searchbox').fill('ultimo nascosto');
  await expect(rows).toHaveCount(1);
  await expect(page.getByRole('status').filter({ hasText: '1 di 123 clienti' })).toBeVisible();
  await page.getByRole('button', { name: 'Svuota la ricerca' }).click();
  await expect(rows).toHaveCount(50);
  await expect(page.getByRole('button', { name: /^Mostra altri/ })).toBeVisible();
});

test('short lists have no "Mostra altri" button', async ({ page }) => {
  await page.goto(fixture);
  await expect(page.getByRole('button', { name: /^Mostra altri/ })).toHaveCount(0);
});
