import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page, baseURL }) => {
  // Synthetic quotes only; no real authentication, email, translation or data API.
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
    if (url.origin === baseURL && !url.pathname.startsWith('/api/')) return route.continue();
    return route.abort();
  });
});

async function assertNoOverflow(page: Page) {
  expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) <= innerWidth + 1)).toBe(true);
  for (const row of await page.locator('.quote-work-toggle').all()) {
    expect(await row.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    expect((await row.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  }
}
const description = (page: Page, row: number) => page.getByRole('textbox', { name: `Descrizione lavorazione ${row}` });
const price = (page: Page, row: number) => page.getByRole('textbox', { name: `Prezzo (€) lavorazione ${row}` });
const qty = (page: Page, row: number) => page.getByRole('textbox', { name: `Quantità lavorazione ${row}` });
const UNIT_LABEL = { per_sqm: 'm²', fixed: 'Pezzi', per_hour: 'Ore' } as const;
// The unit is a SegmentedControl (radiogroup) since #43.
const unit = (page: Page, row: number) => ({
  selectOption: (value: keyof typeof UNIT_LABEL) => page.getByRole('radiogroup', { name: `Unità di addebito lavorazione ${row}` })
    .getByRole('radio', { name: UNIT_LABEL[value], exact: true }).click(),
});
const summary = (page: Page, row: number) => page.getByRole('button', { name: new RegExp(`^(Modifica|Comprimi) lavorazione ${row}:`) });

for (const type of ['generic', 'external'] as const) {
  for (const dark of [false, true]) {
    test(`${type} ${dark ? 'dark' : 'light'}: three compact work items, second edit, cancel and confirm deletion with focus`, async ({ page }, testInfo) => {
      // The desktop project covers both intermediate and full desktop widths.
      const widths = testInfo.project.name === 'desktop' ? [768, 1440] : [page.viewportSize()!.width];
      const names = ['Prima lavorazione', 'Rasatura e finitura con descrizione particolarmente lunga', 'Terza lavorazione'];
      for (const width of widths) {
        await page.setViewportSize({ width, height: width <= 390 ? 844 : 900 });
        await page.goto(`/tests/visual/quote.html?rows=empty&type=${type}`);
        if (dark) await page.getByRole('button', { name: 'Cambia tema' }).click();
        await page.getByRole('button', { name: 'Prosegui ai lavori' }).click();
        await expect(page.getByText('Nessuna lavorazione aggiunta.')).toBeVisible();
        const add = page.getByRole('button', { name: 'Aggiungi lavorazione' });
        for (let i = 1; i <= 3; i++) {
          await add.click();
          await expect(description(page, i)).toBeFocused();
          await description(page, i).fill(names[i - 1]);
          // «Dove» is behind «Altre opzioni»: description, quantity, unit and price stay in view.
          const where = page.getByRole('textbox', { name: `Dove lavorazione ${i}` });
          await expect(where).toBeHidden();
          if (type === 'generic') {
            await page.locator('.quote-work-item').nth(i - 1).getByText('Altre opzioni').click();
            await where.fill(i === 2 ? 'Scala interna' : 'Parete');
          }
          await unit(page, i).selectOption('fixed');
          await price(page, i).fill(String(i * 10));
          await qty(page, i).fill('2');
          await expect(summary(page, i)).toContainText(`${i * 20},00 €`);
          await expect(summary(page, i)).toHaveAttribute('aria-expanded', 'true');
          if (i > 1) await expect(summary(page, i - 1)).toHaveAttribute('aria-expanded', 'false');
        }

        // All three summaries fit within a compact list and actual numeric amounts are visible.
        await page.getByRole('button', { name: 'Chiudi dettagli' }).click();
        await expect(summary(page, 3)).toBeFocused();
        await expect(page.locator('.quote-work-details:visible')).toHaveCount(0);
        await expect(summary(page, 3)).toContainText('60,00 €');
        await expect(page.locator('.quote-total strong')).toHaveText('120,00 €');
        for (let i = 1; i <= 3; i++) await expect(summary(page, i)).toBeVisible();
        const list = await page.locator('.quote-work-list').boundingBox();
        expect(list?.height).toBeLessThan(325);
        await assertNoOverflow(page);
        const columns = page.locator('.quote-work-columns');
        if (width <= 390) await expect(columns).not.toBeVisible();
        else {
          await expect(columns).toBeVisible();
          const edges = await page.locator('.quote-work-total').evaluateAll(nodes =>
            nodes.map(node => node.getBoundingClientRect().right));
          expect(Math.max(...edges) - Math.min(...edges)).toBeLessThan(1);
        }
        await page.locator('.quote-work-panel').screenshot({ path: testInfo.outputPath(`rows-${width}-${dark ? 'dark' : 'light'}-compact.png`) });

        // Keyboard activates the disclosure and then enters its controls.
        await summary(page, 2).focus();
        await page.keyboard.press('Enter');
        await expect(summary(page, 2)).toBeFocused();
        await expect(summary(page, 2)).toHaveAttribute('aria-expanded', 'true');
        await page.keyboard.press('Tab');
        await expect(description(page, 2)).toBeFocused();
        await unit(page, 2).selectOption('per_sqm');
        if (type === 'external') {
          // #43: a priced row asks before its quantity becomes the external surface.
          const change = page.getByRole('alertdialog', { name: /^Cambiare unità/ });
          await expect(change).toContainText('10 m²');
          await change.getByRole('button', { name: 'Cambia unità' }).click();
          await expect(change).not.toBeVisible();
        }
        await price(page, 2).fill('12,50');
        await qty(page, 2).fill('3');
        await expect(qty(page, 2)).toBeFocused();
        await expect(summary(page, 2)).toContainText('37,50 €');
        await expect(page.locator('.quote-total strong')).toHaveText('117,50 €');
        await assertNoOverflow(page);
        await page.locator('.quote-work-panel').screenshot({ path: testInfo.outputPath(`rows-${width}-${dark ? 'dark' : 'light'}-edit.png`) });
        await page.getByRole('button', { name: 'Chiudi dettagli' }).click();
        await expect(summary(page, 2)).toBeFocused();
        await summary(page, 3).click();
        const remove = page.getByRole('button', { name: 'Elimina Terza lavorazione, lavorazione 3' });
        await remove.click();
        const confirmation = page.getByRole('dialog', { name: 'Eliminare la lavorazione?' });
        await expect(confirmation).toBeVisible();
        await expect(confirmation.getByRole('button', { name: 'Annulla' })).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(confirmation.getByRole('button', { name: 'Elimina' })).toBeFocused();
        await page.keyboard.press('Shift+Tab');
        await expect(confirmation.getByRole('button', { name: 'Annulla' })).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(confirmation).not.toBeVisible();
        await expect(remove).toBeFocused();
        await expect(summary(page, 3)).toContainText('60,00 €');
        await expect(page.locator('.quote-total strong')).toHaveText('117,50 €');

        await remove.click();
        await confirmation.getByRole('button', { name: 'Annulla' }).click();
        await expect(remove).toBeFocused();
        await expect(summary(page, 3)).toBeVisible();
        await remove.click();
        await confirmation.getByRole('button', { name: 'Elimina' }).click();
        await expect(summary(page, 3)).toHaveCount(0);
        await expect(summary(page, 2)).toBeFocused();
        await expect(page.locator('.quote-total strong')).toHaveText('57,50 €');
        const saved = page.getByTestId('stored-work');
        await expect(saved).toContainText('"price":12.5');
        await expect(saved).toContainText('"qty":3');
        expect(JSON.parse((await saved.textContent())!)).toHaveLength(2);
      }
    });
  }
}
