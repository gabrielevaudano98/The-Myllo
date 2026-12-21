import { expect, test, type Page } from '@playwright/test';

// Synthetic fixture only (#188): section navigation of Settings, sidebar on desktop and horizontal bar below 980px.
test.use({ contextOptions: { reducedMotion: 'reduce' } });
test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
    if (url.origin === baseURL && !url.pathname.startsWith('/api/')) return route.continue();
    return route.abort();
  });
  await page.goto('/tests/visual/regression.html?view=settings-router#/impostazioni');
  await expect(page.getByRole('heading', { name: 'Impostazioni', level: 1 })).toBeVisible();
});

const index = (page: Page) => page.getByRole('navigation', { name: 'Sezioni delle impostazioni' });
const isDesktop = (page: Page) => page.viewportSize()!.width >= 980;

test('choosing a section moves scroll and focus, keeps the route and survives a reload', async ({ page }) => {
  const nav = index(page);
  await expect(nav.getByRole('link', { name: 'Dati aziendali' })).toHaveAttribute('aria-current', 'location');
  await nav.getByRole('link', { name: 'Aspetto' }).press('Enter');
  const heading = page.getByRole('heading', { name: 'Aspetto', level: 2 });
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport();
  await expect(nav.getByRole('link', { name: 'Aspetto' })).toHaveAttribute('aria-current', 'location');
  await expect(nav.locator('[aria-current]')).toHaveCount(1);
  await expect(page).toHaveURL(/#\/impostazioni$/);
  await expect(heading).toHaveCSS('outline-style', 'solid'); // keyboard users see where focus landed
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Impostazioni', level: 1 })).toBeVisible();
  await expect(page).toHaveURL(/#\/impostazioni$/);
  // Sicurezza is titled by its disclosure button: focus goes there and it still opens.
  await nav.getByRole('link', { name: 'Sicurezza' }).press('Enter');
  const security = page.getByRole('button', { name: /Sicurezza dell’account/ });
  await expect(security).toBeFocused();
  await expect(security).toHaveAttribute('aria-expanded', 'false');
});

test('the navigation stays on screen, follows the page and scrolls on its own', async ({ page }) => {
  const { width } = page.viewportSize()!;
  // A window too low for the whole sidebar.
  const desktop = isDesktop(page);
  if (desktop) await page.setViewportSize({ width, height: 400 });
  const nav = index(page);
  // Polled: the page may lay out the new window size a frame after setViewportSize resolves.
  await expect.poll(() => nav.evaluate((node, vertical) => vertical ? node.scrollHeight - node.clientHeight : node.scrollWidth - node.clientWidth, desktop)).toBeGreaterThan(0);

  await page.getByRole('form', { name: 'Preventivo PDF' }).evaluate(node => window.scrollTo(0, node.getBoundingClientRect().top + window.scrollY - 100));
  await expect(nav.getByRole('link', { name: 'Preventivo PDF' })).toHaveAttribute('aria-current', 'location');
  await expect(nav.getByRole('link', { name: 'Preventivo PDF' })).toBeInViewport({ ratio: 1 });

  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const last = nav.getByRole('link', { name: 'Informazioni' });
  await expect(last).toHaveAttribute('aria-current', 'location');
  await expect(last).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});

test('unsaved sections are marked and their save bar stays in sight while editing', async ({ page }) => {
  const nav = index(page);
  await page.getByRole('textbox', { name: /Ragione sociale/ }).fill('Bottega in modifica');
  await expect(nav.getByRole('link', { name: 'Dati aziendali (da salvare)' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Preventivo PDF', exact: true })).toBeVisible();
  const company = page.getByRole('form', { name: 'Dati aziendali' });
  await expect(company.getByRole('button', { name: 'Salva dati aziendali' })).toBeInViewport({ ratio: 1 });
  await company.getByRole('button', { name: 'Scarta' }).click();
  await expect(nav.getByRole('link', { name: 'Dati aziendali', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: /Ragione sociale/ })).toHaveValue('Bottega di prova');
});
