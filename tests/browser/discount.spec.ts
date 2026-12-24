import { expect, test, type Page } from '@playwright/test';

const stored = (page: Page) => page.getByTestId('stored-quote');
const discountField = (page: Page) => page.getByRole('textbox', { name: 'Sconto (€)' });
const pdfButton = (page: Page) => page.getByRole('button', { name: 'PDF', exact: true });
// #44: forward moves stay enabled and validate on press (focus goes to the field to fix).
const nextButton = (page: Page) => page.getByRole('button', { name: 'Prosegui alle condizioni' });
const conditionsPhase = (page: Page) => page.getByRole('navigation', { name: 'Fasi del preventivo' }).getByRole('button', { name: /^3 Condizioni/ });

test.beforeEach(async ({ page, baseURL }) => {
  // Only serve the isolated fixture; no real authentication, email, or translation calls.
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
    if (url.origin === baseURL && !url.pathname.startsWith('/api/')) return route.continue();
    if (url.hostname === 'auth.example.invalid') return route.fulfill({ status: 200, contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': baseURL!, 'Access-Control-Allow-Credentials': 'true' }, body: 'null' });
    return route.abort();
  });
});

async function openWork(page: Page) {
  await page.goto('/tests/visual/quote.html?discount=100');
  await page.getByRole('button', { name: 'Prosegui ai lavori' }).click();
  await expect(page.getByRole('heading', { name: 'Lavorazioni' })).toBeVisible();
  await expect(page.locator('.quote-summary')).toContainText('100,00 €');
  await page.getByRole('button', { name: /Modifica lavorazione 1:/ }).click();
}

async function expectInvalid(page: Page, text: string) {
  const field = discountField(page);
  await expect(field).toHaveValue(text);
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  const errorId = await field.getAttribute('aria-describedby');
  expect(errorId).toBeTruthy();
  await expect(page.locator(`[id="${errorId}"]`)).toBeVisible();
  await expect(pdfButton(page)).toBeDisabled();
  await expect(page.locator('.quote-total strong')).toHaveText('Da verificare');
  await expect(page.locator('.quote-stepbar__total strong')).toHaveText('Da verificare');
  await expect(page.getByRole('dialog', { name: 'Anteprima preventivo' })).not.toBeVisible();
}

