import { expect, test } from '@playwright/test';

// «Stati e richiami» in Impostazioni: turned off, the app is clients, quotes, amounts and notes. Nothing is deleted.
test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return (['blob:', 'data:'].includes(url.protocol) || url.hostname === '127.0.0.1') ? route.continue() : route.abort();
  });
});

const CRM_WORDS = /Inviato|Accettato|Rifiutato|Richiama|Bozza|In attesa|Da fare|Prossimo passo/;

test('the choice is made in Impostazioni and saved at once', async ({ page }) => {
  await page.goto('/tests/visual/regression.html?view=settings&page=richiami');
  await expect(page.getByRole('heading', { level: 1, name: 'Stati e richiami' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Mostra' })).toBeChecked();
  await page.getByRole('radio', { name: 'Nascondi' }).click();
  await expect(page.getByRole('radio', { name: 'Nascondi' })).toBeChecked();
  await expect(page.getByText('Niente è andato perso')).toBeVisible();
  await page.getByRole('radio', { name: 'Mostra' }).click();
  await expect(page.getByRole('radio', { name: 'Mostra' })).toBeChecked();
});

test('clients, client sheet and quotes without states, reminders and their actions', async ({ page }) => {
  await page.goto('/tests/visual/client-archive.html?demo&crmoff');
  const main = page.locator('#workspace-main');
  await expect(page.getByRole('list', { name: 'Elenco clienti' }).getByRole('listitem')).toHaveCount(6);
  await expect(main).not.toContainText(CRM_WORDS);
  await expect(page.getByRole('group', { name: 'Filtra per situazione' })).toHaveCount(0);
  await page.getByRole('searchbox').fill('Elena');
  await expect(page.getByRole('list', { name: 'Elenco clienti' }).getByRole('listitem')).toHaveCount(1);
  await page.getByRole('button', { name: 'Svuota la ricerca' }).click();
  await page.locator('[data-client-id="d1"] .arch-row__main').click();
  await expect(page.getByRole('region', { name: 'Prossimo passo' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Note' })).toBeVisible();
  const quotes = page.getByRole('region', { name: 'Preventivi' });
  await expect(quotes).not.toContainText(CRM_WORDS);
  await quotes.getByRole('button', { name: /^Altre azioni per/ }).first().click();
  await expect(page.getByRole('menuitem', { name: /esito|richiamare/ })).toHaveCount(0);
});

test('home keeps what to resume and the recent quotes, nothing else', async ({ page }) => {
  await page.goto('/tests/visual/home.html?todo=full&crmoff');
  await expect(page.getByRole('heading', { name: 'Preventivi recenti' })).toBeVisible();
  await expect(page.getByRole('tab')).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText(/Inviato|Accettato|Da fare|In attesa|richiam/i);
});

test('the quote editor has no state and proposes no reminder', async ({ page }) => {
  await page.goto('/tests/visual/mount.html?commerce=1');
  await expect(page.getByRole('button', { name: /^Bozza/ })).toBeVisible();
  await page.goto('/tests/visual/mount.html?commerce=1&crmoff');
  await expect(page.locator('.quote-editor')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Bozza/ })).toHaveCount(0);
});
