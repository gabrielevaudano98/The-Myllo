import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

// #52 and #64: a quote delivered outside Myllo is marked by hand, then the reminder takes any date.
test('«Segna come inviato» chiede conferma e poi propone il richiamo con data libera', async ({ page }) => {
  await page.goto('/tests/visual/mount.html?commerce=1');
  await page.getByRole('button', { name: /^Bozza/ }).click();
  await expect(page.getByRole('menuitemradio')).toHaveText(['Bozza', 'Inviato', 'Accettato', 'Rifiutato']);
  await expect(page.getByRole('menuitemradio', { name: 'Bozza' })).toBeChecked();
  await page.getByRole('menuitemradio', { name: 'Inviato' }).click();
  const ask = page.getByRole('alertdialog', { name: 'L’hai già mandato al cliente?' });
  await expect(ask).toContainText('Al cliente non parte nulla.');
  await ask.getByRole('button', { name: 'Annulla' }).click();
  await expect(page.getByRole('button', { name: /^Bozza/ })).toBeVisible();

  await page.getByRole('button', { name: /^Bozza/ }).click();
  await page.getByRole('menuitemradio', { name: 'Inviato' }).click();
  await ask.getByRole('button', { name: 'Sì, segna come inviato' }).click();
  await expect(page.getByRole('button', { name: /^Inviato/ })).toBeAttached();

  const reminder = page.getByRole('dialog', { name: 'Quando lo richiami?' });
  await expect(reminder.getByRole('button', { name: 'Salva richiamo' })).toBeDisabled();
  await reminder.getByLabel('Oppure scegli la data').fill('2099-05-20');
  await reminder.getByRole('button', { name: 'Salva richiamo' }).click();
  await expect(page.getByText('Promemoria salvato')).toBeVisible();

  // The same reminder stays one tap away, in the menu of the other actions.
  await page.getByRole('button', { name: 'Altre azioni', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'Ho già inviato le modifiche' })).toHaveCount(0);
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

// #56: the version keeps the very file the user handed over, and never one printed before a change.
const keptPdfs = (page: import('@playwright/test').Page) => page.evaluate(async () => {
  const queue = await import(/* @vite-ignore */ '/src/services/attachments/queue.ts' as string);
  const records = (await queue.listAttachmentUploads('fixture-user')).filter((item: { kind: string }) => item.kind === 'revision_pdf');
  return await Promise.all(records.map(async (item: { blobRef: string }) => ((await queue.readUploadData(item, 'fixture-user')) as string).split(',')[1])) as string[];
});
const markSent = async (page: import('@playwright/test').Page) => {
  await page.getByRole('button', { name: /^Bozza/ }).click();
  await page.getByRole('menuitemradio', { name: 'Inviato' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Sì, segna come inviato' }).click();
  await expect(page.getByText('Segnato come inviato')).toBeVisible();
};

test('«Segna come inviato» conserva proprio il PDF scaricato', async ({ page }) => {
  await page.goto('/tests/visual/mount.html?commerce=1');
  await page.getByRole('button', { name: 'Altre azioni', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Anteprima PDF' }).click();
  const preview = page.getByRole('dialog', { name: 'Anteprima preventivo' });
  const button = preview.getByRole('button', { name: 'Scarica PDF' });
  await expect(button).toBeEnabled({ timeout: 30_000 });
  const saving = page.waitForEvent('download');
  await button.click();
  const file = await readFile(await (await saving).path());
  await preview.getByRole('button', { name: 'Chiudi anteprima' }).click();
  await markSent(page);
  const kept = await keptPdfs(page);
  expect(kept).toHaveLength(1);
  expect(Buffer.from(kept[0], 'base64').equals(file)).toBe(true);
});

test('un PDF scaricato prima di una modifica non viene conservato con la versione nuova', async ({ page }) => {
  await page.goto('/tests/visual/mount.html?commerce=1');
  await page.getByRole('button', { name: 'Altre azioni', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Anteprima PDF' }).click();
  const preview = page.getByRole('dialog', { name: 'Anteprima preventivo' });
  const button = preview.getByRole('button', { name: 'Scarica PDF' });
  await expect(button).toBeEnabled({ timeout: 30_000 });
  const saving = page.waitForEvent('download');
  await button.click();
  await saving;
  await preview.getByRole('button', { name: 'Chiudi anteprima' }).click();
  await page.getByRole('button', { name: /Documento/ }).first().click();
  await page.getByRole('textbox', { name: 'Note per il cliente' }).fill('Consegna entro marzo');
  await page.waitForTimeout(1500);
  await markSent(page);
  expect(await keptPdfs(page)).toHaveLength(0);
});

test('il menu dello stato mostra solo i quattro stati e li cambia sempre', async ({ page }) => {
  await page.goto('/tests/visual/mount.html?commerce=1');
  const change = async (from: RegExp, to: string) => {
    await page.getByRole('button', { name: from }).click();
    await expect(page.getByRole('menuitem')).toHaveCount(0);
    await page.getByRole('menuitemradio', { name: to }).click();
  };
  await change(/^Bozza/, 'Accettato');
  await change(/^Accettato/, 'Rifiutato');
  await page.getByRole('dialog', { name: 'Segnare come rifiutato?' }).getByRole('button', { name: 'Segna come rifiutato' }).click();
  await change(/^Rifiutato/, 'Inviato');
  await change(/^Inviato/, 'Bozza');
  await expect(page.getByRole('button', { name: /^Bozza/ })).toBeVisible();
  await page.getByRole('button', { name: 'Altre azioni', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Togli dalla lista' }).click();
  await expect(page.getByRole('button', { name: /^Bozza.*fuori lista/ })).toBeVisible();
});

test('un preventivo ancora vuoto si può segnare come inviato', async ({ page }) => {
  await page.goto('/tests/visual/mount.html?commerce=1&catalog=1&demo=vuoto');
  await page.getByRole('button', { name: /^Bozza/ }).click();
  await page.getByRole('menuitemradio', { name: 'Inviato' }).click();
  await expect(page.getByRole('button', { name: /^Inviato/ })).toBeVisible();
});
