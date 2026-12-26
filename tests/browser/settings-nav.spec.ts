import { expect, test, type Page } from '@playwright/test';

// Synthetic fixture only (#209): index, search and pages of Settings, sidebar from 980px.
test.use({ contextOptions: { reducedMotion: 'reduce' } });
test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
    if (url.origin === baseURL && !url.pathname.startsWith('/api/')) return route.continue();
    return route.abort();
  });
  await page.goto('/tests/visual/regression.html?view=settings-router#/impostazioni');
  await expect(h1(page, 'Impostazioni')).toBeVisible();
});

const h1 = (page: Page, name: string) => page.getByRole('heading', { name, level: 1, exact: true });
const nav = (page: Page) => page.getByRole('navigation', { name: 'Sezioni delle impostazioni' });
const search = (page: Page) => page.getByRole('searchbox', { name: 'Cerca nelle impostazioni' });
const back = (page: Page) => page.locator('.settings-head').getByRole('button', { name: 'Impostazioni' });
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('the index lists every topic with a target of 44px and no form', async ({ page }) => {
  await expect(nav(page).getByRole('heading', { level: 2 })).toHaveText(['La tua impresa', 'Preventivi', 'Account e app']);
  const links = nav(page).getByRole('link');
  for (const name of ['Dati aziendali', 'Collaboratori', 'I miei prezzi', 'Testi pronti', 'IVA, validità e acconto', 'Condizioni e QR del PDF', 'Aspetto del PDF', 'Risposte alle email', 'Stati e richiami', 'Account e accessi', 'Importa, esporta e privacy', 'Eliminati', 'Aspetto e spazio']) {
    await expect(links.filter({ hasText: name })).toHaveCount(1);
  }
  for (const box of await links.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().height))) expect(box).toBeGreaterThanOrEqual(44);
  await expect(page.getByRole('form')).toHaveCount(0);
  expect(await overflow(page)).toBe(0);
});

test('a topic has its own address: title focused, reload stays, back returns to the index', async ({ page }) => {
  await nav(page).getByRole('link', { name: 'Condizioni e QR del PDF' }).press('Enter');
  await expect(page).toHaveURL(/#\/impostazioni\/pdf$/);
  await expect(h1(page, 'Condizioni e QR del PDF')).toBeFocused();
  await expect(h1(page, 'Condizioni e QR del PDF')).toBeInViewport();
  await expect(page.getByRole('form')).toHaveCount(1);
  await page.reload();
  await expect(h1(page, 'Condizioni e QR del PDF')).toBeVisible();
  await back(page).click();
  await expect(page).toHaveURL(/#\/impostazioni$/);
  await expect(h1(page, 'Impostazioni')).toBeVisible();
});

test('search finds fields by everyday words and leads to the field', async ({ page }) => {
  const results = page.getByRole('list', { name: 'Risultati della ricerca' });
  await search(page).fill('cellulare');
  await expect(results.getByRole('link')).toHaveCount(1);
  await expect(results.getByRole('link')).toContainText('Email e telefono');
  await expect(nav(page)).toHaveCount(0);

  await search(page).fill('zzz');
  await expect(page.getByText(/Nessuna voce per «zzz»/)).toBeVisible();
  await page.getByRole('button', { name: 'Mostra tutte le voci' }).click();
  await expect(nav(page)).toBeVisible();
  await search(page).fill('iva');
  await search(page).press('Escape');
  await expect(search(page)).toHaveValue('');

  await search(page).fill('sito web');
  await search(page).press('Enter');
  await expect(h1(page, 'Condizioni e QR del PDF')).toBeVisible();
  const site = page.getByRole('textbox', { name: /Sito web per il QR code/ });
  await expect(site).toBeFocused();
  await expect(site).toBeInViewport({ ratio: 1 });

  // Validity and deposit show up after the VAT choice: the search leads to it, then to the field itself.
  await back(page).click();
  await search(page).fill('acconto alla');
  await search(page).press('Enter');
  const vat = page.getByRole('combobox', { name: /IVA dei nuovi preventivi/ });
  await expect(vat).toBeFocused();
  await expect(page.getByText('Scegli come indicarla per impostare anche validità e acconto.')).toBeVisible();
  await vat.selectOption('esclusa');
  await expect(page.locator('#settings-depositPct')).toBeVisible();
  await page.getByRole('button', { name: 'Scarta' }).click();

  await back(page).click();
  await search(page).fill('metodi');
  await results.getByRole('link').first().click();
  await expect(h1(page, 'Account e accessi')).toBeVisible();
  await expect(page.locator('#sicurezza')).toBeInViewport();
  await expect(page.locator('#sicurezza :focus')).toHaveCount(1);
});

test('desktop sidebar: marks the page, hops replace each other in the history, scrolls on its own', async ({ page }) => {
  await nav(page).getByRole('link', { name: 'Dati aziendali' }).click();
  await expect(h1(page, 'Dati aziendali')).toBeVisible();
  const { width } = page.viewportSize()!;
  if (width < 980) {
    await expect(nav(page)).toBeHidden(); // the back link leads to the index
    await expect(back(page)).toBeVisible();
    return;
  }
  await expect(nav(page).locator('[aria-current]')).toHaveText('Dati aziendali');
  await nav(page).getByRole('link', { name: 'Account e accessi' }).click();
  await nav(page).getByRole('link', { name: 'Aspetto e spazio' }).click();
  await expect(nav(page).locator('[aria-current="page"]')).toHaveText('Aspetto e spazio');
  await page.goBack();
  await expect(page).toHaveURL(/#\/impostazioni$/);

  await nav(page).getByRole('link', { name: 'Dati aziendali' }).click();
  await page.setViewportSize({ width, height: 400 });
  // Polled: the page may lay out the new window size a frame after setViewportSize resolves.
  await expect.poll(() => nav(page).evaluate(node => node.scrollHeight - node.clientHeight)).toBeGreaterThan(0);
  await page.evaluate(() => window.scrollTo(0, 400));
  await expect(nav(page).getByRole('link', { name: 'Dati aziendali' })).toBeInViewport({ ratio: 1 });
});

test('save bar stays in sight while editing; discard restores the saved values', async ({ page }) => {
  await nav(page).getByRole('link', { name: 'Dati aziendali' }).click();
  const company = page.getByRole('form', { name: 'Dati aziendali' });
  const name = company.getByRole('textbox', { name: /Ragione sociale/ });
  await name.fill('Bottega in modifica');
  await expect(company.getByRole('button', { name: 'Salva', exact: true })).toBeInViewport({ ratio: 1 });
  await company.getByRole('button', { name: 'Scarta' }).click();
  await expect(name).toHaveValue('Bottega di prova');
  await back(page).click();
  await expect(h1(page, 'Impostazioni')).toBeVisible(); // nothing to ask
});
