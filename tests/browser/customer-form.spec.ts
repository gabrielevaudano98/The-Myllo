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

test('quick customer: focus, only name required, essentials visible, international name, no optional data', async ({ page }) => {
  const start = Date.now();
  await page.goto(fixture + '?empty');
  await expect(nameInput(page)).toBeFocused();
  await expect(nameInput(page)).toHaveAttribute('autocomplete', 'name');
  const phone = page.getByRole('textbox', { name: /^Telefono/ });
  const email = page.getByRole('textbox', { name: /^Email/ });
  await expect(phone).toBeVisible();
  await expect(phone).toHaveAttribute('type', 'tel');
  await expect(phone).toHaveAttribute('inputmode', 'tel');
  await expect(phone).toHaveAttribute('autocomplete', 'tel');
  await expect(email).toHaveAttribute('type', 'email');
  await expect(email).toHaveAttribute('inputmode', 'email');
  await expect(email).toHaveAttribute('autocomplete', 'email');
  await expect(page.getByRole('button', { name: /indirizzo e dati fiscali/i })).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('textbox', { name: 'Indirizzo', exact: true })).not.toBeVisible();
  // Inline validation on blur, not while typing the first character.
  await nameInput(page).fill('   ');
  await expect(page.locator('#client-name-error')).toHaveCount(0);
  await nameInput(page).press('Tab');
  await expect(nameInput(page)).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#client-name-error')).toHaveText('Inserisci un nome.');
  await nameInput(page).fill('  李  ');
  await expect(page.locator('#client-name-error')).toHaveCount(0);
  await noOverflow(page);
  await page.screenshot({ path: test.info().outputPath('customer-light.png'), fullPage: true });
  await nameInput(page).press('Enter');
  await expect(saved(page)).toBeVisible();
  expect(await attempts(page)).toMatchObject([{ name: '李', email: '', phone: '', taxId: '', pdfLanguage: 'it' }]);
  // Browser smoke threshold, not a usability benchmark on a real device.
  expect(Date.now() - start).toBeLessThan(60_000);
});

test('error summary on submit links to the field, errors clear as they are fixed', async ({ page }) => {
  await page.goto(fixture + '?empty');
  await page.getByRole('textbox', { name: /^Email/ }).fill('nondirizzo');
  await page.getByRole('textbox', { name: /^Telefono/ }).fill('12');
  await page.getByRole('button', { name: 'Salva cliente' }).click();
  const summary = page.getByRole('alert');
  await expect(summary).toBeFocused();
  await expect(summary).toContainText('Ci sono 3 campi da correggere');
  expect(await attempts(page)).toEqual([]);
  await summary.getByRole('link', { name: 'Email' }).click();
  await expect(page.getByRole('textbox', { name: /^Email/ })).toBeFocused();
  await expect(page.getByRole('textbox', { name: /^Email/ })).toHaveAccessibleDescription(/Email non valida/);
  await nameInput(page).fill('Mario');
  await expect(summary).toContainText('Ci sono 2 campi da correggere');
  await page.getByRole('textbox', { name: /^Telefono/ }).fill('+48 (000) 12-34 interno 9');
  await page.getByRole('textbox', { name: /^Email/ }).fill('contatto@example.invalid');
  await expect(summary).toHaveCount(0);
  await page.getByRole('button', { name: 'Salva cliente' }).click();
  await expect(saved(page)).toBeVisible();
});

test('person/company switch changes labels and keeps typed data', async ({ page }) => {
  await page.goto(fixture + '?empty');
  const kind = page.getByRole('radiogroup', { name: 'Tipo di cliente' });
  await expect(kind.getByRole('radio', { name: 'Persona' })).toBeChecked();
  await nameInput(page).fill('Edilizia Demo');
  await kind.getByRole('radio', { name: 'Azienda' }).click();
  const company = page.getByRole('textbox', { name: 'Ragione sociale' });
  await expect(company).toHaveValue('Edilizia Demo');
  await expect(company).toHaveAttribute('autocomplete', 'organization');
  await page.getByRole('button', { name: /indirizzo e dati fiscali/i }).click();
  await expect(page.getByRole('textbox', { name: /Partita IVA/ })).toBeVisible();
  await company.fill('');
  await company.press('Tab');
  await expect(page.locator('#client-name-error')).toHaveText('Inserisci la ragione sociale.');
});

test('editing a customer with optional data opens the disclosure; a plain name stays a person', async ({ page }) => {
  await page.goto(fixture + '?edit');
  await expect(page.getByRole('button', { name: /indirizzo e dati fiscali/i })).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('radio', { name: 'Persona' })).toBeChecked();
});

