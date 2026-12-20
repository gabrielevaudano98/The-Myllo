import { expect, test, type Page } from '@playwright/test';

// Runs against the synthetic visual fixture (tests/visual/fixture.tsx), which mirrors the App's
// client form wiring: duplicate hints from the archive and focus return to the opening control.
const fixture = '/tests/visual/';
const nameInput = (page: Page) => page.getByRole('textbox', { name: /Nome e cognome/ });

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
    if (url.origin === baseURL && !url.pathname.startsWith('/api/')) return route.continue();
    return route.abort();
  });
});

test('a duplicate name shows the non-blocking hint in the real archive flow', async ({ page }) => {
  await page.goto(fixture);
  await page.getByRole('button', { name: 'Nuovo cliente' }).click();
  await expect(nameInput(page)).toBeFocused();
  await nameInput(page).fill('Maria Rossi');
  await expect(page.getByText('Possibile duplicato.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Salva cliente' })).toBeEnabled();
});

test('no duplicate hint for a unique name', async ({ page }) => {
  await page.goto(fixture);
  await page.getByRole('button', { name: 'Nuovo cliente' }).click();
  await nameInput(page).fill('Cliente Inedito');
  await expect(page.getByText('Possibile duplicato.')).not.toBeVisible();
});

test('cancelling the new client form returns focus to the page heading when the opener is gone', async ({ page }) => {
  await page.goto(fixture);
  await page.getByRole('button', { name: 'Nuovo cliente' }).click();
  await nameInput(page).fill('Bozza da scartare');
  await page.getByRole('button', { name: 'Annulla', exact: true }).click();
  await page.getByRole('alertdialog', { name: 'Uscire senza salvare?' }).getByRole('button', { name: 'Esci senza salvare' }).click();
  await expect(page.getByRole('heading', { name: 'Maria Rossi', level: 1 })).toBeFocused();
});

test('closing the edit form returns focus to the edit button', async ({ page }) => {
  await page.goto(fixture);
  await page.getByRole('button', { name: 'Cliente', exact: true }).click();
  const edit = page.getByRole('button', { name: 'Modifica contatti' });
  await edit.click();
  await expect(nameInput(page)).toBeVisible();
  await nameInput(page).fill('Maria Rossi Modificata');
  await page.getByRole('button', { name: 'Annulla', exact: true }).click();
  await page.getByRole('alertdialog', { name: 'Uscire senza salvare?' }).getByRole('button', { name: 'Esci senza salvare' }).click();
  await expect(edit).toBeFocused();
});
