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
  { name: 'quote-archive-light', query: 'view=quotes' },
  { name: 'client-sheet-light', query: 'view=client' },
  { name: 'client-sheet-long-text-dark', query: 'view=client&theme=dark&long' },
  { name: 'room-form-light', query: 'view=room' },
  // Single-page room form since #43: saving without measures shows the field errors.
  { name: 'room-form-error-dark', query: 'view=room&theme=dark', prepare: async page => {
    await page.getByRole('button', { name: 'Salva stanza' }).click();
    await expect(page.getByText(/^Controlla l/)).toBeVisible();
  } },
  { name: 'quote-editor-light', query: 'view=quote' },
  { name: 'quote-editor-long-text-dark', query: 'view=quote&theme=dark&long' },
  // One new-quote dialog (#39/#42): a new client with a long name, then a failed creation.
  { name: 'dialog-error-long-dark', query: 'view=dialog&theme=dark&long&error', prepare: async page => {
    const dialog = page.getByRole('dialog', { name: 'Nuovo preventivo' });
    await dialog.getByRole('combobox', { name: /cerca fra i tuoi clienti/i }).fill('Maria Giulia Rossi-Bianchi Esempio Sintetico di Castelnuovo');
    await dialog.getByRole('option', { name: /come nuovo cliente/ }).click();
    await dialog.getByRole('textbox', { name: 'Titolo del preventivo' }).fill('Restauro completo di pareti, soffitti e serramenti');
    await dialog.getByRole('button', { name: 'Crea preventivo' }).click();
    await expect(dialog.getByText(/Non riesco a creare il preventivo/)).toBeInViewport({ ratio: 1 });
  } },
  { name: 'dialog-light', query: 'view=dialog' },
  { name: 'settings-dark', query: 'view=settings&theme=dark' },
  { name: 'settings-light', query: 'view=settings' },
  { name: 'settings-company-light', query: 'view=settings&page=azienda' },
];

for (const item of cases) {
  test(item.name, async ({ page }) => {
    await open(page, item.query);
    await item.prepare?.(page);
    await expect(page).toHaveScreenshot(`${item.name}.png`, { fullPage: true });
  });
}
