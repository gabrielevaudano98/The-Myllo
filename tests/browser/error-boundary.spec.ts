import { expect, test } from '@playwright/test';

test('a crashing feature shows the boundary, keeps the shell, and Riprova recovers', async ({ page }) => {
  await page.goto('/tests/visual/error-boundary.html');
  await expect(page.getByRole('alert')).toContainText('Preventivi non disponibile');
  await expect(page.getByText('Le bozze salvate sul dispositivo sono al sicuro.')).toBeVisible();
  await expect(page.getByText('Shell sempre visibile')).toBeVisible();
  await page.evaluate(() => (window as unknown as { __fix: () => void }).__fix());
  await page.getByRole('button', { name: 'Riprova' }).click();
  await expect(page.getByText('Preventivi funzionanti')).toBeVisible();
});

test('a feature that keeps crashing offers Torna alla Home, never a blank screen', async ({ page }) => {
  await page.goto('/tests/visual/error-boundary.html?crash=always');
  await page.getByRole('button', { name: 'Riprova' }).click();
  await expect(page.getByRole('alert')).toContainText('Preventivi non disponibile');
  const box = await page.getByRole('button', { name: 'Torna alla Home' }).boundingBox();
  expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.getByRole('button', { name: 'Torna alla Home' }).click();
  await expect(page.getByRole('heading', { name: 'Home' })).toBeVisible();
});
