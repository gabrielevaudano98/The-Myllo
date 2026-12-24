import { expect, test } from '@playwright/test';
import { FIXTURE, clean, offlineOnly } from './sites-fixture';

// #62 C2: several cantieri per customer, detail with quotes (old address matched), archive, new quote here.
test.beforeEach(async ({ page }) => offlineOnly(page));

test('list, create a second cantiere, open it, archive and reactivate, light and dark', async ({ page }) => {
  for (const theme of ['light', 'dark']) {
    await page.goto(`${FIXTURE}?view=sites&theme=${theme}`);
    await expect(page.getByRole('heading', { name: 'Cantieri di Anna Esempio' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Via del Mare 2, Genova/ })).toContainText('1 preventivo');
    await clean(page);
  }
  await page.getByRole('button', { name: 'Nuovo cantiere' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nuovo cantiere' });
  await dialog.getByRole('button', { name: 'Crea cantiere' }).click();
  await expect(dialog).toContainText('Scrivi un nome o un indirizzo.');
  await dialog.getByLabel('Nome').fill('Casa al mare');
  await dialog.getByLabel('Indirizzo').fill('Lungomare 8');
  await dialog.getByLabel('Comune').fill('Rapallo');
  await clean(page);
  await dialog.getByRole('button', { name: 'Crea cantiere' }).click();
  await expect(page.getByRole('heading', { name: 'Casa al mare' })).toBeVisible();
  await expect(page.getByText('Nessun preventivo collegato.')).toBeVisible();
  await page.getByRole('button', { name: 'Archivia' }).click();
  await expect(page.getByRole('heading', { name: /Casa al mare/ })).toContainText('Archiviato');
  await page.getByRole('button', { name: 'Riattiva' }).click();
  await page.getByRole('button', { name: 'Cantieri' }).click();
  await expect(page.getByRole('listitem')).toHaveCount(2);
});

test('cantiere detail: its quotes, Maps, photos, a new quote already linked', async ({ page }) => {
  await page.goto(`${FIXTURE}?view=sites&site=s1`);
  await expect(page.getByRole('link', { name: 'Apri in Mappe' })).toHaveAttribute('href', /google\.com\/maps.*Via%20del%20Mare%202/);
  await expect(page.getByRole('button', { name: /^Tinteggiatura appartamento/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Facciata/ })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Foto prima e dopo' })).toBeVisible();
  await clean(page);
  await page.getByRole('button', { name: /^Tinteggiatura appartamento/ }).click();
  await expect(page.getByTestId('opened')).toHaveText('quote:q1');
  await page.getByRole('button', { name: 'Foto di Tinteggiatura appartamento' }).click();
  await expect(page.getByTestId('opened')).toHaveText('photos:q1');
  await page.getByRole('button', { name: 'Nuovo preventivo qui' }).click();
  await page.getByRole('menuitem', { name: 'Esterni' }).click();
  await expect(page.getByTestId('opened')).toHaveText('new:s1:ESTERNI');
});
