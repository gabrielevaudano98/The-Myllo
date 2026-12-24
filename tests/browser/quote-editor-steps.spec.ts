import { expect, test, type Page } from '@playwright/test';

// #44: one four-step path for every quote type, per-step validation, resume, live total, summary.
// Synthetic fixture only: no authentication, email or translation calls.
test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
    if (url.origin === baseURL && !url.pathname.startsWith('/api/')) return route.continue();
    return route.abort();
  });
});

const stepper = (page: Page) => page.getByRole('navigation', { name: 'Fasi del preventivo' });
const phase = (page: Page, name: RegExp) => stepper(page).getByRole('button', { name });
const stepTitle = (page: Page) => page.locator('#quote-step-title');

async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
}

for (const [label, query, workTitle] of [
  ['interni', 'rooms=1', 'Ambienti e misure'],
  ['esterni', 'rows=empty&type=external', 'Facciata e lavorazioni'],
  ['generico', '', 'Voci di lavoro'],
] as const) {
  test(`same four steps for ${label}, without horizontal scroll`, async ({ page }) => {
    await page.goto(`/tests/visual/quote.html?${query}`);
    await expect(page.getByRole('heading', { name: 'Preventivo 42' })).toBeVisible();
    await expect(stepper(page).getByRole('button')).toHaveCount(4);
    for (const name of [/^1 Dati/, /^2 Lavori/, /^3 Condizioni/, /^4 Riepilogo/]) await expect(phase(page, name)).toBeVisible();
    await expect(phase(page, /^1 Dati/)).toHaveAttribute('aria-current', 'step');
    await expect(stepTitle(page)).toHaveText('Cliente e oggetto');
    await noHorizontalOverflow(page);
    await page.getByRole('button', { name: 'Prosegui ai lavori' }).click();
    await expect(stepTitle(page)).toHaveText(workTitle);
    await expect(stepTitle(page)).toBeFocused();
    await expect(phase(page, /^2 Lavori/)).toHaveAttribute('aria-current', 'step');
    await noHorizontalOverflow(page);
    await page.getByRole('button', { name: 'Prosegui alle condizioni' }).click();
    await expect(stepTitle(page)).toHaveText('Moduli e note');
    await noHorizontalOverflow(page);
    await page.getByRole('button', { name: 'Prosegui al riepilogo' }).click();
    await expect(stepTitle(page)).toHaveText('Riepilogo');
    await expect(page.getByTestId('delivery-summary')).toBeVisible();
    await noHorizontalOverflow(page);
    // Back never validates and lands on the previous step.
    await page.getByRole('button', { name: 'Torna a Condizioni' }).click();
    await expect(stepTitle(page)).toHaveText('Moduli e note');
  });
}

test('step 1 requires a subject: focus, specific message, and jumping ahead stops there', async ({ page }) => {
  await page.goto('/tests/visual/quote.html?subject=empty');
  const subject = page.getByRole('textbox', { name: /Oggetto del preventivo/ });
  await page.getByRole('button', { name: 'Prosegui ai lavori' }).click();
  await expect(stepTitle(page)).toHaveText('Cliente e oggetto');
  await expect(subject).toBeFocused();
  await expect(subject).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByText('Scrivi l’oggetto del preventivo, ad esempio «Tinteggiatura appartamento».')).toBeVisible();
  await phase(page, /^4 Riepilogo/).click();
  await expect(stepTitle(page)).toHaveText('Cliente e oggetto');
  await expect(subject).toBeFocused();
  await subject.fill('Tinteggiatura cantina');
  await expect(page.getByText('Scrivi l’oggetto del preventivo', { exact: false })).toHaveCount(0);
  await phase(page, /^4 Riepilogo/).click();
  await expect(stepTitle(page)).toHaveText('Riepilogo');
  await expect(page.getByTestId('delivery-summary')).toContainText('Tinteggiatura cantina');
});

