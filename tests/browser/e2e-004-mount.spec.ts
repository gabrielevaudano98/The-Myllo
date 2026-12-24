import { expect, test, type Page } from '@playwright/test';

// 0.0.4 mount (P3-A): four ICP flows on the real editor with device data only (tests/visual/mount.tsx).
// Network: the fixture is served, everything else is aborted. The device is offline for the app.

const stepper = (page: Page) => page.getByRole('navigation', { name: 'Fasi del preventivo' });
const phase = (page: Page, name: RegExp) => stepper(page).getByRole('button', { name });
/** The first channel is the main action: in the fixed bar on phones, in the card on desktop. */
const channel = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const stored = async (page: Page) => JSON.parse(await page.getByTestId('stored').textContent() ?? '{}');

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
    if (url.origin === baseURL && !url.pathname.startsWith('/api/')) return route.continue();
    return route.abort();
  });
  // Offline phone: no connection for the app, Web Share with files available, wa.me recorded.
  await page.addInitScript(() => {
    const w = window as unknown as { __shared: unknown[]; __opened: string[] };
    w.__shared = []; w.__opened = [];
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (data: { files?: File[]; text?: string }) => {
      w.__shared.push({ files: (data.files ?? []).map(f => ({ name: f.name, type: f.type, size: f.size })), text: data.text });
    } });
    window.open = ((url?: string | URL) => { w.__opened.push(String(url)); return null; }) as typeof window.open;
  });
});

const shared = (page: Page) => page.evaluate(() => (window as unknown as { __shared: { files: { type: string; size: number }[]; text?: string }[] }).__shared);

test('1 · imbianchino da solo, offline: il PDF parte su WhatsApp senza passaggi in più', async ({ page }) => {
  await page.goto('/tests/visual/mount.html');
  await phase(page, /^3 Invia/).click();
  // No customer area and no 0005 on this device: two channels, no «Copia link», no status chip.
  for (const name of ['Invia su WhatsApp', 'Invia per email']) await expect(channel(page, name)).toBeVisible();
  await expect(channel(page, 'Copia link')).toHaveCount(0);
  await expect(page.getByText('Sei offline: l’email partirà alla connessione.')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Bozza/ })).toHaveCount(0);
  // Private or company: never preselected, kept on the quote.
  const kind = page.getByRole('radiogroup', { name: 'Il cliente è' });
  await expect(kind.getByRole('radio', { checked: true })).toHaveCount(0);
  await kind.getByRole('radio', { name: 'Privato' }).click();
  await expect(kind.getByRole('radio', { name: 'Privato' })).toBeChecked();
  await channel(page, 'Invia su WhatsApp').click();
  await expect.poll(async () => (await shared(page)).length, { timeout: 30_000 }).toBe(1);
  const [share] = await shared(page);
  expect(share.files[0].type).toBe('application/pdf');
  expect(share.files[0].size).toBeGreaterThan(1000);
  // Solo user: nothing to confirm afterwards.
  await expect(page.getByRole('dialog', { name: 'L’hai mandato al cliente?' })).toHaveCount(0);
});

test('2 · collaboratore: aggiunge una voce da «I miei prezzi» con il prezzo dell’impresa', async ({ page }) => {
  await page.goto('/tests/visual/mount.html?catalog=1');
  // The editor opens on Lavori: the search is right there.
  const search = page.getByRole('combobox', { name: 'Aggiungi lavorazione' });
  await search.fill('idro');
  await expect(page.getByRole('listbox', { name: 'I miei prezzi' }).getByRole('option').first()).toContainText('Idropittura lavabile');
  await page.getByRole('listbox', { name: 'I miei prezzi' }).getByRole('option').first().click();
  await expect.poll(async () => (await stored(page)).names).toContain('Idropittura lavabile');
  // The copied row carries the list price (7,00 €/m²) and can go back to the list.
  await expect(page.locator('.quote-work-item').filter({ hasText: 'Idropittura lavabile' })).toContainText('7,00');
});

