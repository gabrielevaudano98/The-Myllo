import { expect, test } from '@playwright/test';

// Synthetic fixture only (#45): no authentication, network or customer data.
test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
    if (url.origin === baseURL && !url.pathname.startsWith('/api/')) return route.continue();
    return route.abort();
  });
  await page.goto('/tests/visual/regression.html?view=settings');
  await expect(page.getByRole('heading', { name: 'Impostazioni', level: 1 })).toBeVisible();
});

test('sections, theme choice and version are present', async ({ page }) => {
  for (const name of ['Account', 'Aspetto', 'Dati aziendali', 'Preventivo PDF', 'Moduli riutilizzabili', 'Informazioni']) {
    await expect(page.getByRole('heading', { name, level: 2 })).toBeVisible();
  }
  const theme = page.getByRole('radiogroup', { name: 'Tema dell’app' });
  await expect(theme.getByRole('radio')).toHaveText(['Chiaro', 'Scuro', 'Sistema']);
  await expect(theme.getByRole('radio', { name: 'Chiaro' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('app-version')).toHaveText(/^(v\d+\.\d+\.\d+|dev)/);
});

test('company section validates inline, previews the PDF header and saves per section', async ({ page }) => {
  const company = page.getByRole('form', { name: 'Dati aziendali' });
  const save = company.getByRole('button', { name: 'Salva dati aziendali' });
  await expect(save).toBeDisabled();

  const email = company.getByRole('textbox', { name: /Email o PEC/ });
  await company.getByRole('textbox', { name: /Codice fiscale/ }).fill('');
  await email.fill('non-valida');
  await email.blur();
  await expect(company.getByText('Email non valida')).toBeVisible();
  await expect(email).toHaveAttribute('aria-invalid', 'true');
  await expect(company.getByText('Modifiche non salvate')).toBeVisible();
  await save.click();
  await expect(email).toBeFocused();
  await expect(company.getByText(/Salvato/)).toHaveCount(0);

  await email.fill('info@example.invalid');
  await company.getByRole('textbox', { name: /Ragione sociale/ }).fill('Bottega sintetica');
  await expect(company.getByRole('group', { name: 'Anteprima intestazione del PDF' })).toContainText('Bottega sintetica');
  await save.click();
  await expect(company.getByRole('status').filter({ hasText: /Salvato/ })).toBeVisible();
  await expect(save).toBeDisabled();
});

test('PDF section validates the QR address and shows the target', async ({ page }) => {
  const pdf = page.getByRole('form', { name: 'Preventivo PDF' });
  const site = pdf.getByRole('textbox', { name: /Sito web per il QR code/ });
  await site.fill('ftp://esempio.invalid');
  await site.blur();
  await expect(pdf.getByText(/http:\/\/ o https:\/\//).first()).toBeVisible();
  await site.fill('esempio.invalid');
  await expect(pdf.getByRole('group', { name: 'Anteprima piè di pagina del PDF' })).toContainText('esempio.invalid');
});

test('leaving with unsaved changes asks first and keeps the draft', async ({ page }) => {
  const name = page.getByRole('textbox', { name: /Ragione sociale/ });
  await name.fill('Bozza da proteggere');
  await page.getByRole('button', { name: 'Home', exact: true }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Uscire senza salvare?' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Continua a modificare' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Continua a modificare' }).click();
  await expect(dialog).toBeHidden();
  await expect(name).toHaveValue('Bozza da proteggere');
});

test('«Esci senza salvare» from the navigation discards the draft; «Gestisci moduli» keeps it', async ({ page }) => {
  await page.goto('/tests/visual/regression.html?view=settings-router#/impostazioni');
  const name = page.getByRole('textbox', { name: /Ragione sociale/ });
  await expect(name).toHaveValue('Bottega di prova');
  await name.fill('Bozza da proteggere');

  // Round trip through the modules: the draft is still there.
  await page.getByRole('button', { name: 'Gestisci moduli' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Moduli riutilizzabili' })).toBeVisible();
  await page.getByRole('button', { name: 'Torna alle impostazioni' }).click();
  await expect(name).toHaveValue('Bozza da proteggere');

  const nav = page.getByRole('navigation', { name: 'Navigazione principale' });
  const confirm = page.getByRole('alertdialog', { name: 'Uscire senza salvare?' });
  await nav.getByRole('link', { name: 'Home' }).click();
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: 'Esci senza salvare' }).click();
  await expect(page).toHaveURL(/#\/$/);
  await nav.getByRole('link', { name: 'Impostazioni' }).click();
  await expect(name).toHaveValue('Bottega di prova');

  // Same with browser Back.
  await name.fill('Seconda bozza');
  await page.goBack();
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: 'Esci senza salvare' }).click();
  await expect(page).toHaveURL(/#\/$/);
  await nav.getByRole('link', { name: 'Impostazioni' }).click();
  await expect(name).toHaveValue('Bottega di prova');
});


test('sign-out: icon at the end of the header and button in Account; asks only with unsaved changes', async ({ page }) => {
  await page.goto('/tests/visual/regression.html?view=settings-router&signout=fail#/impostazioni');
  const icon = page.locator('.workspace-header').getByRole('button', { name: 'Esci dall’account' });
  await expect(icon).toBeInViewport({ ratio: 1 });
  const box = (await icon.boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  const sync = (await page.locator('.workspace-header .workspace-sync-trigger').boundingBox())!;
  expect(box.x - (sync.x + sync.width)).toBeGreaterThanOrEqual(0);
  expect(box.x - (sync.x + sync.width)).toBeLessThanOrEqual(16); // the two icons sit together at the end
  if (page.viewportSize()!.width >= 600) expect(box.x).toBeGreaterThan((await page.getByRole('link', { name: 'Impostazioni' }).boundingBox())!.x);
  // The sync panel still fits the screen beside the new icon.
  await page.locator('.workspace-header .workspace-sync-trigger').click();
  const panel = (await page.locator('.workspace-sync-panel').boundingBox())!;
  expect(panel.x).toBeGreaterThanOrEqual(0);
  expect(panel.x + panel.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.keyboard.press('Escape');

  const failed = page.getByRole('alertdialog', { name: 'Non è stato possibile uscire' });
  const unsaved = page.getByRole('alertdialog', { name: 'Uscire senza salvare?' });
  for (const exit of [icon, page.locator('#account').getByRole('button', { name: 'Esci dall’account' })]) {
    await exit.click();
    await expect(unsaved).toHaveCount(0);
    await failed.getByRole('button', { name: 'Chiudi', exact: true }).last().click();
    await expect(failed).toBeHidden();
    await expect(exit).toBeEnabled();
  }
  await page.getByRole('textbox', { name: /Ragione sociale/ }).fill('Bottega in modifica');
  await icon.click();
  await unsaved.getByRole('button', { name: 'Continua a modificare' }).click();
  await expect(page.getByRole('textbox', { name: /Ragione sociale/ })).toHaveValue('Bottega in modifica');
  await icon.click();
  await unsaved.getByRole('button', { name: 'Esci senza salvare' }).click();
  await expect(failed).toBeVisible();
});

test('slow local write and full storage never report a false save; retry retains the form', async ({ page }) => {
  await page.goto('/tests/visual/regression.html?view=settings&save=quota');
  const company = page.getByRole('form', { name: 'Dati aziendali' });
  const name = company.getByRole('textbox', { name: /Ragione sociale/ });
  await company.getByRole('textbox', { name: /Codice fiscale/ }).fill('');
  await name.fill('Bottega da conservare');
  await expect(company.getByRole('status')).toHaveText('Modifiche non salvate');
  await company.getByRole('button', { name: 'Salva dati aziendali' }).click();
  await expect(company.getByRole('status')).toHaveText('Salvataggio…');
  await expect(company.getByRole('alert')).toContainText('Spazio del dispositivo esaurito');
  await expect(company.getByRole('alert')).toContainText('Non salvato');
  await expect(name).toHaveValue('Bottega da conservare');
  await expect(company.getByText(/Salvato sul dispositivo/)).toHaveCount(0);
  await company.getByRole('button', { name: 'Riprova' }).click();
  await expect(company.getByRole('status')).toHaveText('Salvataggio…');
  await expect(company.getByRole('status')).toContainText(/Salvato sul dispositivo · \d{2}:\d{2}/);
  await expect(name).toHaveValue('Bottega da conservare');
  await expect(company.getByRole('button', { name: 'Salva dati aziendali' })).toBeDisabled();
});

test('offline settings commit reports a local copy, not a cloud confirmation', async ({ page }) => {
  await page.goto('/tests/visual/regression.html?view=settings&save=offline');
  const company = page.getByRole('form', { name: 'Dati aziendali' });
  await company.getByRole('textbox', { name: /Codice fiscale/ }).fill('');
  await company.getByRole('textbox', { name: /Ragione sociale/ }).fill('Bottega offline');
  await company.getByRole('button', { name: 'Salva dati aziendali' }).click();
  await expect(company.getByRole('status')).toContainText(/Salvato offline · \d{2}:\d{2}/);
  await expect(company.getByRole('button', { name: 'Salva dati aziendali' })).toBeDisabled();
});
