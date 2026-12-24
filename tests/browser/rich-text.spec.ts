import { expect, test, type Page } from '@playwright/test';

const scope = 'synthetic-rich-text';
const timestamp = '2025-01-01T00:00:00.000Z';

// Both quote and template editors: synthetic fixtures/isolated local app.
// Never send a request to an actual provider.
test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    const req = route.request();
    if (['blob:', 'data:'].includes(url.protocol)) return route.continue();
    if (url.origin === baseURL && !url.pathname.startsWith('/api/')) return route.continue();
    if (url.hostname === 'auth.example.invalid') {
      const headers = {
        'Access-Control-Allow-Origin': baseURL!,
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Allow-Headers': req.headers()['access-control-request-headers'] || '*',
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
      };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (req.method() === 'GET' && /\/get-session\/?$/.test(url.pathname)) {
        return route.fulfill({ status: 200, headers, json: {
          user: { id: scope, name: 'Account sintetico', email: 'template@example.invalid', emailVerified: true, createdAt: timestamp, updatedAt: timestamp },
          session: { id: 'synthetic-session', userId: scope, token: 'synthetic-token', expiresAt: '2099-01-01T00:00:00.000Z', createdAt: timestamp, updatedAt: timestamp },
        } });
      }
    }
    return route.abort();
  });
});

async function openQuoteModule(page: Page) {
  await page.goto('/tests/visual/quote.html?modules=1');
  await page.getByRole('navigation', { name: 'Fasi del preventivo' }).getByRole('button', { name: /Prezzi e testi/ }).click();
  await page.getByRole('button', { name: 'Scrivi un testo nuovo' }).click();
  await page.getByRole('textbox', { name: 'Titolo del testo' }).fill('Garanzia sintetica');
}

for (const theme of ['light', 'dark']) {
  test(`quote rich text: readable targets, keyboard, selection and formatting (${theme})`, async ({ page }) => {
    await openQuoteModule(page);
    if (theme === 'dark') await page.evaluate(() => document.documentElement.classList.add('dark'));
    const editor = page.getByRole('textbox', { name: 'Descrizione del lavoro' });
    const toolbar = page.getByRole('toolbar', { name: 'Formattazione: Descrizione del lavoro' });
    const bold = toolbar.getByRole('button', { name: 'Grassetto' });
    const italic = toolbar.getByRole('button', { name: 'Corsivo' });
    const heading = toolbar.getByRole('button', { name: 'Titolo' });
    const list = toolbar.getByRole('button', { name: 'Elenco puntato' });

    await expect(page.getByText('Descrizione del lavoro', { exact: true })).toBeVisible();
    await expect(editor).toHaveCSS('font-size', '16px');
    expect(await editor.evaluate(el => getComputedStyle(el).fontFamily)).toContain('Work Sans');
    for (const button of [bold, italic, heading, list]) {
      const box = await button.boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(44);
      expect(box?.height).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    // Format the selected initial text, including when a toolbar focus hop
    // would otherwise lose the editor selection.
    await editor.fill('Intervento sintetico');
    await editor.press('Control+a');
    await bold.focus();
    await page.keyboard.press('ArrowRight');
    await expect(italic).toBeFocused();
    await page.keyboard.press('End');
    await expect(list).toBeFocused();
    await page.keyboard.press('Home');
    await expect(bold).toBeFocused();
    await expect(bold).toHaveCSS('outline-style', 'solid');
    await page.keyboard.press('Enter');
    await expect(editor).toBeFocused();
    await expect(editor.locator('b, strong')).toHaveText('Intervento sintetico');
    await expect(bold).toHaveAttribute('aria-pressed', 'true');

    // Changing theme doesn't affect the persisted rich text or its selected state.
    await page.getByRole('button', { name: 'Conferma testo' }).click();
    const stored = page.getByTestId('stored-modules');
    await expect(stored).toContainText('Intervento sintetico');
    expect(JSON.parse((await stored.textContent())!)[0].content).toMatch(/<(b|strong)>Intervento sintetico<\/(b|strong)>/);
    await page.getByRole('button', { name: 'Modifica Garanzia sintetica' }).click();
    await expect(editor.locator('b, strong')).toHaveText('Intervento sintetico');
  });
}

test('reusable settings templates: shared confirmations restore focus and preserve the draft on cancel', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false }));
  // Seed the existing isolated fixture with a synthetic IDB archive, so a failed
  // real first fetch is not misrepresented as an empty collection.
  await page.goto('/tests/visual/offline-recovery.html');
  await page.waitForFunction(() => !!window.offlineRecovery);
  await page.evaluate(scope => window.offlineRecovery.seed(scope), scope);
  await page.goto('/#/impostazioni/moduli');
  await expect(page.getByRole('heading', { name: 'Moduli riutilizzabili', exact: true })).toBeVisible();

  const first = page.getByRole('button', { name: 'Elimina Protezione degli ambienti' });
  await first.click();
  const confirmation = page.getByRole('alertdialog', { name: 'Eliminare il modello “Protezione degli ambienti”?' });
  await expect(confirmation.getByRole('button', { name: 'Annulla' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(first).toBeFocused();
  await first.click();
  await confirmation.getByRole('button', { name: 'Elimina modello' }).click();
  await expect(first).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Modifica Ripristino e rasatura' })).toBeFocused();

  await page.getByRole('button', { name: 'Nuovo modulo' }).click();
  const title = page.getByRole('textbox', { name: 'Titolo', exact: true });
  await title.fill('Bozza sintetica');
  await page.getByRole('textbox', { name: 'Contenuto del modulo' }).fill('Clausola non salvata');
  const back = page.getByRole('button', { name: 'Impostazioni', exact: true });
  await back.click();
  const leave = page.getByRole('alertdialog', { name: 'Uscire senza salvare?' });
  await expect(leave.getByRole('button', { name: 'Annulla' })).toBeFocused();
  await leave.getByRole('button', { name: 'Annulla' }).click();
  await expect(back).toBeFocused();
  await expect(title).toHaveValue('Bozza sintetica');
  await expect(page.getByRole('textbox', { name: 'Contenuto del modulo' })).toHaveText('Clausola non salvata');
  await back.click();
  await leave.getByRole('button', { name: 'Esci senza salvare' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Impostazioni' })).toBeVisible();
});
