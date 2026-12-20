import { expect, test, type Page } from '@playwright/test';

async function assertNoHorizontalOverflow(page: Page) {
  const dimensions = await page.evaluate(() => ({
    content: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
    viewport: window.innerWidth,
  }));
  expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport + 1);
}

test.beforeEach(async ({ page, baseURL }) => {
  // Synthetic UI fixtures must never use live Neon, Resend or translation APIs.
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
    if (url.origin === baseURL && !url.pathname.startsWith('/api/')) return route.continue();
    if (url.hostname === 'auth.example.invalid') return route.fulfill({
      status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': baseURL!, 'Access-Control-Allow-Credentials': 'true' }, body: 'null',
    });
    return route.abort();
  });
});

test('registry search, empty state, customer and form in light and dark', async ({ page }) => {
  await page.goto('/tests/visual/');
  await expect(page.getByRole('heading', { name: 'Clienti' })).toBeVisible();
  await page.getByRole('searchbox').fill('Nessuna corrispondenza');
  await expect(page.getByRole('heading', { name: /Nessun cliente corrisponde/ })).toBeVisible();
  await page.getByRole('button', { name: 'Cancella ricerca' }).click();
  await page.getByText('Maria Rossi', { exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Maria Rossi' })).toBeVisible();
  await assertNoHorizontalOverflow(page);
  await page.getByRole('button', { name: 'Tema', exact: true }).click();
  await page.getByRole('button', { name: 'Modifica contatti' }).click();
  await page.locator('#client-name').fill('');
  await page.getByRole('button', { name: 'Salva modifiche' }).click();
  await expect(page.getByText('Inserisci un nome.').first()).toBeVisible();
  await assertNoHorizontalOverflow(page);
  await page.screenshot({ path: test.info().outputPath('customer-form.png'), fullPage: true });
});

test('PDF options keyboard, focus, selected language and fallback', async ({ page }) => {
  await page.goto('/tests/visual/pdf.html');
  await page.getByRole('button', { name: 'Apri opzioni PDF' }).click();
  const options = page.getByRole('dialog', { name: 'Lingua e opzioni PDF' });
  await expect(options).toBeVisible();
  await expect(options.getByRole('heading', { name: 'Lingua e opzioni PDF' })).toBeFocused();
  const heading = await options.getByRole('heading').boundingBox();
  expect(heading?.y).toBeGreaterThanOrEqual(0);
  await options.getByRole('button', { name: 'Polski' }).click();
  await expect(options.getByRole('button', { name: 'Polski' })).toHaveAttribute('aria-pressed', 'true');
  await assertNoHorizontalOverflow(page);
  await page.screenshot({ path: test.info().outputPath('pdf-options.png') });
  await page.keyboard.press('Escape');
  await expect(options).not.toBeVisible();
  await expect(page.getByRole('button', { name: 'Apri opzioni PDF' })).toBeFocused();
  await page.getByRole('button', { name: 'Apri anteprima PDF' }).click();
  const preview = page.getByRole('dialog', { name: 'Anteprima preventivo' });
  await expect(preview.getByText('Destinatario · cliente@example.com')).toBeVisible();
  await expect(preview.getByRole('link', { name: 'apri il PDF in una nuova scheda' })).toBeVisible();
  await assertNoHorizontalOverflow(page);
  await page.keyboard.press('Escape');
  await expect(preview).not.toBeVisible();
});

test('quote draft, editable rows, save failure retry, real synthetic PDF', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/tests/visual/quote.html');
  await expect(page.getByRole('heading', { name: 'Preventivo 42' })).toBeVisible();
  await page.getByRole('button', { name: 'Nuovo modulo' }).click();
  await expect(page.getByRole('button', { name: 'Prosegui ai lavori' })).toBeDisabled();
  await page.getByRole('button', { name: 'Annulla', exact: true }).click();
  await page.getByRole('button', { name: 'Prosegui ai lavori' }).click();
  await expect(page.getByRole('heading', { name: 'Lavorazioni' })).toBeVisible();
  await page.getByRole('button', { name: /Modifica voce 1:/ }).click();
  await page.getByRole('textbox', { name: 'Quantità' }).fill('2,5');
  await expect(page.getByText('62,50 €').first()).toBeVisible();
  await assertNoHorizontalOverflow(page);
  await page.screenshot({ path: test.info().outputPath('quote-work.png'), fullPage: true });
  await page.getByRole('button', { name: 'Simula errore salvataggio' }).click();
  await page.getByRole('textbox', { name: 'Quantità' }).fill('3');
  await expect(page.getByRole('alert')).toContainText('Salvataggio non riuscito');
  await page.getByRole('button', { name: 'Simula errore salvataggio' }).click();
  await page.getByRole('button', { name: 'Riprova', exact: true }).click();
  await expect(page.getByRole('alert')).not.toBeVisible();
  await page.getByRole('button', { name: 'PDF', exact: true }).click();
  await page.getByRole('dialog', { name: 'Lingua e opzioni PDF' }).getByRole('button', { name: 'Conferma' }).click();
  const preview = page.getByRole('dialog', { name: 'Anteprima preventivo' });
  await expect(preview).toBeVisible({ timeout: 30_000 });
  await expect(preview.getByRole('link', { name: 'apri il PDF in una nuova scheda' })).toBeVisible();
  const blobUrl = await preview.getByRole('link', { name: 'apri il PDF in una nuova scheda' }).getAttribute('href');
  expect(blobUrl).toMatch(/^blob:/);
  const signature = await page.evaluate(async url => (await (await fetch(url!)).text()).slice(0, 5), blobUrl);
  expect(signature).toBe('%PDF-');
  expect(errors).toEqual([]);
});

test('local font actually loaded without Google Fonts', async ({ page }) => {
  const externalFonts: string[] = [];
  page.on('request', request => { if (/fonts\.(googleapis|gstatic)\.com/.test(request.url())) externalFonts.push(request.url()); });
  await page.goto('/tests/visual/');
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.fonts.check('16px "Work Sans"'))).toBe(true);
  expect(externalFonts).toEqual([]);
});

