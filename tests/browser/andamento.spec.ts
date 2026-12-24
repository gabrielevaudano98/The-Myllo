import { expect, test } from '@playwright/test';
import { FIXTURE, clean, offlineOnly } from './sites-fixture';

// #66 C2: Andamento for the Titolare, period and state filters, drill-down, zero state, collaborator.
test.beforeEach(async ({ page }) => offlineOnly(page));

test('numbers of the month, conversion, filters and drill-down to the quote', async ({ page }) => {
  await page.goto(`${FIXTURE}?view=stats`);
  await expect(page.getByText('dicembre 2026')).toBeVisible();
  const tiles = page.getByRole('list', { name: 'Numeri del periodo' });
  await expect(tiles).toContainText('Inviati');
  await expect(tiles).toContainText('50%');
  await expect(tiles).toContainText('1 accettati su 2 inviati');
  await clean(page);
  await page.getByLabel('Mostra').selectOption('accepted');
  await expect(page.getByRole('button', { name: /Anna Esempio/ })).toHaveCount(1);
  await page.getByRole('button', { name: /Anna Esempio/ }).click();
  await expect(page.getByTestId('opened')).toHaveText('q1');
  await page.getByRole('button', { name: 'Periodo precedente' }).click();
  await expect(page.getByText('novembre 2026')).toBeVisible();
  await expect(page.getByText('Nessun preventivo inviato in questo periodo.')).toBeVisible();
  await page.getByRole('radio', { name: 'Anno' }).click();
  await expect(page.getByText('2026', { exact: true })).toBeVisible();
  await page.goto(`${FIXTURE}?view=stats&theme=dark`);
  await clean(page);
});

test('zero data and collaborator', async ({ page }) => {
  await page.goto(`${FIXTURE}?view=stats&empty=1`);
  await expect(page.getByText('Quando invii un preventivo')).toBeVisible();
  await page.goto(`${FIXTURE}?view=stats&member=1`);
  await expect(page.getByText('L’andamento lo vede solo il titolare dell’impresa.')).toBeVisible();
  await clean(page);
});