test('3 · 60 righe, IVA 10% e acconto: invio registrato, promemoria e revisione successiva', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/tests/visual/mount.html?commerce=1&rows=60');
  await phase(page, /^2 Prezzi/).click();
  const pricing = page.getByRole('region', { name: 'Prezzi e IVA' });
  await pricing.getByLabel('IVA', { exact: true }).selectOption('rate');
  await pricing.getByRole('radio', { name: '10%' }).click();
  await pricing.getByRole('button', { name: /Altre opzioni di prezzo/ }).click();
  await pricing.getByRole('textbox', { name: /Acconto alla conferma/ }).fill('30');
  await pricing.getByRole('textbox', { name: /Acconto alla conferma/ }).blur();
  await expect.poll(async () => (await stored(page)).pricing?.vat?.ratePct ?? (await stored(page)).pricing?.vat?.rate).toBe(10);
  const totals = pricing.locator('.pricing__list');
  await expect(totals).toContainText('6.000,00');
  await expect(totals).toContainText('600,00');
  await expect(totals).toContainText('6.600,00');
  await expect(totals).toContainText('1.980,00');
  await phase(page, /^3 Invia/).click();
  await expect(page.getByTestId('delivery-summary')).toContainText('6.600,00');
  // Nothing sent yet: no history on the page.
  await expect(page.locator('.quote-sent')).toBeEmpty();

  await channel(page, 'Invia su WhatsApp').click();
  const confirm = page.getByRole('dialog', { name: 'L’hai mandato al cliente?' });
  await expect(confirm).toBeVisible({ timeout: 30_000 });
  await confirm.getByRole('button', { name: 'Sì, l’ho mandato' }).click();
  const remind = page.getByRole('dialog', { name: 'Vuoi ricordarti di richiamare?' });
  await remind.getByRole('button', { name: 'Tra 3 giorni' }).click();
  await expect(remind).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Inviato/ })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Versioni inviate' })).toContainText('Versioni inviate (1)');

  // The header menu opens the same list.
  await page.getByRole('button', { name: 'Altre azioni' }).click();
  await page.getByRole('menuitem', { name: 'Versioni inviate' }).click();
  await expect(page.getByText('Le versioni inviate si aprono quando torni online.')).toBeVisible();

  // A change after the send: the customer still has version 1.
  await phase(page, /^1 Lavori/).click();
  await page.getByRole('button', { name: /Modifica lavorazione 1:/ }).click();
  await page.getByRole('textbox', { name: /Descrizione lavorazione 1/ }).fill('Tinteggiatura soggiorno');
  await expect(page.getByText(/Il cliente ha ancora la versione 1/)).toBeVisible();
});

test('3b · «Copia link»: il link si dichiara attivo solo dopo l’attivazione e la risposta del server', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/tests/visual/mount.html?commerce=1&link=1');
  await phase(page, /^3 Invia/).click();
  for (const name of ['Invia su WhatsApp', 'Copia link', 'Invia per email']) await expect(channel(page, name)).toBeVisible();
  await channel(page, 'Copia link').click();
  const dialog = page.getByRole('dialog', { name: 'Attivare il link per il cliente?' });
  await expect(dialog).toContainText('Il cliente può aprire il link solo dopo l’attivazione.');
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(/\/c\/#[A-Za-z0-9_-]{43}$/);
  await dialog.getByRole('button', { name: 'Non ancora' }).click();
  await expect(page.getByText('Il link non è ancora attivo: il cliente non può aprirlo.')).toBeVisible();

  await channel(page, 'Copia link').click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link); // same link until it is activated
  await dialog.getByRole('button', { name: 'Attiva il link' }).click();
  await page.getByRole('dialog', { name: 'Vuoi ricordarti di richiamare?' }).getByRole('button', { name: 'Non serve' }).click();
  // Offline: the server has not answered, so the link is not called active.
  await expect(page.getByText('Il link non è ancora attivo: si attiva quando la sincronizzazione è completa.')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Inviato/ })).toBeVisible();
});

test('4 · forfettario con una voce facoltativa: fuori dal totale, mostrata a parte', async ({ page }) => {
  await page.goto('/tests/visual/mount.html?forfettario=1&rows=2');
  await phase(page, /^1 Lavori/).click();
  await expect(page.locator('.quote-work-item').filter({ hasText: 'Smalto ringhiera' })).toContainText('Facoltativa · fuori totale');
  await page.getByRole('button', { name: /Modifica lavorazione 2:/ }).click();
  await page.locator('.quote-work-item').nth(1).getByText('Altre opzioni').click();
  await page.getByRole('checkbox', { name: /Facoltativa lavorazione 2/ }).check();
  await expect.poll(async () => (await stored(page)).optional).toBe(2);
  await page.getByRole('checkbox', { name: /Facoltativa lavorazione 2/ }).uncheck();
  await expect.poll(async () => (await stored(page)).optional).toBe(1);

  await phase(page, /^2 Prezzi/).click();
  const pricing = page.getByRole('region', { name: 'Prezzi e IVA' });
  const totals = pricing.locator('.pricing__totals');
  await expect(totals).toContainText('200,00');
  await expect(totals).not.toContainText('350,00');
  await expect(totals).toContainText('Lavorazioni facoltative: 150,00 €, non comprese nel totale');
  await expect(pricing).toContainText(/forfettario/i);
});

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const file = { name: 'parete.png', mimeType: 'image/png', buffer: PNG };
const openRoom = async (page: Page) => {
  await phase(page, /^1 Lavori/).click();
  await page.getByRole('button', { name: /^Cucina/ }).click();
};
const storedRooms = async (page: Page) => (await stored(page)).rooms as { name: string; extras: string[]; photos: string[] }[];

