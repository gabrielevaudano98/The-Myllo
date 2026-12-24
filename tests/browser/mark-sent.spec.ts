import { expect, test } from '@playwright/test';

// #52 and #64: a quote delivered outside Myllo is marked by hand, then the reminder takes any date.
test('«Segna come inviato» chiede conferma e poi propone il richiamo con data libera', async ({ page }) => {
  await page.goto('/tests/visual/mount.html?commerce=1');
  await page.getByRole('button', { name: /^Bozza/ }).click();
  await expect(page.getByRole('menuitem', { name: 'Ricordami di richiamare' })).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Segna come inviato' }).click();
  const ask = page.getByRole('alertdialog', { name: 'L’hai già mandato al cliente?' });
  await expect(ask).toContainText('Al cliente non parte nulla.');
  await ask.getByRole('button', { name: 'Annulla' }).click();
  await expect(page.getByRole('button', { name: /^Bozza/ })).toBeVisible();

  await page.getByRole('button', { name: /^Bozza/ }).click();
  await page.getByRole('menuitem', { name: 'Segna come inviato' }).click();
  await ask.getByRole('button', { name: 'Sì, segna come inviato' }).click();
  await expect(page.getByRole('button', { name: /^Inviato/ })).toBeAttached();

  const reminder = page.getByRole('dialog', { name: 'Quando lo richiami?' });
  await expect(reminder.getByRole('button', { name: 'Salva richiamo' })).toBeDisabled();
  await reminder.getByLabel('Oppure scegli la data').fill('2099-05-20');
  await reminder.getByRole('button', { name: 'Salva richiamo' }).click();
  await expect(page.getByText('Promemoria salvato')).toBeVisible();

  // The same reminder stays one tap away, and there is nothing left to mark.
  await page.getByRole('button', { name: /^Inviato/ }).click();
  await expect(page.getByRole('menuitem', { name: 'Segna come inviato' })).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Ricordami di richiamare' }).click();
  await expect(reminder).toBeVisible();
});

test('«Cambia aspetto» nell’anteprima PDF c’è solo per chi può cambiarlo', async ({ page }) => {
  for (const owner of [true, false]) {
    await page.goto(`/tests/visual/mount.html?commerce=1${owner ? '&owner=1' : ''}`);
    await page.getByRole('button', { name: 'Altre azioni', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Anteprima PDF' }).click();
    const preview = page.getByRole('dialog', { name: 'Anteprima preventivo' });
    await expect(preview.getByRole('button', { name: 'Scarica PDF' })).toBeEnabled({ timeout: 30_000 });
    const look = preview.getByRole('button', { name: 'Cambia aspetto' });
    await expect(look).toHaveCount(owner ? 1 : 0);
    if (owner) { await look.click(); await expect(page).toHaveURL(/#\/impostazioni\/aspetto-pdf$/); }
  }
});
