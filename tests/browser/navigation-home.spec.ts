import { expect, test, type Page } from '@playwright/test';

// Home + navigation (#41/#42) on the synthetic fixture tests/visual/home.html:
// no auth, no network, synthetic names only.
const fixture = '/tests/visual/home.html';

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
    if (url.origin === baseURL && !url.pathname.startsWith('/api/')) return route.continue();
    return route.abort();
  });
});

const nav = (page: Page) => page.getByRole('navigation', { name: 'Navigazione principale' });

async function assertNoHorizontalOverflow(page: Page) {
  const { content, viewport } = await page.evaluate(() => ({ content: document.documentElement.scrollWidth, viewport: window.innerWidth }));
  expect(content).toBeLessThanOrEqual(viewport + 1);
}

test('four fixed destinations, current one marked, bottom bar on phones', async ({ page }) => {
  await page.goto(fixture);
  await expect(page.getByRole('heading', { level: 1, name: 'Buongiorno, Bottega Esempio' })).toBeVisible();
  for (const name of ['Home', 'Clienti', 'Preventivi', 'Impostazioni']) await expect(nav(page).getByRole('link', { name })).toBeVisible();
  await expect(nav(page).getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
  await expect(page).toHaveTitle('Home · Myllo');

  const box = await nav(page).boundingBox();
  const viewport = page.viewportSize()!;
  if (viewport.width < 600) {
    expect(Math.round(box!.y + box!.height)).toBe(viewport.height);
    const height = await page.evaluate(() => getComputedStyle(document.querySelector('.workspace')!).getPropertyValue('--app-bottom-nav-height').trim());
    expect(height).not.toBe('0px');
    for (const link of await nav(page).getByRole('link').all()) {
      const target = await link.boundingBox();
      expect(target!.height).toBeGreaterThanOrEqual(44);
    }
  } else {
    expect(box!.y).toBeLessThan(120);
    // Work sections next to the brand, settings at the end beside the sync icon.
    const at = async (name: string) => (await nav(page).getByRole('link', { name }).boundingBox())!;
    const [quotes, settings] = [await at('Preventivi'), await at('Impostazioni')];
    expect(settings.x - (quotes.x + quotes.width)).toBeGreaterThan(100);
  }
  await assertNoHorizontalOverflow(page);
  expect(await page.locator('.app-nav__label').evaluateAll(labels => labels.filter(l => l.scrollWidth > l.clientWidth).length)).toBe(0);

  await nav(page).getByRole('link', { name: 'Preventivi' }).click();
  await expect(page).toHaveURL(/#\/preventivi$/);
  await expect(nav(page).getByRole('link', { name: 'Preventivi' })).toHaveAttribute('aria-current', 'page');
  await expect(page).toHaveTitle('Preventivi · Myllo');
});

test('a row opened from home names home in its back link and Back restores scroll and focus', async ({ page }) => {
  await page.goto(fixture);
  const row = page.getByRole('link', { name: /^Rasatura pareti soggiorno/ });
  await row.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => window.scrollY);
  await row.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Rasatura pareti soggiorno' })).toBeFocused();
  await expect(page).toHaveURL(/#\/preventivi\/q4$/);
  await expect(page).toHaveTitle('Rasatura pareti soggiorno · Myllo');
  // Drilling down keeps the tab you came from.
  await expect(nav(page).getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page');

  await page.getByRole('button', { name: 'Home', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Buongiorno/ })).toBeVisible();
  await expect(row).toBeFocused();
  expect(Math.abs(await page.evaluate(() => window.scrollY) - before)).toBeLessThanOrEqual(2);

  // The in-app Back used the same history entry: browser Forward/Back move between the same screens.
  await page.goForward();
  await expect(page.getByRole('heading', { level: 1, name: 'Rasatura pareti soggiorno' })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/#\/$/);
});

test('a direct link to a client falls back to the archive, an invalid id is recoverable', async ({ page }) => {
  await page.goto(`${fixture}#/clienti/c2`);
  await expect(page.getByRole('heading', { level: 1, name: 'Bruno Campione' })).toBeVisible();
  await expect(nav(page).getByRole('link', { name: 'Clienti' })).toHaveAttribute('aria-current', 'page');
  await page.getByRole('button', { name: 'Clienti', exact: true }).click();
  await expect(page).toHaveURL(/#\/clienti$/);

  await page.goto(`${fixture}#/preventivi/non-esiste`);
  await expect(page.getByRole('heading', { level: 1, name: 'Preventivo non trovato' })).toBeVisible();
  await expect(page).toHaveTitle('Preventivo non trovato · Myllo');
  await page.getByRole('button', { name: 'Torna ai preventivi' }).click();
  await expect(page).toHaveURL(/#\/preventivi$/);

  await page.goto(`${fixture}#/qualcosa/di/strano`);
  await expect(page.getByRole('heading', { level: 1, name: 'Pagina non trovata' })).toBeVisible();
  await page.getByRole('button', { name: 'Vai alla home' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Buongiorno/ })).toBeVisible();
});

test('leaving a screen with unsaved changes asks first, by nav and by browser Back', async ({ page }) => {
  await page.goto(`${fixture}?dirty#/preventivi/q1`);
  await page.getByRole('textbox', { name: 'Nota di prova' }).fill('modifica');

  await nav(page).getByRole('link', { name: 'Home' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Uscire senza salvare?' });
  await expect(confirm).toBeVisible();
  await expect(confirm.getByRole('button', { name: 'Annulla' })).toBeFocused();
  await confirm.getByRole('button', { name: 'Annulla' }).click();
  await expect(page.getByRole('textbox', { name: 'Nota di prova' })).toHaveValue('modifica');
  await expect(page).toHaveURL(/#\/preventivi\/q1$/);

  await nav(page).getByRole('link', { name: 'Clienti' }).click();
  await confirm.getByRole('button', { name: 'Esci senza salvare' }).click();
  await expect(page).toHaveURL(/#\/clienti$/);
});

test('browser Back with a dialog open closes the dialog and keeps the screen', async ({ page }) => {
  await page.goto(fixture);
  await nav(page).getByRole('link', { name: 'Clienti' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Clienti' })).toBeVisible();
  await nav(page).getByRole('link', { name: 'Home' }).click();
  const home = page.getByRole('heading', { level: 1, name: 'Buongiorno, Bottega Esempio' });
  await expect(home).toBeVisible();

  const opener = page.getByRole('button', { name: 'Nuovo preventivo', exact: true });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Nuovo preventivo' });
  await expect(dialog).toBeVisible();
  await page.goBack();
  await expect(dialog).toBeHidden();
  await expect(home).toBeVisible();
  await expect(page).toHaveURL(/#\/$/);
  await expect(opener).toBeFocused();

  // Closed with Escape: its history marker is consumed, Back then leaves the screen as usual.
  await opener.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/#\/$/);
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1, name: 'Clienti' })).toBeVisible();
  await expect(page).toHaveURL(/#\/clienti$/);
});

test('first run: first steps, one-step first quote creates client and opens it', async ({ page }) => {
  await page.goto(`${fixture}?state=empty`);
  await expect(page.getByRole('heading', { level: 1, name: 'Buongiorno' })).toBeVisible();
  // A callout that says it is advice, open on the first visit, with one line per step.
  const steps = page.getByRole('region', { name: 'Primi passi con Myllo' });
  const toggle = steps.getByRole('button', { name: /Primi passi/ });
  await expect(toggle).toContainText('Consiglio');
  await expect(toggle).toContainText('0 di 4 fatti');
  await expect(steps.getByRole('listitem')).toHaveCount(4);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(steps.getByText('Manda il PDF al cliente')).toBeHidden();
  await toggle.click();
  await expect(steps.getByRole('button', { name: /Metti il tuo nome sui PDF/ })).toBeVisible();
  await assertNoHorizontalOverflow(page);

  await page.getByRole('button', { name: 'Crea il primo preventivo' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nuovo preventivo' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Crea preventivo' }).click();
  await expect(dialog.getByText('Inserisci il nome del cliente')).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: 'Per chi è il lavoro?' })).toBeFocused();
  await dialog.getByRole('textbox', { name: 'Per chi è il lavoro?' }).fill('Cliente Di Prova');
  await dialog.getByRole('radio', { name: 'Esterni' }).click();
  await dialog.getByRole('textbox', { name: 'Titolo del preventivo' }).fill('Facciata di prova');
  await dialog.getByRole('button', { name: 'Crea preventivo' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Facciata di prova' })).toBeVisible();
  await expect(page).toHaveURL(/#\/preventivi\/q/);

  await nav(page).getByRole('link', { name: 'Home' }).click();
  await expect(page.getByRole('heading', { name: 'Riprendi' })).toBeVisible();
  // The first step is ticked, the callout waits closed.
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toContainText('1 di 4 fatti');
  await page.getByRole('link', { name: /^Facciata di prova/ }).click();
  await expect(page).toHaveURL(/#\/preventivi\/q/);
});

test('hiding the first steps keeps the quick actions', async ({ page }) => {
  await page.goto(`${fixture}?state=partial`);
  await page.getByRole('button', { name: 'Nascondi i primi passi' }).click();
  await expect(page.getByText('Primi passi')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Metti il tuo nome sui PDF' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Crea il primo preventivo' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Nuovo cliente' })).toBeVisible();
  // A client without quotes is still in sight.
  await expect(page.getByRole('region', { name: 'I tuoi clienti' }).getByRole('link', { name: /Anna Esempio/ })).toBeVisible();
});

test('home in dark theme has no overflow', async ({ page }) => {
  await page.goto(`${fixture}?theme=dark`);
  await expect(page.getByRole('heading', { name: 'Metti il tuo nome sui PDF' })).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Consigli' })).toContainText('Consiglio');
  await assertNoHorizontalOverflow(page);
});