test('prepared Italian PDF is available without a connection', async ({ page }) => {
  await page.goto('/tests/visual/quote.html');
  await expect(page.getByRole('heading', { name: 'Preventivo 42' })).toBeVisible();
  await page.evaluate(async () => {
    const path = '/src/services/pdfLoader.ts';
    const loader = await import(/* @vite-ignore */ path);
    await loader.preparePdfExport();
  });
  await page.context().setOffline(true);
  await page.getByRole('button', { name: 'PDF', exact: true }).click();
  await page.getByRole('dialog', { name: 'Lingua e opzioni PDF' }).getByRole('button', { name: 'Conferma' }).click();
  const preview = page.getByRole('dialog', { name: 'Anteprima preventivo' });
  await expect(preview).toBeVisible({ timeout: 30_000 });
  await expect(preview.getByRole('link', { name: 'apri il PDF in una nuova scheda' })).toBeVisible();
});


test('short names and formatted telephone search across archives', async ({ page }) => {
  await page.goto('/tests/visual/');
  const search = page.getByRole('searchbox');
  await search.fill('+39 (011) 123-4567');
  await expect(page.getByText('Maria Rossi', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Clienti / Preventivi' }).click();
  await expect(page.getByText('Lavori', { exact: true })).toBeVisible();
  await search.fill('2025/01-42');
  await expect(page.getByText('Lavori', { exact: true })).toBeVisible();
  await search.fill('20250142');
  await expect(page.getByRole('heading', { name: /Nessun preventivo corrisponde/ })).toBeVisible();
  await page.getByRole('button', { name: 'Modulo', exact: true }).click();
  for (const [value, expected] of [['Li', 'Li'], ['D’Angelo', 'D’Angelo'], ['  Li  ', 'Li']]) {
    const name = page.locator('#client-name');
    const save = page.getByRole('button', { name: /Salva Modifiche/i });
    await name.fill('   ');
    await save.click();
    await expect(page.locator('#client-name-error')).toHaveText('Inserisci un nome.');
    await expect(page.getByRole('alert')).toContainText('C’è un campo da correggere');
    await name.fill(value);
    await save.click();
    await expect(page.getByRole('heading', { name: expected, exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Modifica contatti' }).click();
    await expect(page.locator('#client-name')).toHaveValue(expected);
  }
});
