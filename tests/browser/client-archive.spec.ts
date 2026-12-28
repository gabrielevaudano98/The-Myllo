import { expect, test, type Page } from '@playwright/test';

const fixture = '/tests/visual/client-archive.html';
const longName = /^Costruzioni_Edili_Internazionali/;

test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return (['blob:', 'data:'].includes(url.protocol) || url.hostname === '127.0.0.1') ? route.continue() : route.abort();
  });
});

const isPhone = (page: Page) => page.viewportSize()!.width < 600;

test('long client name wraps without horizontal overflow and keeps the menu reachable', async ({ page }) => {
  await page.goto(fixture);
  await expect(page.getByText(longName).first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  if (isPhone(page)) {
    // On a phone the other actions are in the client sheet, which must fit too.
    await expect(page.getByRole('button', { name: /^Altre azioni per / })).toHaveCount(0);
    await page.getByText(longName).first().click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  }
  const menuButton = page.getByRole('button', { name: /Altre azioni per Costruzioni_Edili/ });
  await expect(menuButton).toBeVisible();
  const box = await menuButton.boundingBox();
  expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
});

test('overflow menu: aria state, Escape closes and returns focus, delete is the last danger item', async ({ page }) => {
  await page.goto(fixture + (isPhone(page) ? '?sheet=b' : ''));
  const trigger = page.getByRole('button', { name: 'Altre azioni per Zeta' });
  await expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('menuitem', { name: 'Elimina cliente' })).toHaveCount(0);
  await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  const menu = page.getByRole('menu', { name: 'Altre azioni per Zeta' });
  await expect(menu.getByRole('menuitem').first()).toBeFocused();
  await expect(menu.getByRole('menuitem').last()).toHaveText('Elimina cliente');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toBeFocused();
  await trigger.click();
  await menu.getByRole('menuitem', { name: 'Elimina cliente' }).click();
  await expect(page.getByTestId('deleted')).toHaveText('b');
});

