import { expect, test, type Page } from '@playwright/test';
import { clean } from './sites-fixture';

// The buttons that lead to cantieri, «Prima e dopo» and «Andamento», on the real screens with device data only.
const MOUNT = '/tests/visual/mount.html';
const stored = async (page: Page) => JSON.parse(await page.getByTestId('stored').textContent() ?? '{}');
const png = { name: 'parete.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') };

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
    return url.origin === baseURL && !url.pathname.startsWith('/api/') ? route.continue() : route.abort();
  });
  await page.addInitScript(() => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false }));
});

test('scheda cliente: i cantieri stanno tra «Preventivi» e «Dati del cliente», chiaro e scuro', async ({ page }) => {
  await page.goto(`${MOUNT}?view=client&sites=1`);
  const row = page.getByRole('button', { name: /Casa al mare/ });
  await expect(row).toContainText('1 preventivo');
  // «Storia» is beside the page where there is room, otherwise before the contact data.
  const wide = page.viewportSize()!.width >= 1100;
  await expect.poll(() => page.getByRole('heading', { level: 2 }).allTextContents())
    .toEqual(wide ? ['Preventivi', 'Cantieri', 'Dati del cliente', 'Storia'] : ['Preventivi', 'Cantieri', 'Storia', 'Dati del cliente']);
  await clean(page);
  await page.evaluate(() => document.documentElement.classList.add('dark'));
  await clean(page);
  await row.click();
  await expect(page.getByTestId('opened')).toHaveText('site:s1');
  await page.getByRole('button', { name: 'Nuovo cantiere' }).click();
  await expect(page.getByTestId('opened')).toHaveText('sites');
});

test('dati del lavoro: «Cantiere» collega il preventivo, solo tra quelli attivi', async ({ page }) => {
  await page.goto(`${MOUNT}?sites=1`);
  await page.getByRole('button', { name: /Modifica i dati del lavoro/ }).click();
  const select = page.getByLabel('Cantiere');
  await expect(select.locator('option')).toHaveText(['Nessuno', 'Casa al mare']);
  await select.selectOption({ label: 'Casa al mare' });
  await expect.poll(async () => (await stored(page)).workSite).toMatchObject({ siteId: 's1', address: 'Lungomare 8' });
  await expect(page.getByLabel('Indirizzo del lavoro')).toHaveValue('Lungomare 8');
  await clean(page);
  await select.selectOption({ label: 'Nessuno' });
  await expect.poll(async () => (await stored(page)).workSite.siteId ?? null).toBeNull();
});

test('senza cantieri la scelta non compare; «Prima e dopo» è in «Altre azioni»', async ({ page }) => {
  await page.goto(MOUNT);
  await page.getByRole('button', { name: /Modifica i dati del lavoro/ }).click();
  await expect(page.getByLabel('Titolo del lavoro')).toBeVisible();
  await expect(page.getByLabel('Cantiere')).toHaveCount(0);
  await page.getByRole('button', { name: 'Altre azioni' }).click();
  await page.getByRole('menuitem', { name: 'Foto prima e dopo' }).click();
  await expect(page.getByTestId('opened')).toHaveText('photos');
});

for (const storage of ['', '&storage=1']) {
  test(`foto della stanza: si segnano «Prima» e «Dopo» (${storage ? 'archivio foto' : 'solo telefono'})`, async ({ page }) => {
    await page.goto(`${MOUNT}?interni=1${storage}`);
    await page.getByRole('navigation', { name: 'Fasi del preventivo' }).getByRole('button', { name: /^1 Lavori/ }).click();
    await page.getByRole('button', { name: /^Cucina/ }).click();
    await page.getByRole('button', { name: /Note e foto/ }).click();
    if (storage) await page.getByTestId('attachment-input').setInputFiles(png);
    else await page.locator('#photo-upload').setInputFiles(png);
    const choice = page.getByRole('radiogroup', { name: 'Prima o dopo: Foto 1' });
    await choice.getByRole('radio', { name: 'Prima' }).click();
    await clean(page);
    await page.getByRole('button', { name: 'Salva stanza' }).click();
    await expect.poll(async () => (await stored(page)).phases).toEqual(['before']);
  });
}

test('Home: «Vedi andamento» solo per il Titolare', async ({ page }) => {
  await page.goto('/tests/visual/home.html?todo=full');
  await page.getByRole('tab', { name: /^In attesa/ }).click();
  await page.getByRole('tabpanel', { name: /^In attesa/ }).getByRole('button', { name: 'Vedi andamento' }).click();
  await expect(page.getByRole('heading', { name: 'Andamento' })).toBeVisible();
  await page.goto('/tests/visual/home.html?todo=full&member=1');
  await page.getByRole('tab', { name: /^In attesa/ }).click();
  await expect(page.getByRole('heading', { name: 'In attesa di risposta' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Vedi andamento' })).toHaveCount(0);
});
