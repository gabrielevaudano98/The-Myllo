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

const filtersPanel = (page: Page) => page.getByRole('dialog', { name: 'Filtra i preventivi' });
const openFilters = async (page: Page) => { await page.getByRole('button', { name: /^Filtra/ }).click(); return filtersPanel(page); };
const pressed = (panel: ReturnType<typeof filtersPanel>, group: 'Tipo' | 'Periodo', name: string) =>
  expect(panel.getByRole('group', { name: group }).getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true');

test('type filter, result line, reset and newest-first order by document date', async ({ page }) => {
  await page.goto(fixture + '?view=quotes');
  await expect(page.getByRole('heading', { level: 1, name: 'Preventivi' })).toBeVisible();
  await expect(rows(page)).toHaveCount(5);
  await expect(rows(page).first()).toHaveAttribute('data-quote-id', 'q4');
  let panel = await openFilters(page);
  await panel.getByRole('button', { name: 'Esterni' }).click();
  await panel.getByRole('button', { name: 'Mostra 1 preventivo' }).click();
  await expect(panel).toHaveCount(0);
  await expect(rows(page)).toHaveCount(1);
  const line = page.locator('.archive__count');
  await expect(line).toHaveText(/1 di 5 preventivi\s*Esterni/);
  await expect(line).not.toContainText('·');
  panel = await openFilters(page);
  await panel.getByRole('button', { name: 'Ultimi 30 giorni' }).click();
  await panel.getByRole('button', { name: 'Chiudi i filtri' }).click();
  await expect(line).toContainText('ultimi 30 giorni');
  await expect(page.getByRole('button', { name: /^Filtra/ })).toHaveText('Filtra2');
  panel = await openFilters(page);
  await panel.getByRole('button', { name: 'Altri lavori' }).click();
  await expect(panel.getByRole('button', { name: 'Chiudi', exact: true })).toBeVisible();
  await panel.getByRole('button', { name: 'Chiudi i filtri' }).click();
  await expect(page.getByRole('heading', { name: 'Nessun preventivo con questi filtri' })).toBeVisible();
  await page.getByRole('button', { name: 'Mostra tutti' }).click();
  await expect(rows(page)).toHaveCount(5);
  await noOverflow(page);
});

test('the filters open in a side panel and «Togli filtri» takes them off', async ({ page }) => {
  await page.goto(fixture + '?view=quotes');
  const panel = await openFilters(page);
  await pressed(panel, 'Tipo', 'Tutti i tipi');
  await pressed(panel, 'Periodo', 'Tutte le date');
  await expect(panel.getByRole('button', { name: 'Togli filtri' })).toHaveCount(0);
  await panel.getByRole('button', { name: 'Interni' }).click();
  await expect(panel.getByRole('button', { name: 'Mostra 2 preventivi' })).toBeVisible();
  const box = (await panel.boundingBox())!;
  expect(Math.round(box.x + box.width)).toBe(page.viewportSize()!.width);
  await panel.getByRole('button', { name: 'Togli filtri' }).click();
  await panel.getByRole('button', { name: 'Mostra 5 preventivi' }).click();
  await expect(rows(page)).toHaveCount(5);
});

test('a row says the state in words and records the outcome from its own button', async ({ page }) => {
  await page.goto(fixture + '?demo&view=quotes');
  const row = (id: string) => page.locator(`[data-quote-id="${id}"]`);
  await expect(row('d3a').locator('.client-state')).toHaveText('Bozza');
  await expect(row('d1a').locator('.client-state')).toHaveText('Richiama oggi');
  await expect(row('d2a').locator('.client-state')).toHaveText('Inviato 12 giorni fa');
  await expect(row('d4a').locator('.client-state')).toHaveText('Accettato');
  await expect(row('d5a').locator('.client-state')).toHaveText('Rifiutato');
  // Only a quote waiting for an answer has the button; every row keeps the menu, on phones too.
  await expect(page.getByRole('button', { name: /^Com’è andata\?/ })).toHaveCount(2);
  await expect(page.getByRole('button', { name: /^Altre azioni per/ })).toHaveCount(6);
  const button = page.getByRole('button', { name: 'Com’è andata? Facciata e balconi' });
  const size = (await button.boundingBox())!;
  expect(Math.min(size.width, size.height)).toBeGreaterThanOrEqual(44);
  await button.click();
  const dialog = page.getByRole('dialog', { name: 'Com’è andata?' });
  await dialog.getByRole('radio', { name: /^Accettato/ }).click();
  // The note is formatted and lands in the internal notes of the quote.
  await expect(dialog.getByText(/Restano a te, il cliente non le vede/)).toBeVisible();
  const note = dialog.getByRole('textbox', { name: /^Note interne/ });
  await note.fill('Inizio a marzo');
  await note.press('Control+a');
  await dialog.getByRole('button', { name: 'Grassetto' }).click();
  await dialog.getByRole('button', { name: 'Salva esito' }).click();
  await expect(page.getByTestId('created')).toHaveText('outcome:d2a:accept:');
  await expect(row('d2a').locator('.client-state')).toHaveText('Accettato');
  await expect(button).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 700 });
  await noOverflow(page);
  const saved = JSON.parse((await page.getByTestId('stored-notes').getAttribute('data-notes'))!) as { text: string; quoteId?: string; runs?: { marks?: string[] }[] }[];
  expect(saved.find(entry => entry.text === 'Inizio a marzo')).toMatchObject({ quoteId: 'd2a', runs: [{ marks: ['bold'] }] });
});

