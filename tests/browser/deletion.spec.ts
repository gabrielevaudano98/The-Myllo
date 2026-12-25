import { expect, test, type Page } from '@playwright/test';

// #50: confirmation with impact, undo window, no deletion by accident. Synthetic data only.
const fixture = (window = 8000) => `/tests/visual/deletion.html?window=${window}`;
const phone = (page: Page) => page.viewportSize()!.width < 600;
const rowOf = (page: Page, name: string) => page.locator('[data-client-id] .arch-row__main', { hasText: name });
/** Where focus lands and what proves the client is listed: the row menu, or the row itself on a phone. */
const handle = (page: Page, name: string) => phone(page) ? rowOf(page, name) : page.getByRole('button', { name: `Altre azioni per ${name}` });
const outbox = (page: Page) => page.getByTestId('outbox');

test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return (['blob:', 'data:'].includes(url.protocol) || url.hostname === '127.0.0.1') ? route.continue() : route.abort();
  });
});

async function askDelete(page: Page, name: string) {
  // On a phone the row has no menu: «Elimina cliente» is in the client sheet.
  if (phone(page)) await rowOf(page, name).click();
  await page.getByRole('button', { name: `Altre azioni per ${name}` }).click();
  await page.getByRole('menuitem', { name: 'Elimina cliente' }).click();
}

test('confirmation names the customer, lists the quotes that go with it and offers to review them', async ({ page }) => {
  await page.goto(fixture());
  await askDelete(page, 'Rossi Costruzioni');
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('Rossi Costruzioni');
  await expect(dialog).toContainText('i suoi 2 preventivi');
  await expect(dialog.getByTestId('confirm-details')).toContainText('2026/1');
  await expect(dialog.getByTestId('confirm-details')).toContainText('Facciata');
  await expect(dialog.getByRole('button', { name: 'Annulla' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Rivedi i preventivi' }).click();
  await expect(page.getByTestId('sheet')).toHaveText('a');
  await expect(outbox(page)).toHaveText('');
});

test('a customer without quotes offers no alternative; cancelling deletes nothing', async ({ page }) => {
  await page.goto(fixture());
  await askDelete(page, 'Verdi');
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('non ha preventivi');
  await expect(dialog.getByRole('button', { name: 'Rivedi i preventivi' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Annulla' }).click();
  await expect(page.getByText('Verdi').first()).toBeVisible();
  await expect(outbox(page)).toHaveText('');
});

test('undo inside the window restores the customer and stages nothing', async ({ page }) => {
  await page.goto(fixture(1500));
  await askDelete(page, 'Rossi Costruzioni');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Elimina cliente' }).click();
  await expect(page.getByText('Rossi Costruzioni')).toHaveCount(1); // only the toast mentions it
  await expect(page.getByRole('status').filter({ hasText: 'eliminato' })).toBeVisible();
  await expect(outbox(page)).toHaveText('');
  await page.getByRole('button', { name: 'Annulla' }).click();
  await expect(handle(page, 'Rossi Costruzioni')).toBeVisible();
  await page.waitForTimeout(1800);
  await expect(outbox(page)).toHaveText('');
});

test('when the window ends the deletion is staged exactly once', async ({ page }) => {
  await page.goto(fixture(400));
  await askDelete(page, 'Verdi');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Elimina cliente' }).click();
  await expect(outbox(page)).toHaveText('deleteClient:b');
  await expect(handle(page, 'Verdi')).toHaveCount(0);
});

test('closing the page inside the window commits the confirmed deletion immediately', async ({ page }) => {
  await page.goto(fixture(60_000));
  await askDelete(page, 'Verdi');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Elimina cliente' }).click();
  await expect(outbox(page)).toHaveText('');
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await expect(outbox(page)).toHaveText('deleteClient:b');
});

test('a swipe over a customer row never deletes or even asks', async ({ page }) => {
  await page.goto(fixture());
  const row = page.getByText('Rossi Costruzioni').first();
  const box = (await row.boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width - 4, y);
  await page.mouse.down();
  await page.mouse.move(box.x + 4, y, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(150);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(outbox(page)).toHaveText('');
  // At most the drag counted as a tap and opened the client.
  await expect(page.getByText('Rossi Costruzioni').first()).toBeVisible();
});

test('keyboard: focus moves to Annulla after deleting and returns to the page when the toast ends (#51)', async ({ page }) => {
  await page.goto(fixture(1500));
  await askDelete(page, 'Rossi Costruzioni');
  await page.keyboard.press('Tab'); // keyboard-driven: the confirmation is answered from the keyboard
  await page.getByRole('alertdialog').getByRole('button', { name: 'Elimina cliente' }).focus();
  await page.keyboard.press('Enter');
  const undo = page.getByRole('status').getByRole('button', { name: 'Annulla' });
  await expect(undo).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(handle(page, 'Rossi Costruzioni')).toBeVisible();
  await expect(handle(page, 'Rossi Costruzioni')).toBeFocused();
});

test('keyboard: when the window ends unattended focus falls back to the page, not to <body>', async ({ page }) => {
  await page.goto(fixture(600));
  await askDelete(page, 'Verdi');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Elimina cliente' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').getByRole('button', { name: 'Annulla' })).toBeFocused();
  await expect(outbox(page)).toHaveText('deleteClient:b');
  await expect(page.locator('#workspace-main')).toBeFocused();
});

test('pointer: deleting with the mouse leaves focus alone, and a focus moved elsewhere is kept (#51)', async ({ page }) => {
  await page.goto(fixture(900));
  await askDelete(page, 'Verdi'); // mouse clicks
  await page.getByRole('alertdialog').getByRole('button', { name: 'Elimina cliente' }).click();
  await expect(page.getByRole('status').getByRole('button', { name: 'Annulla' })).not.toBeFocused();
  const other = handle(page, 'Rossi Costruzioni');
  await other.focus();
  await expect(outbox(page)).toHaveText('deleteClient:b');
  await expect(other).toBeFocused();
});
