import { expect, test, type Page } from '@playwright/test';

const stored = (page: Page) => page.getByTestId('stored-quote');
const discountField = (page: Page) => page.getByRole('textbox', { name: 'Sconto (€)' });
// #134: the discount is in «Prezzi»; the PDF of these steps is in the header menu, forward moves validate on press.
const nextButton = (page: Page) => page.getByRole('button', { name: 'Prosegui al documento' });
const phase = (page: Page, name: RegExp) => page.getByRole('navigation', { name: 'Fasi del preventivo' }).getByRole('button', { name });
const pricesTitle = (page: Page) => page.getByRole('heading', { level: 2, name: 'Prezzi', exact: true });
async function expectPdf(page: Page, state: 'enabled' | 'disabled') {
  await page.getByRole('button', { name: 'Altre azioni' }).click();
  const item = page.getByRole('menuitem', { name: 'Anteprima PDF' });
  if (state === 'enabled') await expect(item).toBeEnabled(); else await expect(item).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(item).toHaveCount(0);
}
async function openPdf(page: Page) {
  await page.getByRole('button', { name: 'Altre azioni' }).click();
  await page.getByRole('menuitem', { name: 'Anteprima PDF' }).click();
}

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

async function openPrices(page: Page) {
  await page.goto('/tests/visual/quote.html?discount=100');
  await expect(page.getByRole('heading', { name: 'Lavorazioni', exact: true })).toBeVisible();
  await expect(page.locator('.quote-summary')).toContainText('100,00 €');
  await page.getByRole('button', { name: 'Prosegui ai prezzi' }).click();
  await expect(pricesTitle(page)).toBeVisible();
}

async function expectInvalid(page: Page, text: string) {
  const field = discountField(page);
  await expect(field).toHaveValue(text);
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  const errorId = await field.getAttribute('aria-describedby');
  expect(errorId).toBeTruthy();
  await expect(page.locator(`[id="${errorId}"]`)).toBeVisible();
  await expectPdf(page, 'disabled');
  await expect(page.locator('.quote-total strong')).toHaveText('Da verificare');
  await expect(page.locator('.quote-stepbar__total strong')).toHaveText('Da verificare');
  await expect(page.getByRole('dialog', { name: 'Anteprima preventivo' })).not.toBeVisible();
}

test('discount boundary values preserve input and block finalization only for invalid amounts', async ({ page }) => {
  await openPrices(page);
  const field = discountField(page);
  await field.fill('-10');
  await field.blur();
  await expectInvalid(page, '-10');
  await expect(stored(page)).toContainText('"discount":-10');
  // Leaving the step is blocked: the discount keeps the focus and its message.
  await nextButton(page).click();
  await expect(pricesTitle(page)).toBeVisible();
  await expect(field).toBeFocused();
  await phase(page, /^4 Invia/).click();
  await expect(pricesTitle(page)).toBeVisible();
  await expect(field).toBeFocused();
  for (const [value, expected] of [['0', '100,00 €'], ['0,01', '99,99 €'], ['99,99', '0,01 €'], ['100', '0,00 €']]) {
    await field.fill(value);
    await field.blur();
    await expect(field).toHaveValue(value);
    await expect(field).toHaveAttribute('aria-invalid', 'false');
    await expect(page.locator('.quote-total strong')).toHaveText(expected);
    await expectPdf(page, 'enabled');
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
  await expectPdf(page, 'enabled');
  await openPdf(page);
  await expect(page.getByRole('dialog', { name: 'Anteprima preventivo' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('link', { name: 'apri il PDF in una nuova scheda' })).toHaveAttribute('href', /^blob:/);
});

test('reducing subtotal or removing a line revalidates the existing discount without rewriting it', async ({ page }) => {
  await openPrices(page);
  const field = discountField(page);
  await field.fill('60');
  await expectPdf(page, 'enabled');
  await expect(page.locator('.quote-total strong')).toHaveText('40,00 €');
  // An unrelated estimate edit cannot hide or clamp the discount.
  await phase(page, /^1 Lavori/).click();
  await page.getByRole('button', { name: /Modifica lavorazione 1:/ }).click();
  await page.getByRole('textbox', { name: 'Quantità' }).fill('2');
  await expect(stored(page)).toContainText('"discount":60');
  await expectPdf(page, 'disabled');
  const problem = page.getByText('Lo sconto non è valido: correggilo per completare il preventivo.');
  await expect(problem).toBeVisible();
  // Jumping ahead stops at the step that blocks.
  await phase(page, /^4 Invia/).click();
  await expect(pricesTitle(page)).toBeVisible();
  await expect(field).toBeFocused();
  await expectInvalid(page, '60');
  await phase(page, /^1 Lavori/).click();
  await page.getByRole('button', { name: /Modifica lavorazione 1:/ }).click();
  await page.getByRole('button', { name: /Elimina Rasatura parete/ }).click();
  await page.getByRole('dialog', { name: 'Eliminare la lavorazione?' }).getByRole('button', { name: 'Elimina lavorazione' }).click();
  await expect(page.getByText('Nessuna lavorazione aggiunta.')).toBeVisible();
  await page.getByRole('button', { name: 'Correggi sconto' }).click();
  await expect(field).toBeFocused();
  await expectInvalid(page, '60');
  await expect(stored(page)).toContainText('"discount":60');
  await page.getByRole('button', { name: 'Cambia tema' }).click();
  await expectInvalid(page, '60');
  await page.screenshot({ path: test.info().outputPath('discount-invalid.png'), fullPage: true });
  await field.fill('0');
  await expectPdf(page, 'enabled');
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
    await expect(page.getByRole('button', { name: 'Altre azioni' })).toHaveCount(0);
    await field.fill('25');
    await expect(confirm).toBeEnabled();
    await expect(page.getByText('75,00 €', { exact: true })).toBeVisible();
    await expect(stored(page)).toHaveText(untouched);
    await confirm.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Restauro pareti e porte' })).toBeVisible();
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
    await openPrices(page);
    await openPdf(page);
    await expect(page.getByText(/(Generazione|Preparazione del) PDF…/)).toBeVisible();
    await discountField(page).fill('110');
    await expect(discountField(page)).toHaveValue('110');
    await expect(discountField(page)).toHaveAttribute('aria-invalid', 'true');
  } finally { releaseFont(); }
  await expect(page.getByText(/(Generazione|Preparazione del) PDF…/)).toHaveCount(0, { timeout: 30_000 });
  await expectPdf(page, 'disabled');
  await expect(page.getByRole('dialog', { name: 'Anteprima preventivo' })).not.toBeVisible();
  await expect(page.getByRole('button', { name: /Invia preventivo/ })).not.toBeVisible();
  expect(sends).toBe(0);
});
