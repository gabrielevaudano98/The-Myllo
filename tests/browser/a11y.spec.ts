import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// WCAG 2.2 AA audit (#51): axe over every fixture page, light and dark, at the 3 project viewports.
// Run: npx playwright test tests/browser/a11y.spec.ts   (see docs/DESIGN-SYSTEM.md, "Accessibilità").
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

// Optional third item: the accessible name of a button to press first, to audit an open dialog.
const pages: Array<[string, string, string?]> = [
  ['home', '/tests/visual/home.html'],
  ['home-empty', '/tests/visual/home.html?state=empty'],
  ['quote', '/tests/visual/quote.html'],
  ['quote-external', '/tests/visual/quote.html?rows=empty&type=external'],
  ['quote-generic', '/tests/visual/quote.html?rows=empty&type=generic'],
  ['quote-subject-empty', '/tests/visual/quote.html?subject=empty'],
  ['quote-rooms', '/tests/visual/quote.html?rooms=1'],
  ['quote-modules', '/tests/visual/quote.html?modules=1'],
  ['quote-new', '/tests/visual/quote.html?newquote=1'],
  ['quote-discount', '/tests/visual/quote.html?discount=100'],
  ['regression-login', '/tests/visual/regression.html?view=login'],
  ['regression-archive', '/tests/visual/regression.html?view=archive'],
  ['regression-quotes', '/tests/visual/regression.html?view=quotes'],
  ['regression-room', '/tests/visual/regression.html?view=room'],
  ['regression-quote', '/tests/visual/regression.html?view=quote'],
  ['regression-dialog', '/tests/visual/regression.html?view=dialog'],
  ['regression-settings', '/tests/visual/regression.html?view=settings'],
  ['regression-settings-azienda', '/tests/visual/regression.html?view=settings&page=azienda'],
  ['regression-settings-condizioni', '/tests/visual/regression.html?view=settings&page=condizioni'],
  ['regression-settings-pdf', '/tests/visual/regression.html?view=settings&page=pdf'],
  ['regression-settings-email', '/tests/visual/regression.html?view=settings&page=email'],
  ['regression-settings-account', '/tests/visual/regression.html?view=settings&page=account'],
  ['regression-settings-app', '/tests/visual/regression.html?view=settings&page=app'],
  ['regression-settings-member', '/tests/visual/regression.html?view=settings&page=azienda&role=member'],
  ['collaborators', '/tests/visual/collaborators.html?state=solo'],
  ['client-archive', '/tests/visual/client-archive.html'],
  ['client-archive-quotes', '/tests/visual/client-archive.html?view=quotes'],
  ['client-archive-empty', '/tests/visual/client-archive.html?view=empty'],
  ['client-archive-crm', '/tests/visual/client-archive.html?crm'],
  ['client-archive-quotes-crm', '/tests/visual/client-archive.html?crm&view=quotes'],
  ['client-sheet-crm', '/tests/visual/client-archive.html?crm&sheet=a'],
  ['customer-form', '/tests/visual/customer-form.html'],
  ['ui-primitives', '/tests/visual/ui-primitives.html'],
  ['error-boundary', '/tests/visual/error-boundary.html'],
  ['chunk-recovery', '/tests/visual/chunk-recovery.html'],
  // offline-recovery.html mounts the real app and needs the routed synthetic session of its own spec: not audited here.
  ['pdf', '/tests/visual/pdf.html'],
  ['pdf-options', '/tests/visual/pdf.html', 'Apri opzioni PDF'],
  ['pdf-preview', '/tests/visual/pdf.html', 'Apri anteprima PDF'],
];

for (const [name, url, open] of pages) {
  for (const theme of ['light', 'dark'] as const) {
    test(`axe: ${name} (${theme})`, async ({ page }) => {
      await page.goto(url);
      await page.locator('#root > *').first().waitFor();
      if (theme === 'dark') await page.evaluate(() => document.documentElement.classList.add('dark'));
      if (open) {
        await page.getByRole('button', { name: open }).click();
        await page.getByRole('dialog').first().waitFor();
      }
      await page.waitForTimeout(400); // let transitions settle so contrast is measured on final colours
      const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
      const report = violations.map(v =>
        `${v.id} [${v.impact}] ${v.help}\n` + v.nodes.map(n => `   ${n.target.join(' ')}  ${(n.any[0]?.message ?? n.failureSummary ?? '').split('\n')[0]}`).join('\n')).join('\n');
      expect(violations, report).toEqual([]);
    });
  }
}
