import { expect, test, type Page } from '@playwright/test';

// #43: room measures, openings, live formula, empty vs zero, Italian decimals and duplication.
// Synthetic quote only; no network beyond the dev server.
test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
    if (url.origin === baseURL && !url.pathname.startsWith('/api/')) return route.continue();
    return route.abort();
  });
});

async function openNewRoom(page: Page) {
  await page.goto('/tests/visual/quote.html?rooms=1');
  await page.getByRole('button', { name: 'Prosegui ai lavori' }).click();
  await page.getByRole('button', { name: 'Aggiungi ambiente' }).click();
  await expect(page.getByRole('heading', { name: 'Nuova stanza' })).toBeVisible();
}
const field = (page: Page, name: RegExp) => page.getByRole('textbox', { name });
const calc = (page: Page) => page.locator('.room-calc');

test('measures recalculate live with the formula, openings are deducted from the walls', async ({ page }) => {
  await openNewRoom(page);
  await expect(field(page, /^Altezza in metri/)).toHaveValue('2,7');
  await expect(field(page, /^Lunghezza/)).toHaveAttribute('inputmode', 'decimal');
  await expect(calc(page)).toContainText('Completa le misure');

  await field(page, /^Lunghezza/).fill('4,20');
  await field(page, /^Larghezza in metri/).first().fill('3.5');
  await field(page, /^Larghezza in metri/).first().blur();
  await expect(field(page, /^Larghezza in metri/).first()).toHaveValue('3,5');
  await expect(calc(page)).toContainText('2 × (4,20 + 3,50)');
  await expect(calc(page)).toContainText('41,58 m²');
  await expect(calc(page)).toContainText('14,70 m²');
  await expect(calc(page).getByRole('status')).toContainText('56,28 m²');

  await page.getByRole('button', { name: 'Aggiungi finestra' }).click();
  await field(page, /^Quante Finestra 1/).fill('2');
  await expect(calc(page)).toContainText('−3,36 m²');
  await expect(calc(page).getByRole('status')).toContainText('52,92 m²');

  await page.getByRole('button', { name: 'Rimuovi finestra 1' }).click();
  await expect(calc(page).getByRole('status')).toContainText('56,28 m²');

  // Ceiling only: height and openings are not asked.
  await page.getByRole('radiogroup', { name: 'Superfici da trattare' }).getByRole('radio', { name: 'Soffitto', exact: true }).click();
  await expect(field(page, /^Altezza in metri/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Aggiungi porta' })).toHaveCount(0);
  await expect(calc(page).getByRole('status')).toContainText('14,70 m²');
});

test('invalid text, empty and zero give different local errors and block the save', async ({ page }) => {
  await openNewRoom(page);
  const length = field(page, /^Lunghezza/);
  await length.fill('4');
  await length.fill('12abc');
  await expect(length).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('alert').filter({ hasText: 'numero valido' })).toBeVisible();
  await length.fill('1,2,3');
  await expect(page.getByRole('alert').filter({ hasText: 'numero valido' })).toBeVisible();
  const width = field(page, /^Larghezza in metri/).first();
  await width.fill('0');
  await width.blur();
  await expect(page.getByText('La larghezza deve essere maggiore di zero.')).toBeVisible();
  await width.fill('');
  await width.blur();
  await expect(page.getByText('Inserisci la larghezza in metri, ad esempio 3,50.')).toBeVisible();
  await page.getByRole('button', { name: 'Salva stanza' }).click();
  await expect(page.getByText(/Controlla (la misura|le \d+ misure) evidenziat/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Nuova stanza' })).toBeVisible();
});

test('a new room saves with its measures and can be duplicated from the menu', async ({ page }) => {
  await openNewRoom(page);
  await page.getByRole('button', { name: 'Seleziona stanza Cucina' }).click();
  await field(page, /^Lunghezza/).fill('4');
  await field(page, /^Larghezza in metri/).first().fill('3');
  await page.getByRole('button', { name: 'Altre azioni per la stanza' }).click();
  await page.getByRole('menuitem', { name: 'Duplica stanza' }).click();
  const dialog = page.getByRole('dialog', { name: 'Duplicare la stanza?' });
  await expect(dialog.getByRole('textbox', { name: 'Nome della copia' })).toHaveValue('Cucina 2');
  await dialog.getByRole('button', { name: 'Duplica stanza' }).click();
  const stored = page.getByTestId('stored-rooms');
  await expect(stored).toContainText('"Cucina"');
  await expect(stored).toContainText('"Cucina 2"');
});
