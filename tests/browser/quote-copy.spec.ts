import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// «Crea una copia» in the open quote: the same client unless another one, known or new, is chosen.
const open = async (page: Page) => {
  await page.goto('/tests/visual/mount.html?commerce=1');
  await page.getByRole('button', { name: 'Altre azioni', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Crea una copia' }).click();
  return page.getByRole('dialog', { name: 'Crea una copia' });
};
const opened = (page: Page) => page.getByTestId('opened');

test('la copia parte con lo stesso cliente e lo stesso titolo', async ({ page }) => {
  const sheet = await open(page);
  await expect(sheet.getByRole('group', { name: 'Per chi è la copia?' })).toContainText('Famiglia RossiStesso cliente');
  await expect(sheet.getByRole('radiogroup')).toHaveCount(0);
  await expect(sheet.getByLabel('Titolo della copia')).toHaveValue('Tinteggiatura appartamento');
  expect((await new AxeBuilder({ page }).include('.new-quote').analyze()).violations).toEqual([]);
  await sheet.getByRole('button', { name: 'Crea copia' }).click();
  await expect(opened(page)).toHaveText('copy:mount-client:Tinteggiatura appartamento');
});

test('si può passare a un altro cliente dell’elenco', async ({ page }) => {
  const sheet = await open(page);
  await sheet.getByRole('button', { name: 'Cambia' }).click();
  await sheet.getByRole('option', { name: /Condominio Aurora/ }).click();
  await expect(sheet.getByRole('button', { name: 'Cambia' })).toBeFocused();
  await expect(sheet).toContainText('Non si copiano sconto');
  await sheet.getByLabel('Titolo della copia').fill('Scale del condominio');
  await sheet.getByRole('button', { name: 'Crea copia' }).click();
  await expect(opened(page)).toHaveText('copy:other-client:Scale del condominio');
});

test('si può scrivere un cliente nuovo senza lasciare il preventivo', async ({ page }) => {
  const sheet = await open(page);
  await sheet.getByRole('button', { name: 'Cambia' }).click();
  await sheet.getByRole('button', { name: 'Aggiungi nuovo cliente' }).click();
  await expect(sheet.getByLabel('Nome del nuovo cliente')).toBeFocused();
  await sheet.getByRole('button', { name: 'Crea copia' }).click();
  await expect(sheet).toContainText('Inserisci il nome del cliente');
  await sheet.getByLabel('Nome del nuovo cliente').fill('Lucia Neri');
  await sheet.getByLabel(/Telefono/).fill('333 111 2222');
  expect((await new AxeBuilder({ page }).include('.new-quote').analyze()).violations).toEqual([]);
  await sheet.getByRole('button', { name: 'Crea copia' }).click();
  await expect(opened(page)).toHaveText('copy:new:Lucia Neri:333 111 2222:Tinteggiatura appartamento');
});

test('dal cliente nuovo si torna all’elenco e Annulla non crea nulla', async ({ page }) => {
  const sheet = await open(page);
  await sheet.getByRole('button', { name: 'Cambia' }).click();
  await sheet.getByRole('button', { name: 'Aggiungi nuovo cliente' }).click();
  await sheet.getByRole('button', { name: 'Scegli fra i tuoi clienti' }).click();
  await expect(sheet.getByRole('option')).toHaveCount(2);
  await sheet.getByRole('button', { name: 'Annulla' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(opened(page)).toHaveText('');
});

test('il menu «Altre azioni» sta sopra le schede: l’ultima voce si tocca', async ({ page }) => {
  await page.goto('/tests/visual/mount.html?shell&commerce=1&catalog=1&demo=interni');
  await page.getByRole('button', { name: 'Altre azioni', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Nascondi dall’elenco' }).click({ timeout: 5_000 });
  await expect(page.getByRole('menu')).toHaveCount(0);
});