test('contact actions only for contacts that exist: call on the row, the rest in the menu', async ({ page }) => {
  await page.goto(fixture);
  const call = page.getByRole('link', { name: 'Chiama Álvaro' });
  await expect(call).toHaveAttribute('href', 'tel:+390141000000');
  expect((await call.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect(page.getByRole('link', { name: 'Chiama Zeta' })).toHaveCount(0);
  if (isPhone(page)) return; // WhatsApp and email are one tap away, in the client sheet
  await page.getByRole('button', { name: 'Altre azioni per Álvaro' }).click();
  const menu = page.getByRole('menu', { name: 'Altre azioni per Álvaro' });
  await expect(menu.getByRole('menuitem', { name: 'Scrivi un messaggio' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Altre azioni per Zeta' }).click();
  await expect(page.getByRole('menu', { name: 'Altre azioni per Zeta' }).getByRole('menuitem', { name: 'Scrivi un messaggio' })).toHaveCount(0);
});

test('empty archive and zero results are different states', async ({ page }) => {
  await page.goto(fixture + '?view=empty');
  await expect(page.getByRole('heading', { name: 'Nessun cliente ancora' })).toBeVisible();
  await expect(page.getByRole('searchbox')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Aggiungi il primo cliente' })).toBeVisible();
  await page.goto(fixture);
  await page.getByRole('button', { name: 'Cerca', exact: true }).click();
  await page.getByRole('searchbox').fill('nessuno qui');
  await expect(page.getByRole('heading', { name: 'Nessun cliente corrisponde a “nessuno qui”' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: '0 di 3 clienti' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancella ricerca' }).click();
  await expect(page.locator('[data-client-id]')).toHaveCount(3);
  // Accent-insensitive search
  await page.getByRole('searchbox').fill('ALVARO');
  await expect(page.locator('[data-client-id]')).toHaveCount(1);
});

test('client sheet: actionable contacts, registry data and quote rows with a delete menu', async ({ page }) => {
  await page.goto(fixture + '?view=sheet');
  await expect(page.getByRole('heading', { level: 1, name: 'Álvaro' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Chiama/ })).toHaveAttribute('href', 'tel:+390141000000');
  await page.getByRole('button', { name: 'Scrivi', exact: true }).click();
  const write = page.getByRole('dialog', { name: 'Scrivi un messaggio' });
  await expect(write.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute('href', /^https:\/\/wa\.me\/390141000000/);
  await expect(write.getByRole('link', { name: 'Email' })).toHaveAttribute('href', /^mailto:alvaro@example\.com\?subject=/);
  await page.keyboard.press('Escape');
  await expect(page.getByText('Via Esempio 1, 14100 Asti (AT)')).toBeVisible();
  for (const link of await page.locator('.client-sheet__actions > *').all()) expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  // Registry data after the quotes on phones, beside them on desktop.
  const info = (await page.getByRole('region', { name: 'Dati del cliente' }).boundingBox())!;
  const quotes = (await page.getByRole('region', { name: 'Preventivi', exact: true }).boundingBox())!;
  if (page.viewportSize()!.width >= 1100) expect(info.x).toBeGreaterThanOrEqual(quotes.x + quotes.width);
  else expect(info.y).toBeGreaterThanOrEqual(quotes.y + quotes.height);
  // No commercial data: no state and no next step are made up.
  await expect(page.getByRole('heading', { name: 'Prossimo passo' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Altre azioni per Tinteggiatura appartamento 70 m²' }).click();
  await page.getByRole('menuitem', { name: 'Elimina preventivo' }).click();
  await expect(page.getByTestId('created')).toHaveText('delete:q4');
  await page.getByRole('button', { name: 'Nuovo preventivo' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nuovo preventivo' });
  await expect(dialog.getByRole('radio', { name: 'Interni' })).toBeChecked();
  await dialog.getByRole('radio', { name: 'Altri lavori' }).check();
  await expect(dialog.getByRole('textbox', { name: 'Titolo del preventivo' })).toHaveValue('Lavori di finitura');
  await dialog.getByRole('textbox', { name: 'Titolo del preventivo' }).fill('Cancello');
  await dialog.getByRole('button', { name: 'Crea preventivo' }).click();
  await expect(page.getByTestId('created')).toHaveText('c:GENERICA:Cancello');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});

test('chosen sort persists across reload', async ({ page }) => {
  await page.goto(fixture);
  await page.getByRole('combobox', { name: 'Ordina elenco' }).selectOption('alphabetical_reverse');
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Ordina elenco' })).toHaveValue('alphabetical_reverse');
  await expect(page.locator('[data-client-id]').first()).toHaveAttribute('data-client-id', 'b');
});

test('long list: 50 rows at a time, "Mostra altri" announces and moves focus, search reaches hidden rows', async ({ page }) => {
  await page.goto(fixture + '?many=120');
  const rows = page.locator('[data-client-id]');
  await expect(rows).toHaveCount(50);
  await expect(page.getByRole('status').filter({ hasText: '123 clienti' })).toBeVisible();
  const more = page.getByRole('button', { name: /^Mostra altri/ });
  await expect(more).toHaveText('Mostra altri (50 di 73)');
  await more.click();
  await expect(rows).toHaveCount(100);
  await expect(page.locator('[aria-live="polite"]').filter({ hasText: 'Mostrati 100 di 123 clienti' })).toBeAttached();
  await expect(rows.nth(50).locator('.arch-row__main')).toBeFocused();
  await page.getByRole('button', { name: /^Mostra altri/ }).click();
  await expect(rows).toHaveCount(123);
  await expect(page.getByRole('button', { name: /^Mostra altri/ })).toHaveCount(0);
  await expect(rows.nth(100).locator('.arch-row__main')).toBeFocused();
  // Search filters the full list, including rows that were never shown, and resets the window.
  await page.getByRole('button', { name: 'Cerca', exact: true }).click();
  await page.getByRole('searchbox').fill('ultimo nascosto');
  await expect(rows).toHaveCount(1);
  await expect(page.getByRole('status').filter({ hasText: '1 di 123 clienti' })).toBeVisible();
  await page.getByRole('button', { name: 'Chiudi la ricerca' }).click();
  await expect(rows).toHaveCount(50);
  await expect(page.getByRole('button', { name: /^Mostra altri/ })).toBeVisible();
});

test('short lists have no "Mostra altri" button', async ({ page }) => {
  await page.goto(fixture);
  await expect(page.getByRole('button', { name: /^Mostra altri/ })).toHaveCount(0);
});

test('client list by situation: chips with counts, follow-up order and the filter kept on return', async ({ page }) => {
  await page.goto(fixture + '?crm');
  const chips = page.getByRole('group', { name: 'Filtra per situazione' });
  await expect(chips.getByRole('button')).toHaveText(['Tutti 3', 'Da richiamare 1', 'In attesa 1', 'Da inviare 1']);
  const rows = page.locator('[data-client-id]');
  await expect(rows.filter({ hasText: 'Zeta' })).toContainText('Inviato 12 giorni fa');
  await page.getByRole('combobox', { name: 'Ordina elenco' }).selectOption('follow');
  await expect(rows.first()).toHaveAttribute('data-client-id', 'a');
  await expect(rows.first()).toContainText('Richiama oggi');
  await chips.getByRole('button', { name: 'Da inviare 1' }).click();
  await expect(rows).toHaveCount(1);
  await expect(page.getByRole('status').filter({ hasText: '1 di 3 clienti' })).toBeVisible();
  await rows.first().locator('.arch-row__main').click();
  await page.getByRole('button', { name: 'Clienti', exact: true }).click();
  const active = chips.getByRole('button', { name: 'Da inviare 1' });
  await expect(active).toHaveAttribute('aria-pressed', 'true');
  await expect(active).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});

test('next step on the client sheet: draft, waiting, follow-up due', async ({ page }) => {
  const next = page.getByRole('region', { name: 'Prossimo passo' });
  await page.goto(fixture + '?crm&sheet=c');
  await expect(next.getByRole('button', { name: 'Completa e invia' })).toBeVisible();
  await next.getByRole('button', { name: 'Completa e invia' }).click();
  await expect(page.getByTestId('created')).toHaveText('open:q4');

  await page.goto(fixture + '?crm&sheet=b');
  await expect(page.getByRole('button', { name: 'Aggiungi telefono' })).toBeVisible();
  await next.getByRole('button', { name: 'Ricordami di richiamare' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Tra 3 giorni' }).click();
  await expect(page.getByTestId('created')).toHaveText('followup:q2:set');
  await next.getByRole('button', { name: 'Segna l’esito' }).click();
  const dialog = page.getByRole('dialog', { name: 'Com’è andata?' });
  await expect(dialog.getByRole('button', { name: 'Salva esito' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Rifiutato' }).click();
  await dialog.getByRole('button', { name: 'Prezzo' }).click();
  await dialog.getByRole('button', { name: 'Salva esito' }).click();
  await expect(page.getByTestId('created')).toHaveText('outcome:q2:reject:price');

  await page.goto(fixture + '?crm&sheet=a');
  // The answer often comes during the call: the outcome is one tap away.
  await expect(next.getByRole('button', { name: 'Segna l’esito' })).toBeVisible();
  await next.getByRole('button', { name: 'Ristrutturazione uffici piano terra' }).click();
  await expect(page.getByTestId('created')).toHaveText('open:q1');
  await next.getByRole('button', { name: 'Già richiamato' }).click();
  await expect(page.getByTestId('created')).toHaveText('followup:q1:done');
  await expect(next.getByRole('button', { name: 'Segna l’esito' })).toBeVisible();
});

test('coming back from a client keeps the rows already shown', async ({ page }) => {
  await page.goto(fixture + '?many=120');
  const rows = page.locator('[data-client-id]');
  await page.getByRole('button', { name: /^Mostra altri/ }).click();
  await expect(rows).toHaveCount(100);
  await rows.nth(80).locator('.arch-row__main').click();
  await page.getByRole('button', { name: 'Clienti', exact: true }).click();
  await expect(rows).toHaveCount(100);
});

test('the address opens the maps; a town alone does not', async ({ page }) => {
  await page.goto(fixture + '?view=sheet');
  await expect(page.getByRole('link', { name: 'Apri in Mappe' })).toHaveAttribute('href', /Via%20Esempio%201/);
  await page.goto(fixture + '?sheet=b');
  await expect(page.getByRole('link', { name: 'Apri in Mappe' })).toHaveCount(0);
});

test('«Cerca» opens the field, Escape clears then closes it, focus goes back to the button', async ({ page }) => {
  await page.goto(fixture + '?demo');
  await expect(page.getByRole('searchbox')).toHaveCount(0);
  const open = page.getByRole('button', { name: 'Cerca', exact: true });
  expect((await open.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await open.click();
  const field = page.getByRole('searchbox');
  await expect(field).toBeFocused();
  await field.fill('betulle');
  await expect(page.locator('[data-client-id]')).toHaveCount(1);
  await field.press('Escape');
  await expect(field).toHaveValue('');
  await expect(page.locator('[data-client-id]')).toHaveCount(6);
  await field.press('Escape');
  await expect(field).toHaveCount(0);
  await expect(open).toBeFocused();
});

test('«Filtra» narrows by town and work, says so, and is kept when coming back', async ({ page }) => {
  await page.goto(fixture + '?demo');
  const filters = page.getByRole('button', { name: /^Filtra/ }).filter({ hasNotText: 'situazione' });
  await expect(filters).toHaveAttribute('aria-expanded', 'false');
  await filters.click();
  const panel = page.getByRole('dialog', { name: 'Filtra i clienti' });
  await panel.getByRole('combobox', { name: 'Città' }).selectOption({ label: 'Torino' });
  await expect(page.locator('[data-client-id]')).toHaveCount(3);
  await expect(panel.getByRole('button', { name: 'Mostra 3 clienti' })).toBeVisible();
  await expect(page.locator('.archive__count')).toHaveText('3 di 6 clientiTorino');
  await expect(filters).toContainText('1');
  await panel.getByRole('group', { name: 'Ultimo preventivo' }).getByRole('button', { name: 'Nessun preventivo' }).click();
  await expect(page.locator('[data-client-id]')).toHaveCount(1);
  await panel.getByRole('button', { name: 'Mostra 1 cliente' }).click();
  await expect(panel).toHaveCount(0);
  await expect(filters).toBeFocused();
  await page.getByText('Carla Prova').click();
  await page.getByRole('button', { name: 'Clienti', exact: true }).click();
  await expect(page.locator('[data-client-id]')).toHaveCount(1);
  // On a phone the filters are taken off in the panel, elsewhere also beside the count.
  if (isPhone(page)) await filters.click();
  await page.getByRole('button', { name: 'Togli filtri' }).click();
  await expect(page.locator('[data-client-id]')).toHaveCount(6);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});

test('the filters take the whole height: beside the page where there is room, the whole screen on a phone', async ({ page }) => {
  await page.goto(fixture + '?demo');
  const { width, height } = page.viewportSize()!;
  const main = page.locator('#workspace-main');
  const before = (await main.boundingBox())!;
  await page.getByRole('button', { name: /^Filtra/ }).click();
  const panel = page.getByRole('dialog', { name: 'Filtra i clienti' });
  await expect.poll(async () => { const box = (await panel.boundingBox())!; return Math.round(box.x + box.width); }).toBe(width);
  const box = (await panel.boundingBox())!;
  expect(Math.round(box.height)).toBe(height);
  if (width < 600) expect(Math.round(box.width)).toBe(width);
  if (width >= 1024) await expect.poll(async () => { const now = (await main.boundingBox())!; return now.x + now.width <= box.x + 1; }).toBe(true);
  for (const button of await panel.getByRole('button').all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  if (width < 600) await panel.getByRole('button', { name: 'Chiudi i filtri' }).click();
  // A tap outside only closes: the client under it is not opened.
  else await page.mouse.click(200, 400);
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: 'Clienti' })).toBeVisible();
  await expect.poll(async () => (await main.boundingBox())!.width).toBe(before.width);
});

test('«Raggruppa per» puts every client under one heading and is remembered on the device', async ({ page }) => {
  await page.goto(fixture + '?demo');
  await page.getByRole('button', { name: /^Filtra/ }).click();
  await page.getByRole('group', { name: 'Raggruppa per' }).getByRole('button', { name: 'Città' }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.clients__group-title > :first-child')).toHaveText(['Chieri', 'Moncalieri', 'Rivoli', 'Torino']);
  await expect(page.getByRole('region', { name: 'Torino' }).locator('[data-client-id]')).toHaveCount(3);
  await expect(page.locator('[data-client-id]')).toHaveCount(6);
  await page.reload();
  await expect(page.getByRole('heading', { level: 2, name: /Moncalieri/ })).toBeVisible();
  await page.getByRole('button', { name: /^Filtra/ }).click();
  await page.getByRole('group', { name: 'Raggruppa per' }).getByRole('button', { name: 'Nessun gruppo' }).click();
  await expect(page.locator('.clients__group-title')).toHaveCount(0);
});

test('amount, phone and menu keep the same place in every row, also when one is missing', async ({ page }) => {
  await page.goto(fixture + '?demo');
  await expect(page.locator('[data-client-id]')).toHaveCount(6);
  const right = (selector: string) => page.locator(selector).evaluateAll(nodes => [...new Set(nodes.map(node => Math.round(node.getBoundingClientRect().right)))]);
  expect(await right('.client-row .arch-row__call')).toHaveLength(1);
  expect(await right('.client-row .arch-row__slot')).toHaveLength(1);
  if (isPhone(page)) return; // the amount is below the name, the menu in the sheet
  expect(await right('.client-row .arch-row__aside')).toHaveLength(1);
  expect(await right('.client-row .arch-row__menu')).toHaveLength(1);
});

test('a client without a phone has a different icon that adds the number in place', async ({ page }) => {
  await page.goto(fixture + '?demo');
  const row = page.locator('[data-client-id="d4"]');
  await expect(row.getByRole('link')).toHaveCount(0);
  const add = row.getByRole('button', { name: 'Aggiungi il telefono di Elena Modello' });
  const box = (await add.boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  const call = page.getByRole('link', { name: 'Chiama Anna Esempio' });
  expect(Math.round((await call.boundingBox())!.x)).toBe(Math.round(box.x));
  expect(await add.evaluate(node => getComputedStyle(node).color)).not.toBe(await call.evaluate(node => getComputedStyle(node).color));
  await add.click();
  const dialog = page.getByRole('dialog', { name: 'Aggiungi telefono' });
  const field = dialog.getByRole('textbox', { name: 'Telefono' });
  await expect(field).toBeFocused();
  await field.press('Enter');
  await expect(dialog.getByText('Scrivi il numero di telefono.')).toBeVisible();
  await field.fill('12');
  await dialog.getByRole('button', { name: 'Salva numero' }).click();
  await expect(dialog.getByText(/troppo corto/)).toBeVisible();
  await field.fill('+39 011 000 0004');
  await field.press('Enter');
  await expect(dialog).toHaveCount(0);
  const link = row.getByRole('link', { name: 'Chiama Elena Modello' });
  await expect(link).toHaveAttribute('href', 'tel:+390110000004');
  await expect(link).toBeFocused();
});

test('«Scrivi» starts from the message that fits, keeps the corrections and sends nothing by itself', async ({ page }) => {
  await page.goto(fixture + '?demo&sheet=d1');
  await page.getByRole('button', { name: 'Scrivi', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Scrivi un messaggio' });
  await expect(dialog.getByRole('button', { name: 'Chiedi una risposta' })).toHaveAttribute('aria-pressed', 'true');
  const text = dialog.getByRole('textbox', { name: 'Testo' });
  await expect(text).toHaveValue(/«Tinteggiatura appartamento»[^]*Imbianchino Prova$/);
  await text.fill('Buonasera & grazie');
  await dialog.getByRole('button', { name: 'Scrivi tu' }).click();
  await expect(text).toHaveValue('');
  await dialog.getByRole('button', { name: 'Chiedi una risposta' }).click();
  await expect(text).toHaveValue('Buonasera & grazie');
  await expect(dialog.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute('href', 'https://wa.me/390110000001?text=Buonasera%20%26%20grazie');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});

test('the story says what happened, newest first, and opens the quotes', async ({ page }) => {
  await page.goto(fixture + '?demo&sheet=d1');
  const story = page.getByRole('region', { name: 'Storia' });
  await expect(story.getByRole('listitem')).toHaveCount(5);
  await story.getByRole('button', { name: /^Mostra tutto/ }).click();
  await expect(story.getByRole('listitem').last()).toContainText('Cliente aggiunto');
  await story.getByRole('button', { name: 'Rasatura corridoio' }).first().click();
  await expect(page.getByTestId('created')).toHaveText('open:d1b');
});

test('the parts of the sheet are one tap away on narrow screens', async ({ page }) => {
  await page.goto(fixture + '?demo&sheet=d1');
  const bar = page.getByRole('navigation', { name: 'Parti della scheda' });
  if (page.viewportSize()!.width >= 1100) { await expect(bar).toHaveCount(0); return; }
  await bar.getByRole('button', { name: 'Storia' }).click();
  await expect(page.getByRole('heading', { name: 'Storia' })).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Storia' })).toBeInViewport();
  await expect(bar).toBeInViewport();
  await expect(bar.getByRole('button', { name: 'Storia' })).toHaveAttribute('aria-current', 'true');
  for (const item of await bar.getByRole('button').all()) expect((await item.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

test('the list says the first thing to do for each client and filters on it', async ({ page }) => {
  await page.goto(fixture + '?demo');
  await expect(page.locator('[data-client-id="d1"]')).toContainText('Misurare il soffitto del bagno');
  await page.getByRole('button', { name: /^Filtra/ }).click();
  await page.getByRole('group', { name: 'Attività' }).getByRole('button', { name: 'Oggi o scadute' }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-client-id]')).toHaveCount(2);
  await expect(page.getByRole('status').filter({ hasText: '2 di 6 clienti' })).toBeVisible();
  if (isPhone(page)) return;
  await page.getByRole('button', { name: 'Altre azioni per Anna Esempio' }).click();
  await page.getByRole('menuitem', { name: 'Segna l’esito' }).click();
  const dialog = page.getByRole('dialog', { name: 'Com’è andata?' });
  await dialog.getByRole('button', { name: 'Accettato' }).click();
  await dialog.getByRole('button', { name: 'Salva esito' }).click();
  await expect(page.getByTestId('created')).toHaveText('outcome:d1a:accept:');
});

test('on a phone «Nuovo cliente» is the first row, and drops above the thumb once it has scrolled away', async ({ page }) => {
  await page.goto(fixture + '?demo');
  const buttons = page.getByRole('button', { name: 'Nuovo cliente' });
  await expect(buttons).toHaveCount(1);
  if (!isPhone(page)) { await expect(page.locator('.archive__head').getByRole('button', { name: 'Nuovo cliente' })).toBeVisible(); return; }
  // Six clients: a short window, or there would be nothing to scroll.
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 480 });
  const drop = page.locator('.clients__drop');
  await expect(drop).toBeHidden();
  expect((await buttons.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(drop).toBeVisible();
  await drop.evaluate(node => Promise.all(node.getAnimations({ subtree: true }).map(animation => animation.finished)));
  // Never over the phone of a client, nor over the last row at the end of the list.
  const box = (await drop.boundingBox())!;
  const call = (await page.locator('.client-row .arch-row__call').last().boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(call.x);
  const last = (await page.locator('.client-row').last().boundingBox())!;
  expect(last.y + last.height).toBeLessThanOrEqual(box.y);
  // Back at the top it returns into the row, which is whole again; the next time it drops as before.
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(drop).toHaveAttribute('data-state', 'returning');
  await expect(drop).toBeHidden();
  await expect(drop).toHaveAttribute('data-state', 'home');
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(drop).toHaveAttribute('data-state', 'away');
  await drop.click();
  await expect(page.getByTestId('created')).toHaveText('new-client');
});

test('an arrow says that more situations are past the edge, shows them and then goes', async ({ page }) => {
  await page.goto(fixture + '?demo');
  const arrow = page.getByRole('button', { name: 'Mostra altre situazioni' });
  const last = page.getByRole('group', { name: 'Filtra per situazione' }).getByRole('button').last();
  await expect(last).toBeAttached();
  if (!isPhone(page)) { await expect(arrow).toHaveCount(0); return; }
  await expect(last).not.toBeInViewport({ ratio: .99 });
  expect((await arrow.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect(async () => {
    if (await arrow.count()) await arrow.click({ timeout: 1000 });
    await expect(arrow).toHaveCount(0, { timeout: 600 });
  }).toPass();
  await expect(last).toBeInViewport({ ratio: .99 });
});