test('optional fields, dark mode and a duplicate hint that never blocks saving', async ({ page }) => {
  await page.goto(fixture + '?theme=dark');
  await nameInput(page).fill('Esempio Demo');
  const hint = page.getByText('Possibile duplicato.');
  await expect(hint).toBeVisible();
  await expect(page.getByText('ha lo stesso nome')).toBeVisible();
  const phone = page.getByRole('textbox', { name: /^Telefono/ });
  const email = page.getByRole('textbox', { name: /^Email/ });
  await phone.fill('+48 (000) 12-34 interno 9');
  await email.fill('nondirizzo');
  await email.press('Tab');
  await expect(email).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#client-email-error')).toContainText('Email non valida');
  await email.fill('contatto@example.invalid');
  await page.getByRole('button', { name: /indirizzo e dati fiscali/i }).click();
  await page.getByRole('textbox', { name: 'Indirizzo', exact: true }).fill('Demo 1');
  await page.getByRole('textbox', { name: 'CAP' }).fill('A0A 0A0');
  await page.getByRole('textbox', { name: 'Provincia / Regione' }).fill('Regione demo');
  await page.getByRole('textbox', { name: /Codice fiscale/ }).fill('DEMO-123');
  await page.getByRole('combobox', { name: 'Lingua del preventivo' }).selectOption('fr');
  await noOverflow(page);
  await page.screenshot({ path: test.info().outputPath('customer-dark-expanded.png'), fullPage: true });
  await page.getByRole('button', { name: 'Salva cliente' }).click();
  await expect(saved(page)).toBeVisible();
  expect(await attempts(page)).toMatchObject([{
    name: 'Esempio Demo', phone: '+48 (000) 12-34 interno 9', email: 'contatto@example.invalid',
    address: 'Demo 1', zip: 'A0A 0A0', province: 'Regione demo', taxId: 'DEMO-123', pdfLanguage: 'fr',
  }]);
});

test('"Apri cliente esistente" asks before discarding typed data', async ({ page }) => {
  await page.goto(fixture);
  await nameInput(page).fill('Esempio Demo');
  await page.getByRole('button', { name: /Apri cliente esistente/ }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Uscire senza salvare?' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Continua a modificare' }).click();
  await expect(nameInput(page)).toHaveValue('Esempio Demo');
  await page.getByRole('button', { name: /Apri cliente esistente/ }).click();
  await dialog.getByRole('button', { name: 'Esci senza salvare' }).click();
  await expect(page.getByRole('heading', { name: /^Aperto/ })).toBeVisible();
});

test('"Salva e fai il preventivo" validates, then saves once and moves on; only when creating', async ({ page }) => {
  await page.goto(fixture + '?empty');
  const andQuote = page.getByRole('button', { name: 'Salva e fai il preventivo' });
  await andQuote.click();
  await expect(page.getByRole('alert')).toBeFocused();
  expect(await attempts(page)).toEqual([]);
  await nameInput(page).fill('Lia Esempio');
  await noOverflow(page);
  await andQuote.click();
  await expect(page.getByRole('heading', { name: 'Cliente salvato, avanti col preventivo' })).toBeVisible();
  expect(await attempts(page)).toMatchObject([{ name: 'Lia Esempio' }]);
  await page.goto(fixture + '?edit');
  await expect(andQuote).toHaveCount(0);
});

test.describe('phone viewport', () => {
  test.use({ viewport: { width: 390, height: 600 } });
  test('save bar stays visible while scrolling a long form and nothing overflows', async ({ page }) => {
    await page.goto(fixture + '?empty');
    await page.getByRole('button', { name: /indirizzo e dati fiscali/i }).click();
    await page.getByRole('combobox', { name: 'Lingua del preventivo' }).scrollIntoViewIfNeeded();
    const save = page.getByRole('button', { name: 'Salva cliente' });
    await expect(save).toBeInViewport();
    const box = await save.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    await noOverflow(page);
  });
});

test('dirty cancellation traps focus, escape returns to trigger, then explicit discard', async ({ page }) => {
  await page.goto(fixture);
  await nameInput(page).fill('Demo modificato');
  const close = page.getByRole('button', { name: 'Chiudi' });
  await close.click();
  const dialog = page.getByRole('alertdialog', { name: 'Uscire senza salvare?' });
  const continueEditing = dialog.getByRole('button', { name: 'Continua a modificare' });
  await expect(dialog).toBeVisible();
  await expect(continueEditing).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: 'Esci senza salvare' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(close).toBeFocused();
  await expect(nameInput(page)).toHaveValue('Demo modificato');
  await page.getByRole('button', { name: 'Annulla', exact: true }).click();
  await dialog.getByRole('button', { name: 'Esci senza salvare' }).click();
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
  await page.getByRole('button', { name: 'Salva cliente' }).click();
  await expect(saved(page)).toBeVisible();
  const results = await attempts(page);
  expect(results).toHaveLength(2);
  expect(results[0]).toEqual(results[1]);
  expect(results[0].id).toBeTruthy();
});

test('double tap during 3 s latency sends one command; timeout retry reuses the same ID', async ({ page }) => {
  await page.goto(fixture + '?failFirst&slow');
  await nameInput(page).fill('Mario Rossi');
  const submit = page.getByRole('button', { name: 'Salva cliente' });
  await submit.dblclick();
  await expect(page.getByRole('button', { name: 'Salvataggio…' })).toBeDisabled();
  await expect(page.getByRole('alert')).toContainText('Non è stato possibile salvare', { timeout: 6000 });
  expect(await attempts(page)).toHaveLength(1);
  await page.getByRole('button', { name: 'Salva cliente' }).click();
  await expect(saved(page)).toBeVisible();
  const results = await attempts(page);
  expect(results).toHaveLength(2);
  expect(results[1].id).toBe(results[0].id);
});
