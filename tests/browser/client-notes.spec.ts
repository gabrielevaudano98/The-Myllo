import { expect, test, type Page } from '@playwright/test';

const demo = '/tests/visual/client-archive.html?demo&sheet=d1';
const area = (page: Page) => page.getByRole('region', { name: 'Note' });
const lines = (page: Page) => area(page).locator('.note-line').evaluateAll(nodes => nodes.map(node => `${(node as HTMLElement).dataset.kind}:${node.querySelector('textarea')!.value}`));

test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return (['blob:', 'data:'].includes(url.protocol) || url.hostname === '127.0.0.1') ? route.continue() : route.abort();
  });
});

test('one free page: text, titles, lists and tasks written with the keyboard alone', async ({ page }) => {
  await page.goto(demo + '&notes=empty');
  const field = area(page).getByRole('textbox');
  await expect(field).toHaveCount(1);
  await expect(field).toHaveAttribute('placeholder', /Scrivi qui/);
  await field.click();
  await page.keyboard.type('Vive con la figlia, preferisce il pomeriggio');
  await page.keyboard.press('Enter');
  await page.keyboard.type('# Colori');
  await page.keyboard.press('Enter');
  await page.keyboard.type('- bianco');
  await page.keyboard.press('Enter');
  await page.keyboard.type('grigio');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter'); // an empty item ends the list
  await page.keyboard.type('[] Portare i campioni');
  expect(await lines(page)).toEqual(['text:Vive con la figlia, preferisce il pomeriggio', 'heading:Colori', 'bullet:bianco', 'bullet:grigio', 'task:Portare i campioni']);
  await expect(area(page)).toContainText('1 attività da fare');
  // Backspace at the start: first plain text again, then joined to the line above.
  await page.keyboard.press('Home');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.keyboard.type(' ');
  expect((await lines(page)).slice(3)).toEqual(['bullet:grigio Portare i campioni']);
  // Enter in the middle splits, the arrows go from line to line.
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Home');
  await page.keyboard.type('molto ');
  await page.keyboard.press('Enter');
  expect((await lines(page)).slice(2, 4)).toEqual(['bullet:molto ', 'bullet:bianco']);
  await page.keyboard.press('Alt+ArrowUp');
  expect((await lines(page)).slice(2, 4)).toEqual(['bullet:bianco', 'bullet:molto ']);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});

test('the buttons change the line in use or add one; tasks get ticks and deadlines', async ({ page }) => {
  await page.goto(demo);
  const notes = area(page);
  const tools = notes.getByRole('group', { name: 'Aggiungi o cambia riga' });
  for (const target of [tools.getByRole('button', { name: 'Attività' }), notes.locator('.note-line__check').first(), notes.locator('.note-line__due').first(), notes.locator('.note-line__add-due').first()]) {
    expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await expect(notes).toContainText('3 attività da fare');
  await expect(notes).toContainText('Scaduta da 2 giorni');
  await tools.getByRole('button', { name: 'Attività' }).click();
  await expect(notes.getByRole('textbox').last()).toBeFocused();
  await page.keyboard.type('Comprare il nastro');
  await expect(notes).toContainText('4 attività da fare');
  await notes.getByRole('button', { name: 'Aggiungi scadenza: Comprare il nastro' }).click();
  const dialog = page.getByRole('dialog', { name: 'Scadenza' });
  await dialog.getByRole('button', { name: 'Oggi' }).click();
  await dialog.getByRole('button', { name: 'Salva' }).click();
  await expect(notes.locator('.note-line').last()).toContainText('Entro oggi');
  await notes.getByRole('checkbox', { name: 'Fatta: Comprare il nastro' }).click();
  await expect(notes).toContainText('3 attività da fare');
  await expect(notes.locator('.note-line').last()).not.toContainText('Entro oggi');
  // The line in use changes kind and keeps its text.
  await notes.getByRole('textbox', { name: 'Elenco' }).first().click();
  await tools.getByRole('button', { name: 'Titolo' }).click();
  await expect(tools.getByRole('button', { name: 'Titolo' })).toHaveAttribute('aria-pressed', 'true');
  expect((await lines(page))[2]).toBe('heading:Salotto bianco caldo, camera grigio perla');
  // Delete, then take it back in the same place.
  await tools.getByRole('button', { name: 'Altre azioni sulla riga' }).click();
  await page.getByRole('menuitem', { name: 'Elimina riga' }).click();
  await expect(notes.getByText('Riga eliminata.')).toBeVisible();
  expect((await lines(page))[2]).toMatch(/^bullet:Il gatto/);
  await notes.getByRole('button', { name: 'Annulla' }).click();
  expect((await lines(page))[2]).toBe('heading:Salotto bianco caldo, camera grigio perla');
  await expect(notes.getByText('Salvato')).toBeVisible();
});

test('several lines pasted become several lines of the page', async ({ page }) => {
  await page.goto(demo + '&notes=empty');
  await area(page).getByRole('textbox').click();
  await page.evaluate(() => document.execCommand('insertText', false, 'Cucina\n- lavabile\n- [x] foto fatte'));
  expect(await lines(page)).toEqual(['text:Cucina', 'bullet:lavabile', 'task:foto fatte']);
  await expect(area(page).getByRole('checkbox')).toBeChecked();
});

test('the page is saved on the device while writing; without the server table nothing is shown', async ({ page }) => {
  await page.goto('/tests/visual/mount.html?view=client');
  await expect(page.getByRole('region', { name: 'Dati del cliente' })).toBeVisible();
  await expect(area(page)).toHaveCount(0);
  await page.goto('/tests/visual/mount.html?view=client&notes=1');
  await area(page).getByRole('textbox').click();
  await page.keyboard.type('Citofono rotto');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('[] Chiamare al telefono');
  await expect(area(page).getByText('Salvato')).toBeVisible();
  await page.reload();
  await expect(area(page).locator('.note-line')).toHaveCount(3);
  expect(await lines(page)).toEqual(['text:Citofono rotto', 'text:', 'task:Chiamare al telefono']);
  // Leaving the client right after the last key loses nothing.
  await area(page).getByRole('textbox').first().click();
  await page.keyboard.press('End');
  await page.keyboard.type(', bussare');
  await page.getByRole('heading', { level: 1 }).click();
  await expect(area(page).getByText('Salvato')).toBeVisible();
  await page.reload();
  await expect(area(page).getByRole('textbox').first()).toHaveValue('Citofono rotto, bussare');
});
