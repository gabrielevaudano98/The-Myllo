import { expect, test } from '@playwright/test';
import { FIXTURE, clean, offlineOnly } from './sites-fixture';

// #61 C4: mark photos «prima» and «dopo», see the comparison, ask for the PDF page.
test.beforeEach(async ({ page }) => offlineOnly(page));

test('mark before and after, the pair appears, the PDF option is saved on the quote', async ({ page }) => {
  await page.goto(`${FIXTURE}?view=photos`);
  await expect(page.getByText('Segna almeno una foto come «Prima» e una come «Dopo»')).toBeVisible();
  await clean(page);
  await page.getByRole('radiogroup', { name: 'Prima o dopo: Parete con muffa' }).getByRole('radio', { name: 'Prima' }).click();
  await page.getByRole('radiogroup', { name: 'Prima o dopo: Parete finita' }).getByRole('radio', { name: 'Dopo' }).click();
  const pairs = page.getByRole('list', { name: 'Confronti prima e dopo' });
  await expect(pairs).toContainText('Cucina');
  await expect(pairs.getByRole('img', { name: 'Parete finita' })).toBeVisible();
  await expect(page.getByText('1 confronto da stampare.')).toBeVisible();
  await page.getByRole('checkbox', { name: 'Aggiungi la pagina «Prima e dopo» al PDF' }).check();
  await expect(page.getByTestId('saved')).toHaveText('{"phases":["before","after"],"pdf":true}');
  await clean(page);
  await page.goto(`${FIXTURE}?view=photos&theme=dark`);
  await clean(page);
});
