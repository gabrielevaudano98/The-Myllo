import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
    if (url.origin === baseURL && !url.pathname.startsWith('/api/')) return route.continue();
    return route.abort();
  });
});

test('undo and redo two price edits and a deletion, with total and stored rows', async ({ page }) => {
  await page.goto('/tests/visual/quote.html?rows=empty&type=generic');
  await page.getByRole('button', { name: 'Prosegui ai lavori' }).click();
  const history = page.getByRole('group', { name: 'Cronologia modifiche' });
  const undo = history.getByRole('button', { name: 'Annulla', exact: true });
  const redo = history.getByRole('button', { name: 'Ripeti', exact: true });
  const price = (n: number) => page.getByRole('textbox', { name: `Prezzo (€) lavorazione ${n}` });
  const qty = (n: number) => page.getByRole('textbox', { name: `Quantità lavorazione ${n}` });
  const total = page.locator('.quote-total strong');
  const stored = () => page.getByTestId('stored-work').evaluate(n => JSON.parse(n.textContent || '[]').map((i: any) => i.price));
  for (let i = 1; i <= 3; i++) {
    await page.getByRole('button', { name: 'Aggiungi lavorazione' }).click();
    await page.getByRole('textbox', { name: `Descrizione lavorazione ${i}` }).fill(`Voce ${i}`);
    await page.getByRole('radiogroup', { name: `Unità di addebito lavorazione ${i}` }).getByRole('radio', { name: 'Pezzi' }).click();
    await price(i).fill('10');
    await qty(i).fill('1');
  }
  await expect(total).toHaveText('30,00 €');
  await page.waitForTimeout(1200); // new step: do not coalesce with the entry above
  await page.getByRole('button', { name: /^(Modifica|Comprimi) lavorazione 1:/ }).click();
  await price(1).fill('20');
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: /^(Modifica|Comprimi) lavorazione 2:/ }).click();
  await price(2).fill('40');
  await expect(total).toHaveText('70,00 €');
  await page.getByRole('button', { name: /^(Modifica|Comprimi) lavorazione 3:/ }).click();
  await page.getByRole('button', { name: 'Elimina Voce 3, lavorazione 3' }).click();
  await page.getByRole('dialog', { name: 'Eliminare la lavorazione?' }).getByRole('button', { name: 'Elimina' }).click();
  await expect(total).toHaveText('60,00 €');
  expect(await stored()).toEqual([20, 40]);

  await undo.click();
  await expect(total).toHaveText('70,00 €');
  expect(await stored()).toEqual([20, 40, 10]);
  await undo.click();
  await expect(total).toHaveText('40,00 €');
  expect(await stored()).toEqual([20, 10, 10]);
  await page.keyboard.press('Control+Z');
  await expect(total).toHaveText('30,00 €');
  expect(await stored()).toEqual([10, 10, 10]);
  await redo.click();
  await expect(total).toHaveText('40,00 €');
  await page.keyboard.press('Control+Shift+Z');
  await expect(total).toHaveText('70,00 €');
  await page.keyboard.press('Control+Y');
  await expect(total).toHaveText('60,00 €');
  expect(await stored()).toEqual([20, 40]);
  await expect(redo).toBeDisabled();
});