test('reopening the document resumes on the step where it was left', async ({ page }) => {
  await page.goto('/tests/visual/quote.html?resume=1');
  await expect(stepTitle(page)).toHaveText('Cliente e oggetto');
  await phase(page, /^3 Condizioni/).click();
  await expect(stepTitle(page)).toHaveText('Moduli e note');
  await page.reload();
  await expect(stepTitle(page)).toHaveText('Moduli e note');
  await expect(phase(page, /^3 Condizioni/)).toHaveAttribute('aria-current', 'step');
  // Only UI state is stored on the device, never document data.
  const stored = await page.evaluate(() => Object.entries(localStorage).filter(([key]) => key.startsWith('myllo:quote-step:')));
  expect(stored).toEqual([['myllo:quote-step:fixture-quote', '3']]);
});

test('live total and save state stay visible while scrolling; desktop uses the side summary', async ({ page }) => {
  await page.goto('/tests/visual/quote.html');
  await page.getByRole('button', { name: 'Prosegui ai lavori' }).click();
  const bar = page.getByRole('group', { name: 'Azioni del passo' });
  await page.mouse.wheel(0, 4000);
  const viewport = page.viewportSize()!;
  if (viewport.width < 980) {
    await expect(bar.locator('.quote-stepbar__total strong')).toHaveText('125,00 €');
    await expect(bar.locator('.quote-stepbar__total strong')).toBeVisible();
    await expect(bar.locator('.quote-save')).toBeVisible();
    const box = (await bar.boundingBox())!;
    expect(Math.round(box.y + box.height)).toBeGreaterThanOrEqual(viewport.height - 1);
    expect(box.y).toBeGreaterThan(viewport.height / 2);
  } else {
    const side = page.locator('.quote-side');
    await expect(side.locator('.quote-total strong')).toHaveText('125,00 €');
    await expect(side.locator('.quote-total strong')).toBeInViewport();
    await expect(side.locator('.quote-side__status')).toContainText('Nessuna modifica da salvare');
  }
  // Editing an amount updates the total immediately (shared domain totals).
  await page.getByRole('button', { name: /Modifica lavorazione 1:/ }).click();
  await page.getByRole('textbox', { name: 'Quantità' }).fill('2');
  await expect(page.locator('.quote-total strong')).toHaveText('50,00 €');
  await expect(bar.locator('.quote-stepbar__total strong')).toHaveText('50,00 €');
});

