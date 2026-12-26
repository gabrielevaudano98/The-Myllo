import { expect, test } from '@playwright/test';

const demo = '/tests/visual/client-archive.html?demo&sheet=d1';

test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return (['blob:', 'data:'].includes(url.protocol) || url.hostname === '127.0.0.1') ? route.continue() : route.abort();
  });
});

test('notes: nearest deadline first, ticking moves to «Fatte», editing, deleting with undo', async ({ page }) => {
  await page.goto(demo);
  const notes = page.getByRole('region', { name: 'Note' });
  const todo = notes.getByRole('list', { name: 'Note da fare' }).getByRole('listitem');
  await expect(todo).toHaveCount(3);
  await expect(todo.nth(0)).toContainText('Scaduta da 2 giorni');
  await expect(todo.nth(1)).toContainText('Entro domani');
  for (const target of [notes.locator('.client-note__check').first(), todo.nth(0).getByRole('button')]) expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await notes.getByRole('checkbox', { name: /Misurare il soffitto/ }).click();
  await expect(todo).toHaveCount(2);
  await notes.getByRole('button', { name: 'Fatte (2)' }).click();
  await expect(notes.getByRole('checkbox', { name: /Misurare il soffitto/ })).toBeChecked();
  // Change text and deadline.
  await todo.filter({ hasText: 'campioni' }).getByRole('button').click();
  const dialog = page.getByRole('dialog', { name: 'Modifica nota' });
  await expect(dialog.getByRole('textbox', { name: 'Nota' })).toBeFocused();
  await dialog.getByRole('textbox', { name: 'Nota' }).fill('');
  await dialog.getByRole('button', { name: 'Salva nota' }).click();
  await expect(dialog.getByText('Scrivi la nota.')).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Nota' }).fill('Portare tre campioni');
  await dialog.getByRole('button', { name: 'Oggi' }).click();
  await dialog.getByRole('button', { name: 'Salva nota' }).click();
  await expect(todo.first()).toContainText('Portare tre campioni');
  await expect(todo.first()).toContainText('Entro oggi');
  // Delete, then take it back.
  await todo.first().getByRole('button').click();
  await page.getByRole('dialog', { name: 'Modifica nota' }).getByRole('button', { name: 'Elimina' }).click();
  await expect(todo).toHaveCount(1);
  await expect(notes.getByRole('button', { name: 'Aggiungi nota' })).toBeFocused();
  await notes.getByRole('button', { name: 'Annulla' }).click();
  await expect(todo).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});

test('a note is kept on the device without a connection; without the server table nothing is shown', async ({ page }) => {
  await page.goto('/tests/visual/mount.html?view=client');
  await expect(page.getByRole('region', { name: 'Dati del cliente' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Note' })).toHaveCount(0);
  await page.goto('/tests/visual/mount.html?view=client&notes=1');
  const notes = page.getByRole('region', { name: 'Note' });
  await notes.getByRole('button', { name: 'Aggiungi nota' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nuova nota' });
  await dialog.getByRole('textbox', { name: 'Nota' }).fill('Citofono rotto, chiamare al telefono');
  await dialog.getByRole('button', { name: 'Domani' }).click();
  await dialog.getByRole('button', { name: 'Salva nota' }).click();
  await expect(notes.getByRole('listitem')).toContainText('Citofono rotto');
  await page.reload();
  await expect(notes.getByRole('listitem')).toContainText('Entro domani');
});