test('5 · senza archivio foto: la stanza si comporta come prima, foto solo sul telefono', async ({ page }) => {
  await page.goto('/tests/visual/mount.html?interni=1');
  await openRoom(page);
  await page.getByRole('button', { name: /Note e foto/ }).click();
  await page.locator('#photo-upload').setInputFiles(file);
  await expect(page.getByRole('img', { name: 'parete.png' })).toHaveAttribute('src', /^data:/);
  await expect(page.getByRole('radiogroup', { name: /Chi vede/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Salva stanza' }).click();
  await expect.poll(async () => (await storedRooms(page))[0].photos).toEqual(['none']);
});

test('6 · con l’archivio foto: «Solo per te», stato di caricamento e miniatura blob', async ({ page }) => {
  await page.goto('/tests/visual/mount.html?interni=1&storage=1');
  await openRoom(page);
  await page.getByRole('button', { name: /Note e foto/ }).click();
  await page.getByTestId('attachment-input').setInputFiles(file);
  await expect(page.getByRole('radio', { name: 'Solo per te' })).toBeChecked();
  await expect(page.locator('.attachment-thumb__state')).toHaveText('Solo su questo dispositivo');
  await expect(page.locator('.attachment-thumb img')).toHaveAttribute('src', /^blob:/);
  await page.getByRole('button', { name: 'Salva stanza' }).click();
  await expect.poll(async () => (await storedRooms(page))[0].photos).toEqual(['internal']);
  await page.getByRole('button', { name: /^Cucina/ }).click();
  await expect(page.locator('.attachment-thumb__state')).toHaveText('In attesa di rete');
});

test('7 · extra di stanza da «I miei prezzi»', async ({ page }) => {
  await page.goto('/tests/visual/mount.html?interni=1&catalog=1');
  await openRoom(page);
  await page.getByRole('button', { name: 'Aggiungi lavorazione' }).click();
  const picker = page.getByRole('dialog', { name: 'Aggiungi lavorazione' });
  // Only the user's own works, plus the painting they have not priced yet: no Myllo prices.
  await expect(picker.getByRole('listitem')).toHaveCount(5);
  await expect(picker.getByRole('button', { name: /Raschiatura/ })).toHaveCount(0);
  await picker.getByRole('button', { name: /Rasatura armata/ }).click();
  await expect(page.getByRole('button', { name: 'Già nei miei prezzi' })).toBeDisabled();
  await page.getByRole('button', { name: 'Salva stanza' }).click();
  await expect.poll(async () => (await storedRooms(page))[0].extras).toContain('Rasatura armata:14');
});

test('7b · una stanza nuova parte dal prezzo della propria tinteggiatura, senza risultare modificata', async ({ page }) => {
  await page.goto('/tests/visual/mount.html?interni=1&catalog=1&painting=1');
  await page.getByRole('button', { name: 'Aggiungi stanza' }).click();
  // Paint and rate are on the row, without opening it.
  const quick = page.getByRole('group', { name: 'Pittura e prezzo' });
  await expect(quick.getByRole('textbox', { name: /^Prezzo/ })).toHaveValue('9,5');
  // The products are the user's own paints.
  await expect(quick.getByLabel('Pittura').locator('option')).toHaveText([/Idropittura lavabile · 7,00/]);
  expect(await page.evaluate(() => { const event = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; })).toBe(false);
});

test('8 · «Duplica stanza» dall’elenco e «Salva come modello» dal menu', async ({ page }) => {
  await page.goto('/tests/visual/mount.html?interni=1&catalog=1');
  await page.getByRole('button', { name: 'Altre azioni per Cucina' }).click();
  await page.getByRole('menuitem', { name: 'Duplica stanza' }).click();
  await expect.poll(async () => (await storedRooms(page)).map(room => room.name)).toEqual(['Cucina', 'Cucina 2']);

  await page.getByRole('button', { name: 'Altre azioni', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Salva come modello' }).click();
  const dialog = page.getByRole('dialog', { name: 'Salva come modello' });
  await expect(dialog).toContainText('Cliente, numero, data e foto non vengono copiati.');
  await dialog.getByRole('textbox', { name: 'Nome del modello' }).fill('Cucina tipo');
  await dialog.getByRole('button', { name: 'Salva modello' }).click();
  await expect(page.getByText(/Modello «Cucina tipo» salvato/)).toBeVisible();
});
