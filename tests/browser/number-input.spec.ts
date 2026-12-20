import { test, expect, type Page } from '@playwright/test';

test.beforeEach(async ({ page, baseURL }) => {
  // Synthetic quote only; no network beyond the dev server.
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
    if (url.origin === baseURL && !url.pathname.startsWith('/api/')) return route.continue();
    return route.abort();
  });
});

const qty = (page: Page, row: number) => page.getByRole('textbox', { name: `Quantità voce ${row}` });
const unit = (page: Page, row: number) => page.getByRole('combobox', { name: `Unità di addebito voce ${row}` });

async function openExternal(page: Page) {
  await page.goto('/tests/visual/quote.html?rows=empty&type=external');
}

test.describe('NumberInput and external editor', () => {
  test('invalid text shows an inline error and keeps the last valid value', async ({ page }) => {
    await openExternal(page);
    await page.getByRole('button', { name: 'Prosegui ai lavori' }).click();
    const field = page.getByLabel('Superficie totale (m²)');
    await field.fill('12,5');
    await field.fill('12abc');
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('alert').filter({ hasText: 'numero valido' })).toBeVisible();
    await expect(field).toHaveValue('12abc');
    await field.fill('');
    await field.blur();
    await expect(field).toHaveValue('12,5');
  });

  test('switching unit asks for confirmation before overwriting quantity', async ({ page }) => {
    await openExternal(page);
    await page.getByRole('button', { name: 'Prosegui ai lavori' }).click();
    await page.getByLabel('Superficie totale (m²)').fill('20');
    await page.getByRole('button', { name: 'Aggiungi voce' }).click();
    await unit(page, 1).selectOption('fixed');
    await qty(page, 1).fill('3');
    await unit(page, 1).selectOption('per_sqm');
    const dialog = page.getByRole('alertdialog', { name: 'Cambiare unità?' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Annulla' }).click();
    await expect(qty(page, 1)).toHaveValue('3');
  });

  test('negative quantity shows an error instead of becoming 1', async ({ page }) => {
    await openExternal(page);
    await page.getByRole('button', { name: 'Prosegui ai lavori' }).click();
    await page.getByRole('button', { name: 'Aggiungi voce' }).click();
    await unit(page, 1).selectOption('fixed');
    await qty(page, 1).fill('-2');
    await expect(page.getByRole('alert').filter({ hasText: 'negativa' })).toBeVisible();
    await expect(qty(page, 1)).toHaveValue('-2');
  });
});
