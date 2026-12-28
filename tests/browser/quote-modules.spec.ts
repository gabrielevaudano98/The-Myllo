import { expect, test, type Page } from '@playwright/test';

// Synthetic fixture only (#87, #88, #89): no authentication, email or translation calls.
test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
    if (url.origin === baseURL && !url.pathname.startsWith('/api/')) return route.continue();
    return route.abort();
  });
});

const storedModules = async (page: Page) => JSON.parse(await page.getByTestId('stored-modules').textContent() || '[]');
const phase = (page: Page, name: RegExp) => page.getByRole('navigation', { name: 'Fasi del preventivo' }).getByRole('button', { name });
const leaveDialog = (page: Page) => page.getByRole('alertdialog', { name: 'Testo non confermato' });

test('modules: destination, cancel, leave guard and single confirm', async ({ page }) => {
  await page.goto('/tests/visual/quote.html?modules=1');
  await expect(page.getByRole('heading', { level: 1, name: 'Restauro pareti e porte' })).toBeVisible();
  // #134: ready texts live in step 2 (Prezzi e testi), after the work.
  await phase(page, /Prezzi e testi/).click();
  await expect(page.getByRole('heading', { name: 'Testi pronti' })).toBeVisible();
  // GENERICA quote: system templates limited to other types are not offered, whatever their ID.
  await expect(page.getByRole('button', { name: /Ripristino e rasatura/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Finitura decorativa/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Protezione degli ambienti/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Tinteggiatura della facciata/ })).toHaveCount(0);

  // New → Annulla leaves the document unchanged and returns focus to the button.
  await page.getByRole('button', { name: 'Scrivi un testo nuovo' }).click();
  await page.getByRole('textbox', { name: 'Titolo del testo' }).fill('Bozza da scartare');
  await page.getByRole('button', { name: 'Annulla', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Scrivi un testo nuovo' })).toBeFocused();
  expect(await storedModules(page)).toEqual([]);

  // Changing step with unconfirmed text asks first and keeps the text until the choice.
  await page.getByRole('button', { name: 'Scrivi un testo nuovo' }).click();
  const title = page.getByRole('textbox', { name: 'Titolo del testo' });
  await title.fill('Garanzia');
  await phase(page, /Lavori/).click();
  await expect(leaveDialog(page)).toBeVisible();
  await leaveDialog(page).getByRole('button', { name: 'Continua a modificare' }).click();
  await expect(title).toHaveValue('Garanzia');
  await phase(page, /Lavori/).click();
  await leaveDialog(page).getByRole('button', { name: 'Scarta' }).click();
  await expect(page.getByRole('heading', { name: 'Lavorazioni' })).toBeVisible();
  expect(await storedModules(page)).toEqual([]);

  // Double confirm inserts exactly one instance and focus returns to it.
  await phase(page, /Prezzi e testi/).click();
  await page.getByRole('button', { name: 'Scrivi un testo nuovo' }).click();
  await page.getByRole('textbox', { name: 'Titolo del testo' }).fill('Garanzia');
  // Two activations before React re-renders, as a fast double tap would produce.
  await page.getByRole('button', { name: 'Conferma testo' }).evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
  await expect(page.getByRole('button', { name: 'Modifica Garanzia' })).toBeFocused();
  await expect.poll(async () => (await storedModules(page)).length).toBe(1);

  // Edit → change step → Salva stores the edit once and then proceeds.
  await page.getByRole('button', { name: 'Modifica Garanzia' }).click();
  await page.getByRole('textbox', { name: 'Titolo del testo' }).fill('Garanzia biennale');
  await phase(page, /Lavori/).click();
  await leaveDialog(page).getByRole('button', { name: 'Salva testo' }).click();
  await expect(page.getByRole('heading', { name: 'Lavorazioni' })).toBeVisible();
  const modules = await storedModules(page);
  expect(modules).toHaveLength(1);
  expect(modules[0].title).toBe('Garanzia biennale');

  // Two identical-looking selections stay independent: templates are matched by origin ID.
  await phase(page, /Prezzi e testi/).click();
  const template = (name: string) => page.getByRole('button', { name: new RegExp(`^${name} (Aggiungi|Nel preventivo)`) });
  await template('Ripristino e rasatura').click();
  await template('Finitura decorativa').click();
  await expect(template('Ripristino e rasatura')).toHaveAttribute('aria-pressed', 'true');
  await template('Ripristino e rasatura').click();
  await expect(template('Ripristino e rasatura')).toHaveAttribute('aria-pressed', 'false');
  await expect(template('Finitura decorativa')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await storedModules(page)).map((item: { templateId?: string }) => item.templateId ?? null))
    .toEqual([null, 'myllo-decorazione']);
});

test('clauses: move up/down keeps focus, announces position and disables boundaries (#100)', async ({ page }) => {
  await page.goto('/tests/visual/quote.html?modules=1');
  await expect(page.getByRole('heading', { level: 1, name: 'Restauro pareti e porte' })).toBeVisible();
  await phase(page, /Prezzi e testi/).click();
  const template = (name: string) => page.getByRole('button', { name: new RegExp(`^${name} (Aggiungi|Nel preventivo)`) });
  await template('Ripristino e rasatura').click();
  await template('Finitura decorativa').click();
  const order = async () => (await storedModules(page)).map((item: { title: string }) => item.title);
  const first = await order();
  expect(first).toHaveLength(2);

  const menu = (name: string) => page.getByRole('button', { name: `Altre azioni per ${name}` });
  const item = (name: string) => page.getByRole('menuitem', { name });
  // First item cannot move up; last cannot move down.
  await menu(first[0]).click();
  await expect(item('Sposta sopra')).toBeDisabled();
  await page.keyboard.press('Escape');
  await menu(first[1]).click();
  await expect(item('Sposta sotto')).toBeDisabled();

  // Move the second clause up: order persisted, focus back on its own menu, live announcement.
  await item('Sposta sopra').click();
  await expect.poll(order).toEqual([first[1], first[0]]);
  await expect(page.getByText('Spostato in posizione 1 di 2', { exact: true })).toBeAttached();
  await expect(menu(first[1])).toBeFocused();

  // «Rimuovi» asks nothing: «Annulla» puts the text back where it was.
  await menu(first[1]).click();
  await item('Rimuovi').click();
  await expect.poll(order).toEqual([first[0]]);
  await page.locator('.myllo-toast').getByRole('button', { name: 'Annulla' }).click();
  await expect.poll(order).toEqual([first[1], first[0]]);

  // Reopening the step keeps the instance order (persisted in the quote, not the templates).
  await phase(page, /Lavori/).click();
  await phase(page, /Prezzi e testi/).click();
  await expect.poll(order).toEqual([first[1], first[0]]);
});

test('removing an edited template copy asks explicitly, cancelling keeps its content and focus', async ({ page }) => {
  await page.goto('/tests/visual/quote.html?modules=1');
  await phase(page, /Prezzi e testi/).click();
  const template = page.getByRole('button', { name: /^Ripristino e rasatura (Aggiungi|Nel preventivo)/ });
  await template.click();
  await page.getByRole('button', { name: 'Modifica Ripristino e rasatura' }).click();
  await page.getByRole('textbox', { name: 'Titolo del testo' }).fill('Rasatura personalizzata');
  await page.getByRole('button', { name: 'Conferma testo' }).click();
  await expect.poll(async () => (await storedModules(page))[0]?.edited).toBe(true);
  const previous = await storedModules(page);

  await template.click();
  const confirm = page.getByRole('alertdialog', { name: 'Rimuovere “Rasatura personalizzata”?' });
  await expect(confirm.getByRole('button', { name: 'Annulla' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(confirm).toHaveCount(0);
  await expect(template).toBeFocused();
  expect(await storedModules(page)).toEqual(previous);

  await template.click();
  await confirm.getByRole('button', { name: 'Rimuovi testo' }).click();
  await expect(confirm).toHaveCount(0);
  await expect(template).toBeFocused();
  await expect(template).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(async () => await storedModules(page)).toEqual([]);
});
