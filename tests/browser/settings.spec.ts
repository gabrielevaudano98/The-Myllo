import { expect, test, type Page } from '@playwright/test';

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

const index = (page: Page) => page.getByRole('navigation', { name: 'Sezioni delle impostazioni' });
const openTopic = async (page: Page, name: string) => {
  await index(page).getByRole('link', { name }).click();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
};

test('app page: theme choice and version', async ({ page }) => {
  await openTopic(page, 'Aspetto e spazio');
  const theme = page.getByRole('radiogroup', { name: 'Tema dell’app' });
  await expect(theme.getByRole('radio')).toHaveText(['Chiaro', 'Scuro', 'Sistema']);
  await expect(theme.getByRole('radio', { name: 'Chiaro' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('app-version')).toHaveText(/^(v\d+\.\d+\.\d+|dev)/);
});

test('company page validates inline, previews the PDF header and saves', async ({ page }) => {
  await openTopic(page, 'Dati aziendali');
  const company = page.getByRole('form', { name: 'Dati aziendali' });
  const save = company.getByRole('button', { name: 'Salva', exact: true });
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

test('PDF page validates the QR address and shows the target', async ({ page }) => {
  await openTopic(page, 'Condizioni e QR del PDF');
  const pdf = page.getByRole('form', { name: 'Condizioni e QR del PDF' });
  const site = pdf.getByRole('textbox', { name: /Sito web per il QR code/ });
  await site.fill('ftp://esempio.invalid');
  await site.blur();
  await expect(pdf.getByText(/http:\/\/ o https:\/\//).first()).toBeVisible();
  await site.fill('esempio.invalid');
  await expect(pdf.getByRole('group', { name: 'Anteprima piè di pagina del PDF' })).toContainText('esempio.invalid');
});

test('leaving a page with unsaved changes asks once, everywhere: back link, navigation, browser Back', async ({ page }) => {
  await page.goto('/tests/visual/regression.html?view=settings-router#/impostazioni');
  await openTopic(page, 'Dati aziendali');
  const name = page.getByRole('textbox', { name: /Ragione sociale/ });
  await expect(name).toHaveValue('Bottega di prova');
  const confirm = page.getByRole('alertdialog', { name: 'Uscire senza salvare?' });
  const nav = page.getByRole('navigation', { name: 'Navigazione principale' });
  const exits: [() => Promise<unknown>, RegExp][] = [
    [() => page.locator('.settings-head').getByRole('button', { name: 'Impostazioni' }).click(), /#\/impostazioni$/],
    [() => nav.getByRole('link', { name: 'Home' }).click(), /#\/$/],
    [() => page.goBack(), /#\/impostazioni$/],
  ];
  for (const [exit, destination] of exits) {
    await name.fill('Bozza da proteggere');
    await exit();
    await expect(confirm).toBeVisible();
    await confirm.getByRole('button', { name: 'Annulla' }).click();
    await expect(confirm).toBeHidden();
    await expect(name).toHaveValue('Bozza da proteggere');
    await exit();
    await confirm.getByRole('button', { name: 'Esci senza salvare' }).click();
    await expect(page).toHaveURL(destination);
    // Discarded for good: nothing to save on return.
    if (!page.url().endsWith('/impostazioni')) await nav.getByRole('link', { name: 'Impostazioni' }).click();
    await expect(page.getByText('Da salvare')).toHaveCount(0);
    await openTopic(page, 'Dati aziendali');
    await expect(name).toHaveValue('Bottega di prova');
  }
});

test('sign-out: icon at the end of the header and button in Account; asks only with unsaved changes', async ({ page }) => {
  await page.goto('/tests/visual/regression.html?view=settings-router&signout=fail#/impostazioni/account');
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
  await page.goto('/tests/visual/regression.html?view=settings-router&signout=fail#/impostazioni/azienda');
  await page.getByRole('textbox', { name: /Ragione sociale/ }).fill('Bottega in modifica');
  await icon.click();
  await unsaved.getByRole('button', { name: 'Continua a modificare' }).click();
  await expect(page.getByRole('textbox', { name: /Ragione sociale/ })).toHaveValue('Bottega in modifica');
  await icon.click();
  await unsaved.getByRole('button', { name: 'Esci senza salvare' }).click();
  await expect(failed).toBeVisible();
});

test('slow local write and full storage never report a false save; retry retains the form', async ({ page }) => {
  await page.goto('/tests/visual/regression.html?view=settings&page=azienda&save=quota');
  const company = page.getByRole('form', { name: 'Dati aziendali' });
  const name = company.getByRole('textbox', { name: /Ragione sociale/ });
  await company.getByRole('textbox', { name: /Codice fiscale/ }).fill('');
  await name.fill('Bottega da conservare');
  await expect(company.getByRole('status')).toHaveText('Modifiche non salvate');
  await company.getByRole('button', { name: 'Salva', exact: true }).click();
  await expect(company.getByRole('status')).toHaveText('Salvataggio…');
  await expect(company.getByRole('alert')).toContainText('Spazio del dispositivo esaurito');
  await expect(company.getByRole('alert')).toContainText('Non salvato');
  await expect(name).toHaveValue('Bottega da conservare');
  await expect(company.getByText(/Salvato sul dispositivo/)).toHaveCount(0);
  await company.getByRole('button', { name: 'Riprova' }).click();
  await expect(company.getByRole('status')).toHaveText('Salvataggio…');
  await expect(company.getByRole('status')).toContainText(/Salvato sul dispositivo · \d{2}:\d{2}/);
  await expect(name).toHaveValue('Bottega da conservare');
  await expect(company.getByRole('button', { name: 'Salva', exact: true })).toBeDisabled();
});

test('offline settings commit reports a local copy, not a cloud confirmation', async ({ page }) => {
  await page.goto('/tests/visual/regression.html?view=settings&page=azienda&save=offline');
  const company = page.getByRole('form', { name: 'Dati aziendali' });
  await company.getByRole('textbox', { name: /Codice fiscale/ }).fill('');
  await company.getByRole('textbox', { name: /Ragione sociale/ }).fill('Bottega offline');
  await company.getByRole('button', { name: 'Salva', exact: true }).click();
  await expect(company.getByRole('status')).toContainText(/Salvato offline · \d{2}:\d{2}/);
  await expect(company.getByRole('button', { name: 'Salva', exact: true })).toBeDisabled();
});

test('a Collaboratore reads the company settings without being able to change them', async ({ page }) => {
  await page.goto('/tests/visual/regression.html?view=settings&role=member');
  await expect(index(page).getByRole('link', { name: 'Dati aziendali' })).not.toContainText('Da completare');
  for (const topic of ['Dati aziendali', 'Condizioni e QR del PDF']) {
    await page.goto(`/tests/visual/regression.html?view=settings&role=member&page=${topic === 'Dati aziendali' ? 'azienda' : 'pdf'}`);
    const form = page.getByRole('form', { name: topic });
    await expect(page.getByText(/Li cambia solo il Titolare/)).toBeVisible();
    for (const field of await form.getByRole('textbox').all()) await expect(field).toBeDisabled();
    await expect(form.getByRole('button', { name: 'Salva', exact: true })).toHaveCount(0);
  }
});
