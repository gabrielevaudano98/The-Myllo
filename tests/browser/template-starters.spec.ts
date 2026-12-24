import { expect, test } from '@playwright/test';
import { FIXTURE, clean, offlineOnly } from './sites-fixture';

// #54 C2: ready-made templates per trade, offered when there are none, added with one tap.
test.beforeEach(async ({ page }) => offlineOnly(page));

test('four starters; one tap adds a template, the others stay available', async ({ page }) => {
  await page.goto(`${FIXTURE}?view=starters`);
  const starters = page.getByRole('list', { name: 'Modelli pronti' });
  await expect(starters.getByRole('listitem')).toHaveCount(4);
  await clean(page);
  await page.getByRole('button', { name: 'Aggiungi il modello Cartongesso' }).click();
  await expect(starters).toContainText('Aggiunto');
  await expect(page.getByRole('button', { name: /^Cartongesso/ })).toBeVisible();
  await page.getByRole('button', { name: 'Aggiungi il modello Decorazioni' }).click();
  await expect(page.getByRole('button', { name: /^Decorazioni/ })).toBeVisible();
  await page.goto(`${FIXTURE}?view=starters&theme=dark`);
  await clean(page);
});
