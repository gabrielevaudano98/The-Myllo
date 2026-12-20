import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// One accessible dialog primitive for every modal (#51): focus trap, Esc, focus return,
// close name, theme, and axe in light and dark. Synthetic fixtures only.
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const local = '/tests/visual/dialogs.html';
const pdf = '/tests/visual/pdf.html';

interface Case { name: string; url: string; opener: string; title: RegExp | string; role?: 'dialog' | 'alertdialog'; closeName?: string; escLog?: string }
const cases: Case[] = [
  { name: 'eliminazione', url: local, opener: 'Apri eliminazione', title: 'Eliminare “Cucina”?', role: 'alertdialog', escLog: 'cancel' },
  { name: 'modulo non confermato', url: local, opener: 'Apri modulo', title: 'Modifiche al modulo non confermate', role: 'alertdialog', escLog: 'continue' },
  { name: 'copia leggera', url: local, opener: 'Apri copia leggera', title: 'Copia leggera per email', closeName: 'Chiudi', escLog: 'cancel' },
  { name: 'nuovo preventivo', url: local, opener: 'Apri nuovo preventivo', title: /Nuovo preventivo/, closeName: 'Chiudi', escLog: 'close' },
  { name: 'lingua PDF', url: pdf, opener: 'Apri opzioni PDF', title: /.+/, closeName: 'Chiudi' },
  { name: 'anteprima PDF', url: pdf, opener: 'Apri anteprima PDF', title: 'Anteprima preventivo', closeName: 'Chiudi anteprima' },
];

async function open(page: Page, c: Case, theme: 'light' | 'dark') {
  await page.goto(c.url);
  await page.locator('#root > *').first().waitFor();
  if (theme === 'dark') await page.evaluate(() => document.documentElement.classList.add('dark'));
  const opener = page.getByRole('button', { name: c.opener });
  await opener.focus();
  await opener.click();
  const dialog = page.getByRole(c.role ?? 'dialog').first();
  await expect(dialog).toBeVisible();
  return { opener, dialog };
}

for (const c of cases) {
  test.describe(c.name, () => {
    test('semantics, focus trap, Esc and focus return', async ({ page }) => {
      const { opener, dialog } = await open(page, c, 'light');
      await expect(dialog).toHaveAttribute('aria-modal', 'true');
      await expect(dialog).toHaveAccessibleName(c.title);
      expect(await dialog.evaluate(node => node.contains(document.activeElement))).toBe(true);
      for (let i = 0; i < 12; i++) {
        await page.keyboard.press('Tab');
        expect(await dialog.evaluate(node => node.contains(document.activeElement))).toBe(true);
      }
      for (let i = 0; i < 12; i++) {
        await page.keyboard.press('Shift+Tab');
        expect(await dialog.evaluate(node => node.contains(document.activeElement))).toBe(true);
      }
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(opener).toBeFocused();
      if (c.escLog) await expect(page.getByTestId('log')).toHaveText(c.escLog);
    });

    if (c.closeName) test('close control has an accessible name and returns focus', async ({ page }) => {
      const { opener, dialog } = await open(page, c, 'light');
      const close = dialog.getByRole('button', { name: c.closeName!, exact: true });
      await expect(close).toBeVisible();
      await close.click();
      await expect(dialog).toBeHidden();
      await expect(opener).toBeFocused();
    });

    for (const theme of ['light', 'dark'] as const) test(`axe and theme (${theme})`, async ({ page }) => {
      const { dialog } = await open(page, c, theme);
      await page.waitForTimeout(400);
      const colors = await dialog.evaluate(node => { const s = getComputedStyle(node); return [s.backgroundColor, s.color]; });
      const [bg] = colors.map(value => value.match(/\d+/g)!.slice(0, 3).map(Number));
      const luminance = bg.reduce((a, b) => a + b, 0) / 3;
      if (theme === 'dark') expect(luminance).toBeLessThan(80); else expect(luminance).toBeGreaterThan(200);
      const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
      expect(violations, violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`).join('\n')).toEqual([]);
    });

    test('the primary action stays reachable at 200% text and short viewports', async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 380 }); // ~ virtual keyboard open / 200% zoom
      await page.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '200%'; }); });
      const { dialog } = await open(page, c, 'light');
      const box = await dialog.boundingBox();
      expect(box!.height).toBeLessThanOrEqual(381);
      const footer = dialog.locator('.ui-dialog__footer');
      if (await footer.count()) {
        const last = footer.getByRole('button').last();
        await last.scrollIntoViewIfNeeded();
        const b = await last.boundingBox();
        expect(b!.y).toBeGreaterThanOrEqual(0);
        expect(b!.y + b!.height).toBeLessThanOrEqual(380 + 1);
      }
    });
  });
}

test('a pending action blocks Esc and the close button', async ({ page }) => {
  await page.goto(`${local}?busy`);
  await page.getByRole('button', { name: 'Apri copia leggera' }).click();
  const dialog = page.getByRole('dialog', { name: 'Copia leggera per email' });
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Chiudi', exact: true })).toBeDisabled();
  await expect(page.getByTestId('log')).toHaveText('');
});