test('discount boundary values preserve input and block finalization only for invalid amounts', async ({ page }) => {
  await openWork(page);
  const field = discountField(page);
  await field.fill('-10');
  await field.blur();
  await expectInvalid(page, '-10');
  await expect(stored(page)).toContainText('"discount":-10');
  // Leaving the step is blocked: the discount keeps the focus and its message.
  await nextButton(page).click();
  await expect(page.getByRole('heading', { name: 'Voci di lavoro' })).toBeVisible();
  await expect(field).toBeFocused();
  await conditionsPhase(page).click();
  await expect(page.getByRole('heading', { name: 'Voci di lavoro' })).toBeVisible();
  await expect(field).toBeFocused();
  for (const [value, expected] of [['0', '100,00 €'], ['0,01', '99,99 €'], ['99,99', '0,01 €'], ['100', '0,00 €']]) {
    await field.fill(value);
    await field.blur();
    await expect(field).toHaveValue(value);
    await expect(field).toHaveAttribute('aria-invalid', 'false');
    await expect(page.locator('.quote-total strong')).toHaveText(expected);
    await expect(pdfButton(page)).toBeEnabled();
    await expect(nextButton(page)).toBeEnabled();
  }
  await field.fill('110');
  await field.blur();
  await expectInvalid(page, '110');
  await expect(stored(page)).toContainText('"discount":110');
  await field.fill('12abc');
  await expectInvalid(page, '12abc');
  await expect(stored(page)).toContainText('"discount":110');
  await field.fill('0,01');
  await expect(pdfButton(page)).toBeEnabled();
  await pdfButton(page).click();
  await page.getByRole('dialog', { name: 'Lingua e opzioni PDF' }).getByRole('button', { name: 'Conferma' }).click();
  await expect(page.getByRole('dialog', { name: 'Anteprima preventivo' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('link', { name: 'apri il PDF in una nuova scheda' })).toHaveAttribute('href', /^blob:/);
});

test('reducing subtotal or removing a line revalidates the existing discount without rewriting it', async ({ page }) => {
  await openWork(page);
  const field = discountField(page);
  await field.fill('60');
  await expect(pdfButton(page)).toBeEnabled();
  await expect(page.locator('.quote-total strong')).toHaveText('40,00 €');
  // An unrelated estimate edit cannot hide or clamp the discount.
  await page.getByRole('textbox', { name: 'Quantità' }).fill('2');
  await expectInvalid(page, '60');
  await expect(stored(page)).toContainText('"discount":60');
  await page.getByRole('navigation', { name: 'Fasi del preventivo' }).getByRole('button', { name: /^1 Dati/ }).click();
  await expect(pdfButton(page)).toBeDisabled();
  await expect(page.getByText('Lo sconto non è valido: correggilo nella fase Lavori per completare il preventivo.')).toBeVisible();
  // Jumping ahead stops at the step that blocks.
  await conditionsPhase(page).click();
  await expect(page.getByRole('heading', { name: 'Voci di lavoro' })).toBeVisible();
  await expect(field).toBeFocused();
  await expectInvalid(page, '60');
  await page.getByRole('button', { name: /Modifica lavorazione 1:/ }).click();
  await page.getByRole('button', { name: /Elimina Rasatura parete/ }).click();
  await page.getByRole('dialog', { name: 'Eliminare la lavorazione?' }).getByRole('button', { name: 'Elimina lavorazione' }).click();
  await expect(page.getByText('Nessuna lavorazione aggiunta.')).toBeVisible();
  await expectInvalid(page, '60');
  await expect(stored(page)).toContainText('"discount":60');
  await page.getByRole('button', { name: 'Cambia tema' }).click();
  await expectInvalid(page, '60');
  await page.screenshot({ path: test.info().outputPath('discount-invalid.png'), fullPage: true });
  await field.fill('0');
  await expect(pdfButton(page)).toBeEnabled();
  await expect(page.locator('.quote-total strong')).toHaveText('0,00 €');
});

for (const [scenario, initialDiscount, initialTotal] of [['legacy', -10, 110], ['legacy-excess', 110, 0]] as const) {
  test(`invalid historical quote (${scenario}) requires an explicit correction without automatic writes`, async ({ page }) => {
    await page.goto(`/tests/visual/quote.html?discount=${scenario}`);
    await expect(page.getByRole('heading', { name: 'Controlla gli importi' })).toBeVisible();
    const confirm = page.getByRole('button', { name: 'Conferma i nuovi importi' });
    const field = discountField(page);
    const untouched = JSON.stringify({ discount: initialDiscount, totalCost: initialTotal, writes: 0 });
    await expect(stored(page)).toHaveText(untouched);
    await expect(field).toHaveValue(String(initialDiscount));
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await expect(confirm).toBeDisabled();
    await expect(pdfButton(page)).not.toBeVisible();
    await field.fill('25');
    await expect(confirm).toBeEnabled();
    await expect(page.getByText('75,00 €', { exact: true })).toBeVisible();
    await expect(stored(page)).toHaveText(untouched);
    await confirm.click();
    await expect(page.getByRole('heading', { name: 'Preventivo 42' })).toBeVisible();
    await expect(stored(page)).toHaveText(JSON.stringify({ discount: 25, totalCost: 75, writes: 1 }));
  });
}

test('invalid edit while PDF generation awaits assets cannot open or send a stale snapshot', async ({ page }) => {
  let releaseFont!: () => void;
  const fontGate = new Promise<void>(resolve => { releaseFont = resolve; });
  // Hold a local PDF font (not a UI font) until the invalid edit is committed.
  await page.route('**/assets/fonts/WorkSans-Regular.ttf', async route => {
    await fontGate;
    await route.continue();
  });
  let sends = 0;
  page.on('request', request => { if (new URL(request.url()).pathname === '/api/send-quote') sends++; });
  try {
    await openWork(page);
    await pdfButton(page).click();
    await page.getByRole('dialog', { name: 'Lingua e opzioni PDF' }).getByRole('button', { name: 'Conferma' }).click();
    await expect(page.getByRole('button', { name: 'Generazione…' })).toBeVisible();
    await discountField(page).fill('110');
    await expect(discountField(page)).toHaveValue('110');
    await expect(discountField(page)).toHaveAttribute('aria-invalid', 'true');
  } finally { releaseFont(); }
  await expect(pdfButton(page)).toBeDisabled({ timeout: 30_000 });
  await expect(page.getByRole('dialog', { name: 'Anteprima preventivo' })).not.toBeVisible();
  await expect(page.getByRole('button', { name: /Invia preventivo/ })).not.toBeVisible();
  expect(sends).toBe(0);
});
