import { expect, test } from '@playwright/test';

test('a missing chunk shows the recovery UI and reloads only on user action, at most once', async ({ page }) => {
  await page.route('**/assets/removed-chunk.js*', route => route.fulfill({ status: 404, body: 'gone' }));
  await page.goto('/tests/visual/chunk-recovery.html');
  await expect(page.getByRole('heading', { name: 'È disponibile una nuova versione' })).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('myllo:chunk-reload'))).toBeNull();
  await page.getByRole('button', { name: 'Aggiorna' }).click();
  await page.waitForLoadState('load');
  await expect(page.getByRole('heading', { name: 'È disponibile una nuova versione' })).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('myllo:chunk-reload'))).not.toBeNull();
  await page.getByRole('button', { name: 'Aggiorna' }).click();
  await expect(page.getByText('Se il problema continua')).toBeVisible();
});
