import { expect, test, type Locator } from '@playwright/test';

/** Names and subjects stay on one line and end with «…» (src/styles/one-line.css). */
const lines = (target: Locator) => target.evaluate(node => {
  const range = document.createRange();
  range.selectNodeContents(node);
  return new Set([...range.getClientRects()].map(rect => Math.round(rect.top))).size;
});
const isCut = (target: Locator) => target.evaluate(node => node.scrollWidth > node.clientWidth && getComputedStyle(node).textOverflow === 'ellipsis');

test('long subjects in the quote list stay on one line', async ({ page }) => {
  await page.goto('/tests/visual/client-archive.html?view=quotes');
  const row = page.locator('[data-quote-id]').filter({ hasText: 'Ristrutturazione uffici piano terra' });
  const title = row.locator('.arch-table__title button, .arch-row__title');
  expect(await lines(title)).toBe(1);
  expect(await isCut(title)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('the title of a quote stays on one line, with the full text in the page', async ({ page }) => {
  await page.goto('/tests/visual/regression.html?view=quote&long');
  const title = page.getByRole('heading', { level: 1 });
  await expect(title).toHaveText(/con scala condominiale$/);
  expect(await lines(title)).toBe(1);
  expect(await isCut(title)).toBe(true);
});
