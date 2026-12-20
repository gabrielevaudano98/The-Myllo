import { expect, test, type Page } from '@playwright/test';

const fixture = '/tests/visual/customer-form.html';
const nameInput = (page: Page) => page.getByRole('textbox', { name: /Nome e cognome/ });
const saved = (page: Page) => page.getByRole('heading', { name: 'Cliente salvato' });
const attempts = async (page: Page) => JSON.parse((await page.getByTestId('attempts').textContent()) || '[]');
const noOverflow = async (page: Page) => expect(await page.evaluate(() =>
  document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return (['blob:', 'data:'].includes(url.protocol) || (url.hostname === '127.0.0.1' && !url.pathname.startsWith('/api/')))
      ? route.continue() : route.abort();
  });
});

test('quick customer: accessible initial focus, only name required, international name and no optional data', async ({ page }) => {
  const start = Date.now();
  await page.goto(fixture + '?empty');
  await expect(nameInput(page)).toBeFocused();
  await expect(nameInput(page)).toHaveAttribute('autocomplete', 'name');
  await expect(page.getByRole('textbox', { name: 'Telefono' })).not.toBeVisible();
  await expect(page.getByRole('button', { name: /Contatti/ })).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', { name: 'Crea cliente' })).toBeDisabled();
  await nameInput(page).fill('   ');
  await nameInput(page).press('Tab');
  await expect(nameInput(page)).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('alert')).toHaveText('Inserisci un nome.');
  await nameInput(page).fill('  李  ');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await noOverflow(page);
  await page.screenshot({ path: test.info().outputPath('customer-light.png'), fullPage: true });
  await nameInput(page).press('Enter');
  await expect(saved(page)).toBeVisible();
  expect(await attempts(page)).toMatchObject([{ name: '李', email: '', phone: '', taxId: '', pdfLanguage: 'it' }]);
  // Browser smoke threshold, not a usability benchmark on a real device.
  expect(Date.now() - start).toBeLessThan(60_000);
});

test('progressive optional fields, inline email feedback, dark mode and duplicate hint are non-blocking', async ({ page }) => {
  await page.goto(fixture + '?theme=dark');
  await nameInput(page).fill('Esempio Demo');
  await expect(page.getByText('Possibile duplicato.')).toBeVisible();
  await page.getByRole('button', { name: /Contatti/ }).click();
  const phone = page.getByRole('textbox', { name: 'Telefono' });
  const email = page.getByRole('textbox', { name: 'Email' });
  await expect(phone).toHaveAttribute('autocomplete', 'tel');
  await expect(email).toHaveAttribute('autocomplete', 'email');
  await phone.fill('+48 (000) 12-34 interno 9');
  await email.fill('nondirizzo');
  await email.press('Tab');
  await expect(email).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('alert')).toContainText('Inserisci un indirizzo email valido');
  // An invalid hidden optional field must still be expanded and focused when saving.
  await page.getByRole('button', { name: /Contatti/ }).click();
  await page.getByRole('button', { name: 'Crea cliente' }).click();
  await expect(email).toBeFocused();
  await email.fill('contatto@example.invalid');
  await page.getByRole('button', { name: /Indirizzo e dati fiscali/ }).click();
  await page.getByRole('textbox', { name: 'Indirizzo', exact: true }).fill('Demo 1');
  await page.getByRole('textbox', { name: 'CAP' }).fill('A0A 0A0');
  await page.getByRole('textbox', { name: 'Provincia / Regione' }).fill('Regione demo');
  await page.getByRole('textbox', { name: 'Codice fiscale / Identificativo fiscale' }).fill('DEMO-123');
  await page.getByRole('button', { name: /Lingua dei preventivi/ }).click();
  await page.getByRole('combobox', { name: 'Lingua PDF preferita' }).selectOption('fr');
  await noOverflow(page);
  const viewport = page.viewportSize()!;
  const height = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, document.body.scrollHeight));
  // Capture the entire expanded form as evidence, without relying on Chromium's
  // full-page screenshot compositing when the document was previously scrolled.
  await page.setViewportSize({ width: viewport.width, height: Math.max(viewport.height, height) });
  await page.evaluate(() => { (document.activeElement as HTMLElement)?.blur(); document.body.scrollTop = 0; document.documentElement.scrollTop = 0; window.scrollTo(0, 0); });
  await page.waitForFunction(() => window.scrollY === 0 && document.body.scrollTop === 0);
  await page.screenshot({ path: test.info().outputPath('customer-dark-expanded.png') });
  await page.setViewportSize(viewport);
  await page.getByRole('button', { name: 'Crea cliente' }).click();
  await expect(saved(page)).toBeVisible();
  expect(await attempts(page)).toMatchObject([{
    name: 'Esempio Demo', phone: '+48 (000) 12-34 interno 9', email: 'contatto@example.invalid',
    address: 'Demo 1', zip: 'A0A 0A0', province: 'Regione demo', taxId: 'DEMO-123', pdfLanguage: 'fr',
  }]);
});

