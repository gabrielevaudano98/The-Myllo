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

const qty = (page: Page, row: number) => page.getByRole('textbox', { name: `Quantità lavorazione ${row}` });
const UNIT_LABEL = { per_sqm: 'm²', fixed: 'Pezzi', per_hour: 'Ore' } as const;
// The unit is a SegmentedControl (radiogroup) since #43.
const unit = (page: Page, row: number) => ({
  selectOption: (value: keyof typeof UNIT_LABEL) => page.getByRole('radiogroup', { name: `Unità di addebito lavorazione ${row}` })
    .getByRole('radio', { name: UNIT_LABEL[value], exact: true }).click(),
});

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
    await page.getByRole('button', { name: 'Aggiungi lavorazione' }).click();
    await unit(page, 1).selectOption('fixed');
    await qty(page, 1).fill('3');
    await unit(page, 1).selectOption('per_sqm');
    const dialog = page.getByRole('alertdialog', { name: /^Cambiare unità/ });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Annulla' }).click();
    await expect(qty(page, 1)).toHaveValue('3');
  });

  test('negative quantity shows an error instead of becoming 1', async ({ page }) => {
    await openExternal(page);
    await page.getByRole('button', { name: 'Prosegui ai lavori' }).click();
    await page.getByRole('button', { name: 'Aggiungi lavorazione' }).click();
    await unit(page, 1).selectOption('fixed');
    await qty(page, 1).fill('-2');
    await expect(page.getByRole('alert').filter({ hasText: 'negativa' })).toBeVisible();
    await expect(qty(page, 1)).toHaveValue('-2');
  });

  test('the façade calculator writes the total into the exterior surface', async ({ page }) => {
    await openExternal(page);
    await page.getByRole('button', { name: 'Prosegui ai lavori' }).click();
    await page.getByRole('button', { name: 'Calcola dalle misure' }).click();
    const first = page.getByRole('group', { name: 'Facciata 1' });
    await first.getByLabel('Base (m)').fill('10');
    await first.getByLabel('Altezza (m)').fill('6,5');
    await first.getByLabel('Aperture (m²)').fill('x');
    await expect(first.getByText('Scrivi un numero, ad esempio 3,50.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Usa il totale' })).toBeDisabled();
    await first.getByLabel('Aperture (m²)').fill('4.5');
    await page.getByRole('button', { name: 'Aggiungi facciata' }).click();
    const second = page.getByRole('group', { name: 'Facciata 2' });
    await second.getByLabel('Base (m)').fill('8');
    await second.getByLabel('Altezza (m)').fill('3');
    await page.getByRole('button', { name: 'Usa 84,50 m²' }).click();
    await expect(page.getByLabel('Superficie totale (m²)')).toHaveValue('84,5');
  });

  test('a frequent work is one tap, with an empty price that takes the focus', async ({ page }) => {
    await openExternal(page);
    await page.getByRole('button', { name: 'Prosegui ai lavori' }).click();
    await page.getByLabel('Superficie totale (m²)').fill('40');
    await page.getByRole('button', { name: 'Aggiungi Rasatura' }).click();
    await expect(page.getByRole('textbox', { name: 'Prezzo (€) lavorazione 1' })).toBeFocused();
    await expect(page.getByRole('textbox', { name: 'Prezzo (€) lavorazione 1' })).toHaveValue('');
    await expect(qty(page, 1)).toHaveValue('40');
    await expect(page.getByRole('button', { name: 'Aggiungi Rasatura' })).toHaveCount(0);
  });
});
