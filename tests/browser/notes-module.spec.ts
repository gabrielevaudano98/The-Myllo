// One module of notes for customers, cantieri and quotes, that the Titolare can hide.
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return (['blob:', 'data:'].includes(url.protocol) || url.hostname === '127.0.0.1') ? route.continue() : route.abort();
  });
});
const fits = async (page: import('@playwright/test').Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);

test('a quote has its own page of notes, saved on the device and never in the document', async ({ page }) => {
  await page.goto('/tests/visual/mount.html?notes=1&commerce=1');
  await fits(page);
  const open = page.getByRole('button', { name: /^Note/ });
  await open.click();
  const dialog = page.getByRole('dialog', { name: 'Note interne del preventivo' });
  await expect(dialog).toContainText('non compaiono nel PDF');
  await dialog.getByRole('textbox', { name: 'Note' }).click();
  await page.keyboard.type('[] Chiedere lo sconto al colorificio');
  await fits(page);
  await dialog.getByRole('button', { name: 'Chiudi' }).click();
  await expect(open).toContainText('1 da fare');
  // The menu beside it stays inside a small screen.
  await expect(page.getByRole('button', { name: 'Altre azioni', exact: true })).toBeInViewport({ ratio: 1 });
  await page.reload();
  await expect(open).toContainText('1 da fare');
  // The page of the customer stays empty, and lists the task with the quote it comes from.
  await page.goto('/tests/visual/mount.html?notes=1&view=client');
  const tasks = page.getByRole('region', { name: 'Attività' });
  await expect(tasks.getByRole('listitem')).toContainText('Tinteggiatura appartamento');
  await expect(page.getByRole('region', { name: 'Note' })).not.toContainText('colorificio');
});

test('a cantiere has its own page', async ({ page }) => {
  await page.goto('/tests/visual/sites-004.html?view=sites&site=s1&notes');
  const notes = page.getByRole('region', { name: 'Note' });
  await expect(notes.getByRole('textbox', { name: 'Note' })).toHaveText('Terzo piano senza ascensore');
  await expect(page.getByText('Nota del cliente')).toHaveCount(0);
  await fits(page);
});

test('tasks written elsewhere are listed with their place and open there', async ({ page }) => {
  await page.goto('/tests/visual/client-archive.html?shot&demo&pages&view=tasks');
  const task = page.getByRole('button', { name: /^Aggiungere lo stucco/ });
  await expect(task).toContainText('Tinteggiatura appartamento');
  await expect(page.getByRole('button', { name: /^Coprire il parquet/ })).toContainText('Cantiere');
  await expect(page.getByText('Attività nel cestino')).toHaveCount(0);
  await task.click();
  await expect(page.getByTestId('created')).toHaveText('open:d1a');

  await page.goto('/tests/visual/client-archive.html?shot&demo&pages&sheet=d1');
  const tasks = page.getByRole('region', { name: 'Attività' });
  await expect(tasks).toContainText('5 da fare');
  await tasks.getByRole('checkbox', { name: 'Fatta: Coprire il parquet' }).click();
  await expect(tasks).toContainText('4 da fare');
  await expect(page.getByRole('region', { name: 'Note' })).not.toContainText('Coprire il parquet');
});

test('hidden in Impostazioni: no notes and no tasks anywhere', async ({ page }) => {
  await page.goto('/tests/visual/regression.html?view=settings&page=note');
  await expect(page.getByRole('heading', { level: 1, name: 'Note interne e attività' })).toBeVisible();
  await page.getByRole('radio', { name: 'Nascondi' }).check({ force: true });
  await expect(page.getByText('Note interne e attività sono nascoste')).toBeVisible();

  await page.goto('/tests/visual/client-archive.html?shot&demo&sheet=d1&notesoff');
  await expect(page.getByRole('heading', { name: 'Preventivi' })).toBeVisible();
  await expect(page.getByRole('region', { name: /^(Note|Attività)$/ })).toHaveCount(0);
  await page.goto('/tests/visual/client-archive.html?shot&demo&view=tasks&notesoff');
  await expect(page.getByText('Note interne e attività sono nascoste.')).toBeVisible();
  await page.goto('/tests/visual/home.html?todo=full&tasks&notesoff');
  await expect(page.getByRole('tab', { name: /Da fare/ })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Attività' })).toHaveCount(0);
  await page.goto('/tests/visual/mount.html?notes=1&notesoff');
  await expect(page.getByRole('button', { name: 'Altre azioni' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Note/ })).toHaveCount(0);
});