test('dirty cancellation traps focus, escape returns to trigger, then explicit discard', async ({ page }) => {
  await page.goto(fixture);
  await nameInput(page).fill('Demo modificato');
  const close = page.getByRole('button', { name: 'Chiudi' });
  await close.click();
  const dialog = page.getByRole('dialog', { name: 'Scartare le modifiche?' });
  const continueEditing = dialog.getByRole('button', { name: 'Continua a modificare' });
  await expect(dialog).toBeVisible();
  await expect(continueEditing).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: 'Scarta modifiche' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(close).toBeFocused();
  await expect(nameInput(page)).toHaveValue('Demo modificato');
  await page.getByRole('button', { name: 'Annulla', exact: true }).click();
  await dialog.getByRole('button', { name: 'Scarta modifiche' }).click();
  await expect(page.getByRole('heading', { name: 'Creazione annullata' })).toBeVisible();
  expect(await attempts(page)).toEqual([]);
});

test('editing prefilled values, preserving language/identity and retry after failure', async ({ page }) => {
  await page.goto(fixture + '?edit&failFirst');
  await expect(nameInput(page)).toHaveValue('Ésempio Demo');
  await expect(page.getByText('Possibile duplicato.')).not.toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Provincia / Regione' })).toHaveValue('Regione demo');
  await nameInput(page).fill('D’Angelo');
  const submit = page.getByRole('button', { name: 'Salva modifiche' });
  await submit.click();
  await expect(page.getByRole('button', { name: 'Salvataggio…' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Chiudi' })).toBeDisabled();
  await expect(page.getByRole('alert')).toContainText('Non è stato possibile salvare');
  await expect(nameInput(page)).toHaveValue('D’Angelo');
  await submit.click();
  await expect(saved(page)).toBeVisible();
  const results = await attempts(page);
  expect(results).toHaveLength(2);
  expect(results[0]).toEqual(results[1]);
  expect(results[0]).toMatchObject({
    id: 'fixture-customer', createdAt: '2025-01-01T00:00:00.000Z', name: 'D’Angelo', pdfLanguage: 'pl',
  });
});

test('a failed creation retains intended ID and ignores repeated submit while saving', async ({ page }) => {
  await page.goto(fixture + '?failFirst');
  await nameInput(page).fill('Li');
  await nameInput(page).press('Enter');
  await expect(page.getByRole('button', { name: 'Salvataggio…' })).toBeDisabled();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toContainText('Non è stato possibile salvare');
  expect(await attempts(page)).toHaveLength(1);
  await page.getByRole('button', { name: 'Crea cliente' }).click();
  await expect(saved(page)).toBeVisible();
  const results = await attempts(page);
  expect(results).toHaveLength(2);
  expect(results[0]).toEqual(results[1]);
  expect(results[0].id).toBeTruthy();
});

test('double tap during 3 s latency sends one command; timeout retry reuses the same ID', async ({ page }) => {
  await page.goto(fixture + '?failFirst&slow');
  await nameInput(page).fill('Mario Rossi');
  const submit = page.getByRole('button', { name: 'Crea cliente' });
  await submit.dblclick();
  await expect(page.getByRole('button', { name: 'Salvataggio…' })).toBeDisabled();
  await expect(page.getByRole('alert')).toContainText('Non è stato possibile salvare', { timeout: 6000 });
  expect(await attempts(page)).toHaveLength(1);
  await page.getByRole('button', { name: 'Crea cliente' }).click();
  await expect(saved(page)).toBeVisible();
  const results = await attempts(page);
  expect(results).toHaveLength(2);
  expect(results[1].id).toBe(results[0].id);
});
