import { expect, test } from '@playwright/test';

// Synthetic fixture only (#45): no authentication, network or customer data.
test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
    if (url.origin === baseURL && !url.pathname.startsWith('/api/')) return route.continue();
    return route.abort();
  });
  await page.goto('/tests/visual/regression.html?view=settings&page=azienda');
  await expect(page.getByRole('heading', { name: 'Dati aziendali', level: 1 })).toBeVisible();
});

// 1x1 PNG (red), generated offline.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==', 'base64');

test('logo upload joins the company save flow, can be removed and rejects unsupported files', async ({ page }) => {
  const company = page.getByRole('form', { name: 'Dati aziendali' });
  const save = company.getByRole('button', { name: 'Salva', exact: true });
  const input = company.getByTestId('settings-logo-file');
  await expect(company.getByRole('button', { name: 'Carica logo' })).toBeVisible();
  await expect(save).toBeDisabled();
  // The synthetic fixture ships an invalid codice fiscale (the existing spec clears it too).
  await company.getByRole('textbox', { name: /Codice fiscale/ }).fill('');

  await input.setInputFiles({ name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') });
  await expect(company.getByText(/Formato non supportato/)).toBeVisible();

  await input.setInputFiles({ name: 'rotto.png', mimeType: 'image/png', buffer: Buffer.from('non è un’immagine') });
  await expect(company.getByText(/Non riesco a leggere l’immagine/)).toBeVisible();

  await input.setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: PNG });
  await expect(company.getByRole('img', { name: 'Anteprima del logo aziendale' })).toBeVisible();
  await expect(company.getByRole('group', { name: 'Anteprima intestazione del PDF' }).getByRole('img', { name: 'Logo aziendale' })).toBeVisible();
  await expect(company.getByText(/Formato non supportato/)).toHaveCount(0);
  await expect(company.getByText('Modifiche non salvate')).toBeVisible();
  await save.click();
  await expect(company.getByRole('status').filter({ hasText: /Salvato/ })).toBeVisible();
  await expect(company.getByRole('img', { name: 'Anteprima del logo aziendale' })).toBeVisible();

  await company.getByRole('button', { name: 'Rimuovi' }).click();
  await expect(company.getByRole('img', { name: 'Anteprima del logo aziendale' })).toHaveCount(0);
  await expect(save).toBeEnabled();
  await save.click();
  await expect(company.getByRole('status').filter({ hasText: /Salvato/ })).toBeVisible();
  await expect(company.getByRole('button', { name: 'Carica logo' })).toBeVisible();
});

test('logo button is reachable with the keyboard', async ({ page }) => {
  const button = page.getByRole('button', { name: 'Carica logo' });
  await button.focus();
  await expect(button).toBeFocused();
});
