import { expect, test, type Page } from '@playwright/test';

// Synthetic fixture only (tests/visual/regression.tsx). No real data, no network, frozen clock.
const FROZEN = new Date('2026-12-18T10:00:00Z');
// Georgia is a system font: CI and local machines fall back to different serifs. Alias it (and any
// monospace text) to the bundled Work Sans so pixels depend only on the repository, not the host.
const fonts = '@font-face{font-family:Georgia;src:url("/assets/fonts/WorkSans-Variable.woff2") format("woff2");font-weight:100 900}';
const css = fonts + '*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important;caret-color:transparent!important}';

test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return ['blob:', 'data:'].includes(url.protocol) || url.hostname === '127.0.0.1' ? route.continue() : route.abort();
  });
  await page.clock.setFixedTime(FROZEN);
});

async function open(page: Page, query: string) {
  await page.goto(`/tests/visual/regression.html?${query}`);
  await page.addStyleTag({ content: css });
  await page.evaluate(() => document.fonts.ready.then(() => Promise.all([document.fonts.load('16px "Work Sans"'), document.fonts.load('16px Georgia')])));
}

const cases: { name: string; query: string; prepare?: (page: Page) => Promise<void> }[] = [
  { name: 'login-light', query: 'view=login' },
  { name: 'login-error-dark', query: 'view=login&theme=dark&error=access_denied' },
  { name: 'archive-light', query: 'view=archive' },
  { name: 'archive-long-text-dark', query: 'view=archive&theme=dark&long' },
  { name: 'room-form-light', query: 'view=room' },
  { name: 'room-form-error-dark', query: 'view=room&theme=dark', prepare: async page => {
    await page.getByRole('button', { name: 'Prosegui' }).click();
    await expect(page.locator('#measure-error-manualWalls')).toBeVisible();
  } },
  { name: 'quote-editor-light', query: 'view=quote' },
  { name: 'quote-editor-long-text-dark', query: 'view=quote&theme=dark&long' },
  { name: 'dialog-error-long-dark', query: 'view=dialog&theme=dark&long&error' },
  { name: 'settings-dark', query: 'view=settings&theme=dark' },
];

for (const item of cases) {
  test(item.name, async ({ page }) => {
    await open(page, item.query);
    await item.prepare?.(page);
    await expect(page).toHaveScreenshot(`${item.name}.png`, { fullPage: true });
  });
}
