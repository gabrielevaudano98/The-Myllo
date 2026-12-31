import { expect, test, type Page } from '@playwright/test';
import { mockSyntheticAccount, openSyntheticApp } from './synthetic-account';

test.beforeEach(({ page, baseURL }) => mockSyntheticAccount(page, baseURL));

async function openQuoteModule(page: Page) {
  await page.goto('/tests/visual/quote.html?modules=1');
  await page.getByRole('navigation', { name: 'Fasi del preventivo' }).getByRole('button', { name: /Documento/ }).click();
  await page.getByRole('button', { name: 'Scrivi un testo nuovo' }).click();
  await page.getByRole('textbox', { name: 'Titolo del testo' }).fill('Garanzia sintetica');
}

for (const theme of ['light', 'dark']) {
  test(`quote rich text: readable targets, keyboard, selection and formatting (${theme})`, async ({ page }) => {
    await openQuoteModule(page);
    if (theme === 'dark') await page.evaluate(() => document.documentElement.classList.add('dark'));
    const editor = page.getByRole('textbox', { name: 'Testo', exact: true });
    const toolbar = page.getByRole('toolbar', { name: 'Formattazione: Testo' });
    const bold = toolbar.getByRole('button', { name: 'Grassetto' });
    const italic = toolbar.getByRole('button', { name: 'Corsivo' });
    const heading = toolbar.getByRole('button', { name: 'Titolo', exact: true });
    const list = toolbar.getByRole('button', { name: 'Elenco puntato' });

    await expect(page.getByText('Testo', { exact: true })).toBeVisible();
    await expect(editor).toHaveCSS('font-size', '16px');
    expect(await editor.evaluate(el => getComputedStyle(el).fontFamily)).toContain('Work Sans');
    for (const button of [bold, italic, heading, list]) {
      const box = await button.boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(44);
      expect(box?.height).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    // Phones and tablets: one line that scrolls, with an arrow while there is more.
    for (const width of [page.viewportSize()!.width, 768]) {
      if (width >= 1024) continue;
      await page.setViewportSize({ width, height: 844 });
      expect(new Set(await toolbar.getByRole('button').evaluateAll(list => list.map(node => Math.round(node.getBoundingClientRect().top)))).size).toBe(1);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    const more = page.locator('.rich-text__more');
    await more.click();
    await expect.poll(() => toolbar.evaluate(node => node.scrollLeft)).toBeGreaterThan(100);
    await toolbar.evaluate(node => node.scrollTo({ left: node.scrollWidth }));
    await expect(more).toHaveCount(0);
    // Format the selected initial text, including when a toolbar focus hop
    // would otherwise lose the editor selection.
    await editor.fill('Intervento sintetico');
    await editor.press('Control+a');
    await bold.focus();
    await page.keyboard.press('ArrowRight');
    await expect(italic).toBeFocused();
    await page.keyboard.press('End');
    await expect(toolbar.getByRole('button', { name: 'Ripeti modifica' })).toBeFocused();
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
  await openSyntheticApp(page, '/#/impostazioni/moduli');
  await expect(page.getByRole('heading', { name: 'Testi pronti', exact: true })).toBeVisible();

  const first = page.getByRole('button', { name: 'Altre azioni per Protezione degli ambienti' });
  const remove = async () => { await first.click(); await page.getByRole('menuitem', { name: 'Elimina' }).click(); };
  await remove();
  const confirmation = page.getByRole('alertdialog', { name: 'Eliminare il testo “Protezione degli ambienti”?' });
  await expect(confirmation.getByRole('button', { name: 'Annulla' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(first).toBeFocused();
  await remove();
  await confirmation.getByRole('button', { name: 'Elimina testo' }).click();
  await expect(first).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Modifica Ripristino e rasatura' })).toBeFocused();

  await page.getByRole('button', { name: 'Nuovo testo' }).click();
  const title = page.getByRole('textbox', { name: 'Titolo', exact: true });
  await title.fill('Bozza sintetica');
  await page.getByRole('textbox', { name: 'Contenuto del testo' }).fill('Clausola non salvata');
  const back = page.getByRole('button', { name: 'Impostazioni', exact: true });
  await back.click();
  const leave = page.getByRole('alertdialog', { name: 'Uscire senza salvare?' });
  await expect(leave.getByRole('button', { name: 'Annulla' })).toBeFocused();
  await leave.getByRole('button', { name: 'Annulla' }).click();
  await expect(back).toBeFocused();
  await expect(title).toHaveValue('Bozza sintetica');
  await expect(page.getByRole('textbox', { name: 'Contenuto del testo' })).toHaveText('Clausola non salvata');
  await back.click();
  await leave.getByRole('button', { name: 'Esci senza salvare' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Impostazioni' })).toBeVisible();
});
