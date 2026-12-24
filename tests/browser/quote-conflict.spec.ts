import { expect, test } from '@playwright/test';

// #30: a save refused because the stored copy changed in another tab is an
// explicit choice, never a silent overwrite. Synthetic fixture data only.
test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
    if (url.origin === baseURL && !url.pathname.startsWith('/api/')) return route.continue();
    return route.abort();
  });
});

const stored = (page: import('@playwright/test').Page) => page.getByTestId('stored-all').evaluate(n => JSON.parse(n.textContent || '{}'));

test('conflict: edits are refused until the user chooses to overwrite', async ({ page }) => {
  await page.goto('/tests/visual/quote.html?conflict=1');
  await page.getByRole('button', { name: 'Modifica i dati del lavoro' }).click();
  const subject = page.getByRole('textbox', { name: 'Titolo del lavoro' });
  await subject.fill('Versione di questa scheda');
  const banner = page.getByRole('alert').filter({ hasText: 'Preventivo modificato altrove.' });
  await expect(banner).toBeVisible();
  await expect(page.getByText('Salvataggio non riuscito.')).toHaveCount(0);
  // Further typing does not overwrite the other version.
  await subject.fill('Versione di questa scheda, ancora');
  await expect(banner).toBeVisible();
  expect((await stored(page)).writes).toBe(0);
  await expect(banner.getByRole('button', { name: 'Usa l’altra versione' })).toBeVisible();
  // Both choices stay fully inside the banner, also at 320 px.
  const box = await banner.boundingBox();
  for (const name of ['Sovrascrivi con la mia versione', 'Usa l’altra versione']) {
    const b = await banner.getByRole('button', { name }).boundingBox();
    expect(b && box && b.x >= box.x - 1 && b.x + b.width <= box.x + box.width + 1).toBeTruthy();
  }
  await banner.getByRole('button', { name: 'Sovrascrivi con la mia versione' }).click();
  await expect(banner).toHaveCount(0);
  await expect.poll(async () => (await stored(page)).writes).toBe(1);
  await subject.fill('Dopo la scelta');
  await expect.poll(async () => (await stored(page)).writes).toBe(2);
});

test('conflict with a quote deleted elsewhere offers only a reload', async ({ page }) => {
  await page.goto('/tests/visual/quote.html?conflict=deleted');
  await page.getByRole('button', { name: 'Modifica i dati del lavoro' }).click();
  await page.getByRole('textbox', { name: 'Titolo del lavoro' }).fill('Modifica');
  const banner = page.getByRole('alert').filter({ hasText: 'Preventivo eliminato in un’altra scheda.' });
  await expect(banner).toBeVisible();
  await expect(banner.getByRole('button', { name: 'Sovrascrivi con la mia versione' })).toHaveCount(0);
  await expect(banner.getByRole('button', { name: 'Ricarica' })).toBeVisible();
  expect((await stored(page)).writes).toBe(0);
});
