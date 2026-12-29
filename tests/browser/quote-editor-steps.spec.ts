import { expect, test, type Page } from '@playwright/test';

// #44, #134: one three-step path for every quote type, resume, live total, checks before sending.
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

/** The dialog opened by «Altre azioni» or by the send step: no email or translation calls in these fixtures. */
const more = async (page: Page, item: string) => {
  await page.getByRole('button', { name: 'Altre azioni' }).click();
  await page.getByRole('menuitem', { name: item }).click();
};
const forward = (page: Page, name: 'Prosegui ai prezzi' | 'Prosegui al documento' | 'Prosegui all’invio') => page.getByRole('button', { name }).click();
const preview = (page: Page) => page.getByRole('dialog', { name: 'Anteprima preventivo' });
const options = (page: Page) => page.getByRole('dialog', { name: 'Lingua e opzioni PDF' });

for (const [label, query, workTitle] of [
  ['interni', 'rooms=1', 'Stanze e misure'],
  ['esterni', 'rows=empty&type=external', 'Facciata e lavorazioni'],
  ['altri lavori', '', 'Lavori da fare'],
] as const) {
  test(`same four steps for ${label}, without horizontal scroll`, async ({ page }) => {
    await page.goto(`/tests/visual/quote.html?${query}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Restauro pareti e porte' })).toBeVisible();
    await expect(stepper(page).getByRole('button')).toHaveCount(4);
    for (const name of [/^1 Lavori/, /^2 Prezzi/, /^3 Documento/, /^4 Invia/]) await expect(phase(page, name)).toBeVisible();
    await expect(phase(page, /^1 Lavori/)).toHaveAttribute('aria-current', 'step');
    await expect(stepTitle(page)).toHaveText(workTitle);
    await noHorizontalOverflow(page);
    await forward(page, 'Prosegui ai prezzi');
    await expect(stepTitle(page)).toHaveText('Prezzi');
    await expect(stepTitle(page)).toBeFocused();
    await expect(phase(page, /^2 Prezzi/)).toHaveAttribute('aria-current', 'step');
    await noHorizontalOverflow(page);
    await forward(page, 'Prosegui al documento');
    await expect(stepTitle(page)).toHaveText('Documento');
    await expect(page.getByRole('heading', { name: 'Testi del documento', exact: true })).toBeVisible();
    await expect(page.locator('.doc-page').first()).toBeVisible();
    await noHorizontalOverflow(page);
    await forward(page, 'Prosegui all’invio');
    await expect(stepTitle(page)).toHaveText('Controlla e invia');
    await expect(page.getByTestId('delivery-summary')).toBeVisible();
    await noHorizontalOverflow(page);
    // Back never validates.
    await phase(page, /^1 Lavori/).click();
    await expect(stepTitle(page)).toHaveText(workTitle);
  });
}

test('a missing title never stops the work: it is asked before sending, in its own field', async ({ page }) => {
  await page.goto('/tests/visual/quote.html?subject=empty');
  await expect(page.getByRole('heading', { level: 1, name: 'Lavoro senza titolo' })).toBeVisible();
  await forward(page, 'Prosegui ai prezzi');
  await forward(page, 'Prosegui al documento');
  await forward(page, 'Prosegui all’invio');
  const summary = page.getByTestId('delivery-summary');
  await expect(summary).toContainText('Da sistemare prima dell’invio');
  await expect(summary).toContainText('Manca il titolo del lavoro');
  await expect(summary.getByRole('button', { name: 'Invia su WhatsApp' })).toBeDisabled();
  await summary.getByRole('button', { name: /Vai al campo.*Manca il titolo/ }).click();
  await expect(stepTitle(page)).toHaveText('Lavori da fare');
  const subject = page.locator('#quote-subject');
  await expect(subject).toBeFocused();
  await expect(subject).toHaveAttribute('aria-invalid', 'true');
  await subject.fill('Tinteggiatura cantina');
  await expect(subject).not.toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('heading', { level: 1, name: 'Tinteggiatura cantina' })).toBeVisible();
  await phase(page, /^4 Invia/).click();
  await expect(summary).not.toContainText('Da sistemare prima dell’invio');
  await expect(summary).toContainText('Tinteggiatura cantina');
});

test('title, site and contacts are changed in place from the summary row', async ({ page }) => {
  await page.goto('/tests/visual/quote.html');
  const row = page.locator('.quote-job');
  // Title and client are in the header: the row adds the place only.
  await expect(row).toContainText('Via di prova 1, 10100 Torino (TO)');
  await expect(page.locator('#quote-subject')).toHaveCount(0);
  await row.getByRole('button', { name: 'Modifica i dati del lavoro' }).click();
  await page.getByRole('textbox', { name: 'Titolo del lavoro' }).fill('Restauro scala');
  await expect(page.getByRole('button', { name: /Aggiungi luogo/ })).toBeVisible();
  await noHorizontalOverflow(page);
  await page.getByRole('button', { name: 'Fine', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Restauro scala');
  await expect(row.getByRole('button', { name: 'Modifica i dati del lavoro' })).toBeFocused();
});

test('reopening the document resumes on the step where it was left', async ({ page }) => {
  await page.goto('/tests/visual/quote.html?resume=1');
  await expect(stepTitle(page)).toHaveText('Lavori da fare');
  await phase(page, /^2 Prezzi/).click();
  await expect(stepTitle(page)).toHaveText('Prezzi');
  await page.reload();
  await expect(stepTitle(page)).toHaveText('Prezzi');
  await expect(phase(page, /^2 Prezzi/)).toHaveAttribute('aria-current', 'step');
  // Only UI state is stored on the device, never document data.
  const stored = await page.evaluate(() => Object.entries(localStorage).filter(([key]) => /quote-(step|passo|fase):/.test(key)));
  expect(stored).toEqual([['myllo:quote-fase:fixture-quote', '2']]);
});

test('a quote without work reopens on Lavori; a step kept by the old path is ignored', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('myllo:quote-fase:fixture-quote', '4');
    localStorage.setItem('myllo:quote-passo:fixture-quote', '2');
  });
  await page.goto('/tests/visual/quote.html?resume=1&rows=empty');
  await expect(stepTitle(page)).toHaveText('Lavori da fare');
  await page.goto('/tests/visual/quote.html?resume=1');
  await expect(stepTitle(page)).toHaveText('Controlla e invia');
});

test('live total and save state stay visible while scrolling; desktop uses the side summary', async ({ page }) => {
  await page.goto('/tests/visual/quote.html');
  const bar = page.getByRole('group', { name: 'Azioni del passo' });
  await page.mouse.wheel(0, 4000);
  const viewport = page.viewportSize()!;
  if (viewport.width < 980) {
    await expect(bar.locator('.quote-stepbar__total strong')).toHaveText('125,00 €');
    await expect(bar.locator('.quote-stepbar__total strong')).toBeVisible();
    // Nothing changed yet: said to screen readers only.
    await expect(bar.locator('.quote-save')).toContainText('Nessuna modifica da salvare');
    await expect(bar.getByRole('button')).toHaveCount(1);
    const box = (await bar.boundingBox())!;
    expect(Math.round(box.y + box.height)).toBeGreaterThanOrEqual(viewport.height - 1);
    expect(box.y).toBeGreaterThan(viewport.height / 2);
    // The amount never ends under the action, on the send step too.
    await phase(page, /^4 Invia/).click();
    const amount = (await bar.locator('.quote-stepbar__total strong').boundingBox())!;
    const action = (await bar.getByRole('button').boundingBox())!;
    expect(amount.x + amount.width).toBeLessThanOrEqual(action.x);
    await phase(page, /^1 Lavori/).click();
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
  if (viewport.width < 980) await expect(bar.locator('.quote-save > svg')).toBeVisible();
  await expect(bar.locator('.quote-stepbar__total strong')).toHaveText('50,00 €');
});

test('send step: the content is checked at a glance and each Modifica lands on its part', async ({ page }) => {
  await page.goto('/tests/visual/quote.html');
  await phase(page, /^4 Invia/).click();
  const summary = page.getByTestId('delivery-summary');
  await expect(summary.getByRole('heading', { name: 'Invia a Cliente Sintetico' })).toBeVisible();
  await expect(summary).toContainText('Restauro pareti e porte');
  await expect(summary).toContainText('Rasatura parete');
  // Nothing to fix and nothing sent yet: no box that says so.
  await expect(summary).not.toContainText('Da sistemare');
  await expect(summary).not.toContainText('Nessun problema');
  await expect(page.locator('.quote-sent')).toBeEmpty();
  await summary.getByRole('button', { name: 'Modifica titolo e luogo' }).click();
  await expect(page.locator('#quote-subject')).toBeFocused();
  await phase(page, /^4 Invia/).click();
  await summary.getByRole('button', { name: 'Modifica testi e note' }).click();
  await expect(stepTitle(page)).toHaveText('Documento');
});

test('the preview opens at once; «Opzioni PDF» changes it and is remembered', async ({ page }) => {
  await page.goto('/tests/visual/quote.html');
  await phase(page, /^4 Invia/).click();
  await page.getByRole('button', { name: 'Vedi il PDF' }).click();
  await expect(preview(page)).toBeVisible();
  await expect(options(page)).toHaveCount(0);
  await expect(preview(page).getByRole('button', { name: 'Scarica PDF' })).toBeVisible();
  // «Cambia aspetto» appears only when the app offers it.
  await expect(preview(page).getByRole('button', { name: 'Cambia aspetto' })).toHaveCount(0);
  await preview(page).getByRole('button', { name: 'Opzioni PDF' }).click();
  await options(page).getByRole('checkbox', { name: /Dettagli delle lavorazioni/ }).uncheck();
  await options(page).getByRole('button', { name: 'Crea il PDF' }).click();
  await expect(preview(page)).toBeVisible();
  await expect(options(page)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByTestId('delivery-summary').getByRole('button', { name: 'Opzioni PDF' }).click();
  await expect(options(page).getByRole('checkbox', { name: /Dettagli delle lavorazioni/ })).not.toBeChecked();
});

test('a photo that cannot be printed opens the options first: leaving it out needs a choice (#81)', async ({ page }) => {
  await page.goto('/tests/visual/quote.html?photos=broken');
  await phase(page, /^4 Invia/).click();
  await page.getByRole('button', { name: 'Vedi il PDF' }).click();
  await expect(options(page)).toBeVisible();
  await expect(preview(page)).toHaveCount(0);
  await expect(options(page).getByRole('button', { name: 'Crea il PDF' })).toBeDisabled();
  await options(page).getByRole('checkbox', { name: 'Genera il PDF senza queste foto' }).check();
  await options(page).getByRole('button', { name: 'Crea il PDF' }).click();
  await expect(preview(page)).toBeVisible();
});

test('PDF preview is one menu away from the other steps', async ({ page }) => {
  await page.goto('/tests/visual/quote.html');
  await more(page, 'Vedi il PDF');
  await expect(preview(page)).toBeVisible();
});

test('the email channel asks for a missing address and sends nothing by itself', async ({ page }) => {
  let sends = 0;
  page.on('request', request => { if (new URL(request.url()).pathname === '/api/send-quote') sends++; });
  await page.goto('/tests/visual/quote.html?noemail=1');
  await phase(page, /^4 Invia/).click();
  const summary = page.getByTestId('delivery-summary');
  await expect(page.getByRole('textbox', { name: /Email del cliente/ })).toHaveCount(0);
  await summary.getByRole('button', { name: 'Invia per email' }).click();
  await page.getByRole('textbox', { name: /Email del cliente/ }).fill('nuovo@example.com');
  await page.getByRole('button', { name: 'Salva email' }).click();
  await expect(summary).toContainText('nuovo@example.com');
  await expect(page.getByRole('textbox', { name: /Email del cliente/ })).toHaveCount(0);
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
  await more(page, 'Modifica titolo e luogo');
  const subject = page.getByRole('textbox', { name: 'Titolo del lavoro' });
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
  await more(page, 'Modifica titolo e luogo');
  await page.getByRole('textbox', { name: 'Titolo del lavoro' }).fill('Preventivo offline');
  await expect(status).toContainText(/Salvato offline · \d{2}:\d{2}/);
  await forward(page, 'Prosegui ai prezzi');
  await page.getByRole('textbox', { name: /Sconto/ }).fill('-');
  await expect(status).toContainText('Modifiche non salvate');
  await expect(status).not.toContainText('Salvato offline');
  await noHorizontalOverflow(page);
});

test('the header names the job, the client and the document; the menu opens the client sheet', async ({ page }) => {
  await page.goto('/tests/visual/quote.html');
  const header = page.locator('.quote-editor-header');
  await expect(header.getByRole('heading', { level: 1 })).toHaveText('Restauro pareti e porte');
  await expect(header).toContainText('Cliente Sintetico Preventivo 42 del 18/12/2026');
  await more(page, 'Vai al cliente');
  await expect(page.getByTestId('opened-client')).toHaveText('fixture-client');
});

test('opening the client sheet with an invalid discount asks first', async ({ page }) => {
  await page.goto('/tests/visual/quote.html');
  await forward(page, 'Prosegui ai prezzi');
  await page.getByRole('textbox', { name: /Sconto/ }).fill('-');
  await more(page, 'Vai al cliente');
  await expect(page.getByRole('alertdialog', { name: 'Uscire senza salvare lo sconto?' })).toBeVisible();
  await expect(page.getByTestId('opened-client')).toHaveCount(0);
});

test('one tap on «Prosegui» is enough while a field has the focus', async ({ page }) => {
  await page.goto('/tests/visual/mount.html?shell&commerce=1&catalog=1&demo=altri');
  await page.locator('.quote-work-toggle').first().click();
  await page.getByRole('textbox', { name: /^Quantità/ }).first().click();
  const button = page.getByRole('group', { name: 'Azioni del passo' }).getByRole('button', { name: 'Prosegui ai prezzi' });
  const box = (await button.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(150);
  await page.mouse.up();
  await expect(stepTitle(page)).toHaveText('Prezzi');
});

test('work without a price is said before sending and leads to its price', async ({ page }) => {
  await page.goto('/tests/visual/mount.html?commerce=1&catalog=1&demo=altri');
  await phase(page, /^4 Invia/).click();
  const summary = page.getByTestId('delivery-summary');
  await expect(summary).toContainText('«Ripristino intonaco» non ha un prezzo.');
  await expect(summary).toContainText('Senza prezzo');
  // It may be meant: sending stays possible.
  await expect(page.getByRole('group', { name: 'Canali di invio' }).getByRole('button', { name: 'Invia per email' })).toBeEnabled();
  await summary.getByRole('button', { name: /^Inserisci prezzo/ }).click();
  const price = page.getByRole('textbox', { name: 'Prezzo (€) lavorazione 3' });
  await expect(price).toBeFocused();
  await price.fill('30');
  await page.getByRole('button', { name: 'Torna all’invio' }).click();
  await expect(summary).not.toContainText('non ha un prezzo');
});

test('an empty quote offers the first work instead of the channels', async ({ page }) => {
  await page.goto('/tests/visual/mount.html?commerce=1&catalog=1&demo=vuoto');
  await phase(page, /^4 Invia/).click();
  await expect(page.getByRole('heading', { name: 'Il preventivo è ancora vuoto' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Canali di invio' })).toHaveCount(0);
  await page.getByRole('group', { name: 'Azioni del passo' }).getByRole('button', { name: 'Aggiungi lavorazione' }).click();
  await expect(stepTitle(page)).toHaveText('Lavori da fare');
  await expect(page.getByRole('combobox', { name: 'Aggiungi lavorazione' })).toBeFocused();
});

test('the state menu stays inside the screen', async ({ page }) => {
  await page.goto('/tests/visual/mount.html?shell&commerce=1&demo=interni');
  await page.getByRole('button', { name: /^Bozza|Stato del preventivo/ }).first().click();
  const box = (await page.getByRole('menu').boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
});
