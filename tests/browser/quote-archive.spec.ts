import { expect, test, type Page } from '@playwright/test';

// Synthetic fixture (#39): quote archive, filters, search and direct creation.
const fixture = '/tests/visual/client-archive.html';
const rows = (page: Page) => page.locator('[data-quote-id]');
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return (['blob:', 'data:'].includes(url.protocol) || url.hostname === '127.0.0.1') ? route.continue() : route.abort();
  });
});

test('type filter, result line, reset and newest-first order by document date', async ({ page }) => {
  await page.goto(fixture + '?view=quotes');
  await expect(page.getByRole('heading', { level: 1, name: 'Preventivi' })).toBeVisible();
  await expect(rows(page)).toHaveCount(5);
  await expect(rows(page).first()).toHaveAttribute('data-quote-id', 'q4');
  await page.getByRole('button', { name: 'Filtri' }).click();
  const type = page.getByRole('combobox', { name: 'Tipo di preventivo' });
  await type.selectOption('ESTERNI');
  await expect(rows(page)).toHaveCount(1);
  await expect(page.getByRole('status').filter({ hasText: '1 di 5 preventivi · Esterni' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Periodo' }).selectOption('30d');
  await expect(page.getByRole('status').filter({ hasText: 'Esterni · ultimi 30 giorni' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Filtri (2)' })).toBeVisible();
  await type.selectOption('GENERICA');
  await expect(page.getByRole('heading', { name: 'Nessun preventivo con questi filtri' })).toBeVisible();
  await page.getByRole('button', { name: 'Mostra tutti' }).click();
  await expect(rows(page)).toHaveCount(5);
  await noOverflow(page);
});

test('search across tabs keeps the term; quote number, subject and client name all match', async ({ page }) => {
  await page.goto(fixture);
  await page.getByRole('searchbox').fill('zeta');
  await expect(page.locator('[data-client-id]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Clienti / Preventivi' }).click();
  await expect(page.getByRole('searchbox')).toHaveValue('zeta');
  await expect(rows(page)).toHaveCount(2);
  await page.getByRole('searchbox').fill('2026/12-14');
  await expect(rows(page)).toHaveCount(1);
  await page.getByRole('searchbox').fill('facciata');
  await expect(rows(page)).toHaveCount(1);
  await page.getByRole('searchbox').fill('nessuno');
  await expect(page.getByRole('heading', { name: 'Nessun preventivo corrisponde a “nessuno”' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancella ricerca' }).click();
  await expect(rows(page)).toHaveCount(5);
});

test('filters survive leaving and returning to the archive; sort persists across reload', async ({ page }) => {
  await page.goto(fixture + '?view=quotes');
  await page.getByRole('button', { name: 'Filtri' }).click();
  await page.getByRole('combobox', { name: 'Tipo di preventivo' }).selectOption('INTERNI');
  await page.getByRole('button', { name: 'Clienti / Preventivi' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Clienti' })).toBeVisible();
  await page.getByRole('button', { name: 'Clienti / Preventivi' }).click();
  await expect(page.getByRole('combobox', { name: 'Tipo di preventivo' })).toHaveValue('INTERNI');
  await expect(rows(page)).toHaveCount(2);
  await page.getByRole('combobox', { name: 'Ordina preventivi' }).selectOption('amount');
  await page.reload();
  await page.getByRole('button', { name: 'Filtri' }).click();
  await expect(page.getByRole('combobox', { name: 'Ordina preventivi' })).toHaveValue('amount');
  await expect(rows(page).first()).toHaveAttribute('data-quote-id', 'q1');
});

test('new quote in one step: inline new client, type and subject', async ({ page }) => {
  await page.goto(fixture + '?view=quotes');
  const opener = page.getByRole('button', { name: 'Nuovo preventivo' });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Nuovo preventivo' });
  await dialog.getByRole('button', { name: 'Crea preventivo' }).click();
  await expect(dialog.getByText('Scegli un cliente oppure aggiungine uno nuovo')).toBeVisible();
  await dialog.getByRole('radio', { name: /Nuovo cliente/ }).check();
  await expect(dialog.getByRole('textbox', { name: 'Nome del nuovo cliente' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Crea preventivo' }).click();
  await expect(dialog.getByText('Inserisci il nome del nuovo cliente')).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Nome del nuovo cliente' }).fill('Lia Esempio');
  await dialog.getByRole('radio', { name: 'Esterni' }).click();
  await dialog.getByRole('textbox', { name: /Oggetto/ }).fill('Ponteggio');
  await noOverflow(page);
  await dialog.getByRole('button', { name: 'Crea preventivo' }).click();
  await expect(page.getByTestId('created')).toHaveText('new:Lia Esempio:ESTERNI:Ponteggio');
  await expect(dialog).toHaveCount(0);
});

test('new quote for an existing client; Escape closes and returns focus', async ({ page }) => {
  await page.goto(fixture + '?view=quotes');
  const opener = page.getByRole('button', { name: 'Nuovo preventivo' });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Nuovo preventivo' });
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  await opener.click();
  await dialog.getByRole('radio', { name: /Zeta/ }).check();
  await dialog.getByRole('button', { name: 'Crea preventivo' }).click();
  await expect(page.getByTestId('created')).toHaveText('b:INTERNI:');
});

test('row menu opens the client or deletes; empty archive offers creation', async ({ page }) => {
  await page.goto(fixture + '?view=quotes');
  await page.getByRole('button', { name: 'Altre azioni per Facciata e balconi' }).click();
  await page.getByRole('menuitem', { name: 'Elimina preventivo' }).click();
  await expect(page.getByTestId('created')).toHaveText('delete:b:q2');
  await page.getByRole('button', { name: 'Altre azioni per Facciata e balconi' }).click();
  await page.getByRole('menuitem', { name: 'Apri cliente' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Zeta' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Preventivi', exact: true })).toBeVisible();
  await page.goto(fixture + '?view=quotes-empty');
  await expect(page.getByRole('heading', { name: 'Nessun preventivo ancora' })).toBeVisible();
  await expect(page.getByRole('searchbox')).toHaveCount(0);
  await page.getByRole('button', { name: 'Crea il primo preventivo' }).click();
  await expect(page.getByRole('dialog', { name: 'Nuovo preventivo' })).toBeVisible();
});

test('long client names stay within the row on phones and in the table', async ({ page }) => {
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(fixture + '?view=quotes');
    const row = rows(page).filter({ hasText: 'Ristrutturazione uffici' });
    const client = row.locator('[title^="Costruzioni_Edili"]');
    await expect(client).toBeVisible();
    expect((await client.boundingBox())!.height).toBeLessThanOrEqual(56);
    await noOverflow(page);
  }
});

test('the state is the main filter and the row menu records the outcome', async ({ page }) => {
  await page.goto(fixture + '?crm&view=quotes');
  const chips = page.getByRole('group', { name: 'Filtra per stato' });
  await expect(chips.getByRole('button')).toHaveText(['Tutti 5', 'Da inviare 2', 'In attesa 2', 'Accettati 1']);
  await chips.getByRole('button', { name: 'In attesa 2' }).click();
  await expect(rows(page)).toHaveCount(2);
  await page.getByRole('button', { name: 'Altre azioni per Facciata e balconi' }).click();
  await expect(page.getByRole('menuitem')).toHaveText(['Segna l’esito', 'Ricordami di richiamare', 'Apri cliente', 'Elimina preventivo']);
  await page.getByRole('menuitem', { name: 'Segna l’esito' }).click();
  const dialog = page.getByRole('dialog', { name: 'Com’è andata?' });
  await dialog.getByRole('button', { name: 'Accettato' }).click();
  await dialog.getByRole('button', { name: 'Salva esito' }).click();
  await expect(page.getByTestId('created')).toHaveText('outcome:q2:accept:');
  await expect(rows(page)).toHaveCount(1);
  await expect(chips.getByRole('button', { name: 'Accettati 2' })).toBeVisible();
  await noOverflow(page);
});