test('summary: edit links return to the right step and the PDF is one action away', async ({ page }) => {
  await page.goto('/tests/visual/quote.html');
  await phase(page, /^4 Riepilogo/).click();
  const summary = page.getByTestId('delivery-summary');
  await expect(summary).toContainText('Restauro pareti e porte');
  await expect(summary).toContainText('Rasatura parete');
  await expect(summary).toContainText('Nessun problema: il documento è pronto.');
  await summary.getByRole('button', { name: 'Modifica oggetto' }).click();
  await expect(stepTitle(page)).toHaveText('Cliente e oggetto');
  await phase(page, /^4 Riepilogo/).click();
  await page.getByRole('button', { name: 'Crea PDF' }).click();
  await expect(page.getByRole('dialog', { name: 'Lingua e opzioni PDF' })).toBeVisible();
  await page.keyboard.press('Escape');
  await summary.getByRole('button', { name: 'Email', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Lingua e opzioni PDF' })).toBeVisible();
});

test('summary saves a missing client email without sending anything', async ({ page }) => {
  let sends = 0;
  page.on('request', request => { if (new URL(request.url()).pathname === '/api/send-quote') sends++; });
  await page.goto('/tests/visual/quote.html?noemail=1');
  await phase(page, /^4 Riepilogo/).click();
  const email = page.getByRole('textbox', { name: /Email del cliente/ });
  await email.fill('nuovo@example.com');
  await page.getByRole('button', { name: 'Salva email' }).click();
  await expect(page.getByTestId('delivery-summary')).toContainText('Destinatario nuovo@example.com');
  expect(sends).toBe(0);
});

test('new quote dialog offers the three types with the editor wording', async ({ page }) => {
  // The one new-quote flow (NewQuoteDialog, #39/#42); the old type-only modal was removed in #37.
  await page.goto('/tests/visual/quote.html?newquote=1');
  const dialog = page.getByRole('dialog', { name: 'Nuovo preventivo' });
  await expect(dialog).toBeVisible();
  const types = dialog.getByRole('radiogroup', { name: 'Che lavoro è?' });
  for (const name of ['Interni', 'Esterni', 'Altri lavori']) await expect(types.getByRole('radio', { name })).toBeVisible();
  await expect(types.getByRole('radio', { name: 'Interni' })).toBeChecked();
  await expect(types.getByRole('radio', { name: 'Interni' })).toHaveAccessibleDescription('Stanza per stanza, con le misure');
  await expect(types.getByRole('radio', { name: 'Esterni' })).toHaveAccessibleDescription('Facciate a metro quadro');
  await types.getByRole('radio', { name: 'Esterni' }).check();
  await expect(dialog.getByRole('textbox', { name: 'Titolo del preventivo' })).toHaveValue('Tinteggiatura facciata');
  await expect(dialog.getByRole('button', { name: 'Annulla' })).toBeVisible();
});


const saveIndicator = (page: Page) => page.viewportSize()!.width < 980
  ? page.locator('.quote-save[role="status"]')
  : page.locator('.quote-side__status [role="status"]');

test('autosave acknowledges only a local commit; failed slow write is retryable without lost input', async ({ page }) => {
  await page.goto('/tests/visual/quote.html?slow=long');
  const status = saveIndicator(page);
  await expect(status).toContainText('Nessuna modifica da salvare');
  const subject = page.getByRole('textbox', { name: /Oggetto del preventivo/ });
  const fail = page.getByRole('button', { name: 'Simula errore salvataggio' });
  await fail.click();
  await subject.fill('Tinteggiatura sintetica da conservare');
  await expect(status).toContainText('Salvataggio…');
  await expect(status).toContainText('Non salvato');
  await expect(page.getByRole('alert').filter({ hasText: 'Salvataggio non riuscito' })).toBeVisible();
  await expect(subject).toHaveValue('Tinteggiatura sintetica da conservare');
  await expect(status).not.toContainText('Salvato sul dispositivo');
  await fail.click();
  await page.getByRole('button', { name: 'Riprova', exact: true }).click();
  await expect(status).toContainText('Salvataggio…');
  await expect(status).toContainText(/Salvato sul dispositivo · \d{2}:\d{2}/);
  await expect(subject).toHaveValue('Tinteggiatura sintetica da conservare');
  await expect(page.getByRole('alert').filter({ hasText: 'Salvataggio non riuscito' })).toHaveCount(0);
  await expect(page.getByTestId('stored-all')).toContainText('"writes":1');
});

test('offline editor commit and an incomplete discount remain distinguishable', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false }));
  await page.goto('/tests/visual/quote.html');
  const status = saveIndicator(page);
  await page.getByRole('textbox', { name: /Oggetto del preventivo/ }).fill('Preventivo offline');
  await expect(status).toContainText(/Salvato offline · \d{2}:\d{2}/);
  await page.getByRole('button', { name: 'Prosegui ai lavori' }).click();
  await page.getByRole('textbox', { name: /Sconto/ }).fill('-');
  await expect(status).toContainText('Modifiche non salvate');
  await expect(status).not.toContainText('Salvato offline');
  await noHorizontalOverflow(page);
});

test('the header names client, subject, type and date, and step 1 opens the client sheet', async ({ page }) => {
  await page.goto('/tests/visual/quote.html');
  const header = page.locator('.quote-editor-header');
  await expect(header).toContainText('Cliente Sintetico · Restauro pareti e porte');
  await expect(header).toContainText('Generico · altri lavori · 18/12/2026');
  await page.getByRole('button', { name: 'Prosegui ai lavori' }).click();
  await expect(header).toContainText('Cliente Sintetico');
  await phase(page, /Dati/).click();
  await page.getByRole('button', { name: 'Apri scheda cliente' }).click();
  await expect(page.getByTestId('opened-client')).toHaveText('fixture-client');
});

test('opening the client sheet with an invalid discount asks first', async ({ page }) => {
  await page.goto('/tests/visual/quote.html');
  await page.getByRole('button', { name: 'Prosegui ai lavori' }).click();
  await page.getByRole('textbox', { name: /Sconto/ }).fill('-');
  await phase(page, /Dati/).click();
  await page.getByRole('button', { name: 'Apri scheda cliente' }).click();
  await expect(page.getByRole('alertdialog', { name: 'Uscire senza salvare lo sconto?' })).toBeVisible();
  await expect(page.getByTestId('opened-client')).toHaveCount(0);
});
