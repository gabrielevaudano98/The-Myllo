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
  await page.getByRole('button', { name: 'Cerca', exact: true }).click();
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

test('new quote in one step: inline new client with phone, type and suggested title', async ({ page }) => {
  await page.goto(fixture + '?view=quotes');
  await page.getByRole('button', { name: 'Nuovo preventivo' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nuovo preventivo' });
  const who = dialog.getByRole('combobox', { name: 'Per chi è il lavoro?' });
  await expect(who).toBeFocused();
  await dialog.getByRole('button', { name: 'Crea preventivo' }).click();
  await expect(dialog.getByText('Scegli un cliente o scrivi il nome di quello nuovo')).toBeVisible();
  await expect(who).toBeFocused();
  await who.fill('Lia Esempio');
  await dialog.getByRole('option', { name: 'Crea «Lia Esempio» come nuovo cliente' }).click();
  const phone = dialog.getByRole('textbox', { name: /^Telefono/ });
  await expect(phone).toBeFocused();
  await phone.fill('12');
  await dialog.getByRole('button', { name: 'Crea preventivo' }).click();
  await expect(dialog.getByText(/troppo corto/)).toBeVisible();
  await phone.fill('333 1234567');
  const title = dialog.getByRole('textbox', { name: 'Titolo del preventivo' });
  await expect(title).toHaveValue('Tinteggiatura interni');
  await dialog.getByRole('radio', { name: 'Esterni' }).check();
  await expect(title).toHaveValue('Tinteggiatura facciata');
  await title.fill('Ponteggio');
  await dialog.getByRole('radio', { name: 'Altri lavori' }).check();
  await expect(title).toHaveValue('Ponteggio');
  await dialog.getByRole('radio', { name: 'Esterni' }).check();
  await noOverflow(page);
  await dialog.getByRole('button', { name: 'Crea preventivo' }).click();
  await expect(page.getByTestId('created')).toHaveText('new:Lia Esempio tel 333 1234567:ESTERNI:Ponteggio');
  await expect(dialog).toHaveCount(0);
});

test('new quote for an existing client with the keyboard; Escape closes the sheet, or first the typed suggestions', async ({ page }) => {
  await page.goto(fixture + '?view=quotes');
  const opener = page.getByRole('button', { name: 'Nuovo preventivo' });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Nuovo preventivo' });
  const who = dialog.getByRole('combobox', { name: 'Per chi è il lavoro?' });
  await expect(dialog.getByRole('option')).toHaveCount(3);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  await opener.click();
  await who.fill('zet');
  await expect(dialog.getByRole('option')).toHaveCount(2);
  await who.press('Escape');
  await expect(dialog.getByRole('listbox')).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await who.press('ArrowDown');
  await expect(dialog.getByRole('option')).toHaveCount(2);
  await who.press('ArrowDown');
  await who.press('ArrowUp');
  await expect(dialog.getByRole('option', { name: /^Zeta/ })).toHaveAttribute('aria-selected', 'true');
  await who.press('Enter');
  await expect(dialog.getByRole('button', { name: 'Cambia' })).toBeVisible();
  await expect(dialog.getByRole('radio', { name: 'Interni' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Cambia' }).click();
  await expect(who).toBeFocused();
  await expect(who).toHaveValue('');
  await dialog.getByRole('option', { name: /^Zeta/ }).click();
  await dialog.getByRole('textbox', { name: 'Titolo del preventivo' }).fill('');
  await dialog.getByRole('button', { name: 'Crea preventivo' }).click();
  await expect(page.getByTestId('created')).toHaveText('b:INTERNI:Tinteggiatura interni');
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
