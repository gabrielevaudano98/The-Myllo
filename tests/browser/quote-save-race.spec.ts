import { expect, test, type Page } from '@playwright/test';

// Regression for #71: room save outcome, retry guard and fast successive edits.
test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
    if (url.origin === baseURL && !url.pathname.startsWith('/api/')) return route.continue();
    return route.abort();
  });
});

const storedRooms = (page: Page) => page.getByTestId('stored-rooms').evaluate(n => JSON.parse(n.textContent || '{}'));

// The room form is a single page since #43 (no inner steps): open it and save from its bar.
const roomHeading = (page: Page) => page.getByRole('heading', { level: 1, name: 'Modifica stanza' });
async function openRoomAtLastStep(page: Page) {
  await page.getByRole('button', { name: 'Prosegui ai lavori' }).click();
  await page.locator('.quote-room-open', { hasText: 'Soggiorno' }).click();
  await expect(roomHeading(page)).toBeVisible();
}

test('rejected local commit: no positive toast, fields stay editable, retry saves once', async ({ page }) => {
  await page.goto('/tests/visual/quote.html?rooms=1&slow=1');
  await openRoomAtLastStep(page);
  await page.getByRole('button', { name: 'Simula errore salvataggio' }).click();
  await page.getByRole('button', { name: 'Salva stanza', exact: true }).click();

  await expect(page.getByRole('alert').filter({ hasText: 'Stanza non salvata' })).toBeVisible();
  await expect(page.getByText(/Stanza salvata/)).toHaveCount(0);
  await expect(roomHeading(page)).toBeVisible();
  // Notes sit in a closed disclosure since #43: the room name proves the form stays editable.
  const roomName = page.getByRole('textbox', { name: 'Nome stanza' });
  await expect(roomName).toBeEditable();
  await roomName.fill('Soggiorno dopo l’errore');
  expect((await storedRooms(page)).writes).toBe(0);

  await page.getByRole('button', { name: 'Simula errore salvataggio' }).click();
  const retry = page.getByRole('button', { name: 'Riprova', exact: true });
  await retry.click();
  await retry.click({ force: true, timeout: 1000 }).catch(() => { /* already disabled or closed */ });
  await expect(page.getByText('Stanza salvata sul dispositivo.')).toBeVisible();
  await expect(roomHeading(page)).toHaveCount(0);
  expect((await storedRooms(page)).writes).toBe(1);
});

test('offline: the toast separates local save from pending sync', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false }));
  await page.goto('/tests/visual/quote.html?rooms=1');
  await openRoomAtLastStep(page);
  await page.getByRole('button', { name: 'Salva stanza', exact: true }).click();
  await expect(page.getByText('Stanza salvata sul dispositivo. Sarà sincronizzata quando torni online.')).toBeVisible();
  expect((await storedRooms(page)).writes).toBe(1);
});

test('two items added quickly with slow storage are both kept with the right total', async ({ page }) => {
  await page.goto('/tests/visual/quote.html?rows=empty&type=generic&slow=1');
  await page.getByRole('button', { name: 'Prosegui ai lavori' }).click();
  for (let i = 1; i <= 2; i++) {
    await page.getByRole('button', { name: 'Aggiungi lavorazione' }).click();
    await page.getByRole('textbox', { name: `Descrizione lavorazione ${i}` }).fill(`Voce ${i}`);
    await page.getByRole('radiogroup', { name: `Unità di addebito lavorazione ${i}` }).getByRole('radio', { name: 'Pezzi' }).click();
    await page.getByRole('textbox', { name: `Prezzo (€) lavorazione ${i}` }).fill(String(10 * i));
    await page.getByRole('textbox', { name: `Quantità lavorazione ${i}` }).fill('1');
  }
  await page.getByRole('textbox', { name: /Sconto/ }).fill('5');
  await expect(page.locator('.quote-total strong')).toHaveText('25,00 €');
  await expect.poll(async () => (await page.getByTestId('stored-all').evaluate(n => JSON.parse(n.textContent || '{}'))))
    .toMatchObject({ work: ['Voce 1', 'Voce 2'], discount: 5 });
});
