import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// #65/#63 on the component page: import with duplicates, export, «Chiudi account», axe, no overflow.
const fixture = '/tests/visual/import-export.html';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return ['blob:', 'data:'].includes(url.protocol) || url.hostname === '127.0.0.1' ? route.continue() : route.abort();
  });
});

const clean = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
};

test('import: a damaged file writes nothing, a good one shows duplicates and errors before saving', async ({ page }) => {
  for (const theme of ['dark', 'light']) {
    await page.goto(`${fixture}?theme=${theme}`);
    await expect(page.getByRole('heading', { name: 'Importa i clienti' })).toBeVisible();
    await clean(page);
  }
  const file = page.locator('input[type=file]');
  await file.setInputFiles({ name: 'rotto.csv', mimeType: 'text/csv', buffer: Buffer.from('Nome;Telefono\r\nRossi;"333') });
  await expect(page.getByText('Non è stato importato nulla.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Importa \d/ })).toBeHidden();
  // Without the Contact Picker API the address book button is not offered.
  await expect(page.getByRole('button', { name: 'Scegli dalla rubrica' })).toBeHidden();

  await file.setInputFiles({
    name: 'clienti.csv', mimeType: 'text/csv',
    buffer: Buffer.from('Nome;Cellulare;E-mail\r\nM. Rossi;333 1234567;m@rossi.it\r\nAnna Verdi;+39 347 0000000;\r\n;1;x\r\n'),
  });
  await expect(page.getByRole('status').filter({ hasText: 'da creare' })).toHaveText('1 da creare, 0 da completare, 2 da saltare');
  await expect(page.getByText('Riga 4: Manca il nome', { exact: false })).toBeVisible();
  await page.getByLabel('Riga 2: M. Rossi').selectOption('merge');
  await clean(page);
  await page.getByRole('button', { name: 'Importa 2 clienti' }).click();
  await expect(page.getByTestId('log')).toHaveText('updateClient:Mario Rossi,createClient:Anna Verdi');
  await expect(page.getByText('1 nuovo cliente, 1 completato, 1 riga saltata.', { exact: false })).toBeVisible();
});

test('your data: export, and closing the account asks to type the word', async ({ page }) => {
  await page.goto(fixture);
  await page.getByRole('button', { name: 'Tutti i dati (JSON)' }).click();
  await expect(page.getByTestId('log')).toHaveText('full_json');
  await page.getByRole('button', { name: 'Chiudi account…' }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Chiudere l’account?' });
  const confirm = dialog.getByRole('button', { name: 'Elimina tutto' });
  await expect(confirm).toBeDisabled();
  await clean(page);
  await dialog.getByLabel('Scrivi ELIMINA per confermare').fill('elimin');
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel('Scrivi ELIMINA per confermare').fill('ELIMINA');
  await confirm.click();
  await expect(page.getByTestId('log')).toHaveText('closed');
});

test('a collaborator sees what is kept but no export and no account closing', async ({ page }) => {
  await page.goto(`${fixture}?role=member`);
  await expect(page.getByText('Solo il Titolare dell’impresa può esportare i dati.')).toBeVisible();
  await expect(page.getByRole('button', { name: /JSON|Chiudi account/ })).toHaveCount(0);
  await clean(page);
});
