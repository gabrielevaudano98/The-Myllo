import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// «Aspetto del PDF»: choices, live preview from the real generator, save, undo. Synthetic fixture, no network.
test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
    if (url.origin === baseURL && !url.pathname.startsWith('/api/')) return route.continue();
    return route.abort();
  });
});
// jsPDF stores colours with two decimals: compare each channel with a small tolerance.
const bandColor = (page: Page) => page.locator('.pdf-style__page rect').first().getAttribute('fill');
const near = (hex: string | null, expected: string) => !!hex && [1, 3, 5].every(i => Math.abs(parseInt(hex.slice(i, i + 2), 16) - parseInt(expected.slice(i, i + 2), 16)) <= 2);
const preview = 'Prima pagina di un preventivo di prova con le tue scelte';

test('choosing updates the preview, saves only the style and can be undone', async ({ page }) => {
  await page.goto('/tests/visual/regression.html?view=pdf-style');
  const sheet = page.getByRole('img', { name: preview });
  await expect(sheet).toBeVisible({ timeout: 20_000 });
  await expect(sheet.getByText('Maria Rossi')).toBeAttached();
  expect(near(await bandColor(page), '#1f4e8c')).toBe(false);
  const save = page.getByRole('button', { name: 'Salva aspetto' });
  await expect(save).toBeDisabled();

  // A template arrives complete, with its own colour and lettering.
  await page.getByRole('radio', { name: 'Moderno' }).check();
  await expect(page.getByRole('radio', { name: 'Blu' })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Lineare' })).toBeChecked();
  await expect.poll(async () => near(await bandColor(page), '#1f4e8c')).toBe(true);
  await expect(page.getByText('Modifiche non salvate')).toBeVisible();
  await save.click();
  await expect(page.getByText(/Salvato sul dispositivo/)).toBeVisible();
  await expect(page.getByTestId('stored')).toHaveText('{"template":"fascia","color":"#1f4e8c","font":"moderno","logoSize":"m"}');

  await page.getByLabel('Il tuo colore').fill('#ff8800');
  await expect.poll(async () => near(await bandColor(page), '#ff8800')).toBe(true);
  await page.getByRole('button', { name: 'Annulla' }).click();
  await expect(page.getByRole('radio', { name: 'Blu' })).toBeChecked();
  await expect(save).toBeDisabled();
});

test('the gallery shows every template; a colour chosen by hand follows it and can be put back', async ({ page }) => {
  await page.goto('/tests/visual/regression.html?view=pdf-style');
  const names = ['Classico', 'Moderno', 'Minimalista', 'Alternativo', 'Elegante', 'Tecnico'];
  for (const name of names) await expect(page.getByRole('radio', { name })).toBeAttached();
  await expect(page.locator('.pdf-style__thumb svg')).toHaveCount(names.length, { timeout: 20_000 });
  await page.getByRole('radio', { name: 'Rosso' }).check();
  await page.getByRole('radio', { name: 'Alternativo' }).check();
  await expect(page.getByRole('radio', { name: 'Rosso' })).toBeChecked();
  await page.getByRole('button', { name: 'Torna a colore e carattere del template' }).click();
  await expect(page.getByRole('radio', { name: 'Terracotta' })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Alternativo' })).toBeChecked();
});

test('a failed save keeps the choices; the sample PDF downloads', async ({ page }) => {
  await page.goto('/tests/visual/regression.html?view=pdf-style&error=1');
  await page.getByRole('radio', { name: 'Minimalista' }).check();
  await page.getByRole('button', { name: 'Salva aspetto' }).click();
  await expect(page.getByText('Non salvato')).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Minimalista' })).toBeChecked();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Scarica un PDF di prova' }).click();
  expect((await download).suggestedFilename()).toBe('Preventivo_di_prova.pdf');
});

for (const theme of ['light', 'dark']) test(`accessible and without sideways scroll, ${theme}`, async ({ page }) => {
  await page.goto(`/tests/visual/regression.html?view=pdf-style&theme=${theme}`);
  await expect(page.getByRole('img', { name: preview })).toBeVisible({ timeout: 20_000 });
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('a Collaboratore sees the look and the sample but cannot change it', async ({ page }) => {
  await page.goto('/tests/visual/regression.html?view=pdf-style&role=member');
  await expect(page.getByText(/Lo cambia solo il Titolare/)).toBeVisible();
  for (const radio of await page.getByRole('radio').all()) await expect(radio).toBeDisabled();
  await expect(page.getByLabel('Il tuo colore')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Salva aspetto' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Scarica un PDF di prova' })).toBeEnabled({ timeout: 20_000 });
});

test('a preview that cannot be drawn again never passes for the current choices', async ({ page }) => {
  await page.goto('/tests/visual/regression.html?view=pdf-style');
  const sheet = page.getByRole('img', { name: preview });
  const sample = page.getByRole('button', { name: 'Scarica un PDF di prova' });
  await expect(sheet).toBeVisible({ timeout: 20_000 });
  await expect(sample).toBeEnabled();
  // The generator writes every coordinate with toFixed: breaking it makes the next drawing fail.
  await page.evaluate(() => {
    const original = Number.prototype.toFixed;
    Number.prototype.toFixed = () => { throw new Error('fixture'); };
    (window as unknown as { __repair: () => void }).__repair = () => { Number.prototype.toFixed = original; };
  });
  await page.getByRole('radio', { name: 'Moderno' }).check();
  await expect(page.getByText('Anteprima non disponibile')).toBeVisible();
  await expect(sheet).toHaveCount(0);
  await expect(sample).toBeDisabled();
  await page.evaluate(() => (window as unknown as { __repair: () => void }).__repair());
  await page.getByRole('button', { name: 'Riprova' }).click();
  await expect(sheet).toBeVisible();
  await expect(sample).toBeEnabled();
});