test('on a phone «Nuovo preventivo» leads the list and drops to the thumb when scrolled away', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 420 });
  await page.goto(fixture + '?demo&view=quotes');
  const first = page.locator('#new-quote-action');
  await expect(first).toHaveClass(/clients__new/);
  const drop = page.locator('.clients__drop');
  await expect(drop).toBeHidden();
  // A button of its own, not a row of the list; on its way out it closes around the «+».
  const gap = await first.evaluate(node => document.querySelector('.arch-list')!.getBoundingClientRect().top - node.getBoundingClientRect().bottom);
  expect(gap).toBeGreaterThanOrEqual(12);
  await expect(first).not.toHaveAttribute('data-gathering');
  await first.evaluate(node => window.scrollTo(0, node.getBoundingClientRect().top + window.scrollY - 20));
  await expect(first).toHaveAttribute('data-gathering');
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(drop).toHaveAttribute('data-state', 'away');
  await expect(drop).toHaveText('Nuovo preventivo');
  await drop.click();
  await expect(page.getByRole('dialog', { name: 'Nuovo preventivo' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Nuovo preventivo' })).toHaveCount(0);
  // Closing the dialog goes back in history, which restores the scroll on its own time.
  await expect(async () => {
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(drop).toBeHidden({ timeout: 2000 });
  }).toPass();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(drop).toHaveCount(0);
  await expect(page.locator('#new-quote-action')).toHaveClass(/archive__cta/);
});

test('a long archive mounts fifty rows at a time', async ({ page }) => {
  await page.goto(fixture + '?view=quotes&stock=120');
  await expect(rows(page)).toHaveCount(50);
  await page.getByRole('button', { name: 'Mostra altri (50 di 75)' }).click();
  await expect(rows(page)).toHaveCount(100);
  await expect(rows(page).nth(50).locator('.arch-row__main')).toBeFocused();
  await page.getByRole('button', { name: 'Mostra altri (25 di 25)' }).click();
  await expect(rows(page)).toHaveCount(125);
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
  await expect(page.getByRole('searchbox', { name: 'Cerca per numero, titolo o cliente' })).toBeVisible();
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
  let panel = await openFilters(page);
  await panel.getByRole('button', { name: 'Interni' }).click();
  await panel.getByRole('button', { name: 'Mostra 2 preventivi' }).click();
  await page.getByRole('button', { name: 'Clienti / Preventivi' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Clienti' })).toBeVisible();
  await page.getByRole('button', { name: 'Clienti / Preventivi' }).click();
  await expect(rows(page)).toHaveCount(2);
  panel = await openFilters(page);
  await pressed(panel, 'Tipo', 'Interni');
  await panel.getByRole('button', { name: 'Chiudi i filtri' }).click();
  await page.getByRole('combobox', { name: 'Ordina preventivi' }).selectOption('amount');
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Ordina preventivi' })).toHaveValue('amount');
  await expect(rows(page).first()).toHaveAttribute('data-quote-id', 'q1');
});

test('new quote in one step: inline new client with phone, type and suggested title', async ({ page }) => {
  await page.goto(fixture + '?view=quotes');
  await page.getByRole('button', { name: 'Nuovo preventivo' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nuovo preventivo' });
  const who = dialog.getByRole('combobox', { name: /cerca fra i tuoi clienti/i });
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

test('a name that matches no client shows the phone at once, checks it and saves it', async ({ page }) => {
  await page.goto(fixture + '?view=quotes');
  await page.getByRole('button', { name: 'Nuovo preventivo' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nuovo preventivo' });
  const who = dialog.getByRole('combobox', { name: /cerca fra i tuoi clienti/i });
  const phone = dialog.getByRole('textbox', { name: /^Telefono/ });
  await expect(phone).toHaveCount(0);
  await who.fill('Zeno Sintetico');
  await expect(dialog.getByText('Nuovo cliente', { exact: true })).toBeVisible();
  await expect(phone).toBeVisible();
  await phone.fill('12');
  await dialog.getByRole('button', { name: 'Crea preventivo' }).click();
  await expect(dialog.getByText(/troppo corto/)).toBeVisible();
  await phone.fill('333 7654321');
  await noOverflow(page);
  await dialog.getByRole('button', { name: 'Crea preventivo' }).click();
  await expect(page.getByTestId('created')).toHaveText('new:Zeno Sintetico tel 333 7654321:INTERNI:Tinteggiatura interni');
});

test('new quote for an existing client with the keyboard; Escape closes the sheet, or first the typed suggestions', async ({ page }) => {
  await page.goto(fixture + '?view=quotes');
  const opener = page.getByRole('button', { name: 'Nuovo preventivo' });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Nuovo preventivo' });
  const who = dialog.getByRole('combobox', { name: /cerca fra i tuoi clienti/i });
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

test('long client names stay within the row on phones and desktop', async ({ page }) => {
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

test('the state can always be changed, from any state to any other', async ({ page }) => {
  await page.goto(fixture + '?crm&view=quotes');
  const row = page.locator('[data-quote-id="q2"]');
  const dialog = page.getByRole('dialog', { name: 'Cambia stato' });
  const save = dialog.getByRole('button', { name: 'Salva stato' });
  const open = async () => {
    await page.getByRole('button', { name: 'Altre azioni per Facciata e balconi' }).click();
    await page.getByRole('menuitem', { name: 'Cambia stato' }).click();
  };
  const steps = [['Rifiutato', 'rejected', 'reject'], ['Accettato', 'accepted', 'accept'], ['Bozza', 'draft', 'draft'], ['Rifiutato', 'rejected', 'reject'], ['Inviato', 'waiting', 'send']];
  let current = 'Inviato';
  for (const [label, state, action] of steps) {
    await open();
    await expect(dialog.getByRole('radio', { name: current })).toBeChecked();
    await expect(save).toBeDisabled();
    await dialog.getByRole('radio', { name: label }).click();
    if (label === 'Rifiutato') await dialog.getByRole('button', { name: 'Prezzo' }).click();
    await noOverflow(page);
    await save.click();
    await expect(page.getByTestId('created')).toHaveText(`outcome:q2:${action}:${label === 'Rifiutato' ? 'price' : ''}`);
    await expect(row).toHaveAttribute('data-state', state);
    current = label;
  }
});

test('without the mini CRM there is no state to change', async ({ page }) => {
  await page.goto(fixture + '?crm&crmoff&view=quotes');
  await page.getByRole('button', { name: 'Altre azioni per Facciata e balconi' }).click();
  await expect(page.getByRole('menuitem', { name: 'Duplica preventivo' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Cambia stato' })).toHaveCount(0);
});

test('the state is the main filter and the row menu records the outcome', async ({ page }) => {
  await page.goto(fixture + '?crm&view=quotes');
  const chips = page.getByRole('group', { name: 'Filtra per stato' });
  await expect(chips.getByRole('button')).toHaveText(['Tutti 5', 'Da inviare 2', 'In attesa 2', 'Accettati 1']);
  await chips.getByRole('button', { name: 'In attesa 2' }).click();
  await expect(rows(page)).toHaveCount(2);
  await page.getByRole('button', { name: 'Altre azioni per Facciata e balconi' }).click();
  await expect(page.getByRole('menuitem')).toHaveText(['Apri cliente', 'Aggiungi telefono', 'Modifica contatti', 'Nuovo preventivo', 'Rinomina preventivo', 'Segna l’esito', 'Ricordami di richiamare', 'Cambia stato', 'Duplica preventivo', 'Elimina preventivo']);
  await page.getByRole('menuitem', { name: 'Segna l’esito' }).click();
  const dialog = page.getByRole('dialog', { name: 'Com’è andata?' });
  await dialog.getByRole('radio', { name: /^Accettato/ }).click();
  await dialog.getByRole('button', { name: 'Salva esito' }).click();
  await expect(page.getByTestId('created')).toHaveText('outcome:q2:accept:');
  await expect(rows(page)).toHaveCount(1);
  await expect(chips.getByRole('button', { name: 'Accettati 2' })).toBeVisible();
  await noOverflow(page);
});
