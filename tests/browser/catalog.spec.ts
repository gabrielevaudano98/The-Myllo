import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// #53/#54 on the component page: a price list entry in ≤ 3 taps, import preview, template preview, axe.
const fixture = '/tests/visual/catalog.html';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return ['blob:', 'data:'].includes(url.protocol) || url.hostname === '127.0.0.1' ? route.continue() : route.abort();
  });
});

const clean = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
};

test('an entry is added in two taps, copied with its unit and price', async ({ page }) => {
  await page.goto(fixture);
  let taps = 0;
  await page.getByRole('combobox', { name: 'Aggiungi lavorazione' }).click(); taps++;
  const option = page.getByRole('option', { name: /Rasatura armata/ });
  await expect(option).toContainText('14,00/m²');
  await clean(page);
  await option.click(); taps++;
  expect(taps).toBeLessThanOrEqual(3);
  await expect(page.getByTestId('rows')).toHaveText('Rasatura armata · 14 · per_sqm');
  await expect(page.getByRole('listbox')).toBeHidden();
});

test('keyboard: type, Enter takes the first result; a new name is added as free text', async ({ page }) => {
  await page.goto(fixture);
  const input = page.getByRole('combobox', { name: 'Aggiungi lavorazione' });
  await input.fill('LAVAB');
  await input.press('Enter');
  await expect(page.getByTestId('rows')).toContainText('Idropittura lavabile · 7 · per_sqm');
  await input.fill('Voce nuova');
  await expect(page.getByRole('option')).toHaveText(/Aggiungi «Voce nuova»/);
  await input.press('Enter');
  await expect(page.getByTestId('rows')).toContainText('Voce nuova · 0 · fixed');
});

test('price list screen: add, edit and import an Italian Excel file, light and dark', async ({ page }) => {
  for (const theme of ['light', 'dark']) {
    await page.goto(`${fixture}?view=screen&theme=${theme}`);
    await expect(page.getByRole('button', { name: /Rasatura armata/ })).toBeVisible();
    await clean(page);
  }
  await page.getByRole('button', { name: /Rasatura armata/ }).click();
  const edit = page.getByRole('dialog', { name: 'Modifica voce' });
  await expect(edit).toContainText('I preventivi già fatti non cambiano.');
  await edit.getByLabel('Prezzo (€)').fill('15,50');
  await clean(page);
  await edit.getByRole('button', { name: 'Salva' }).click();
  await expect(page.getByRole('button', { name: /Rasatura armata/ })).toContainText('15,50/m²');

  await page.getByRole('button', { name: 'Altre azioni sui prezzi' }).click();
  await page.getByRole('menuitem', { name: 'Importa da Excel o CSV' }).click();
  const dialog = page.getByRole('dialog', { name: 'Importa da Excel o CSV' });
  await dialog.locator('input[type=file]').setInputFiles({
    name: 'listino.csv', mimeType: 'text/csv',
    buffer: Buffer.from('Nome;Unità;Prezzo\r\nStucco veneziano;mq;45,00\r\nSbagliata;kg;1\r\n', 'latin1'),
  });
  await expect(dialog.getByRole('status')).toHaveText('1 da importare, 1 saltate');
  await expect(dialog).toContainText('Riga 3 (Sbagliata)');
  await clean(page);
  await dialog.getByRole('button', { name: 'Importa 1 voci' }).click();
  await dialog.getByRole('button', { name: 'Chiudi' }).last().click();
  await expect(page.getByRole('button', { name: /Stucco veneziano/ })).toContainText('45,00/m²');
});

test('guided start: tick the works, correct the prices, save them all at once', async ({ page }) => {
  await page.goto(`${fixture}?view=screen&empty=1`);
  await page.getByRole('button', { name: 'Scegli le tue lavorazioni' }).click();
  const dialog = page.getByRole('dialog', { name: 'Scegli le tue lavorazioni' });
  await expect(dialog.getByRole('checkbox', { name: 'Tinteggiatura' })).toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: 'Sigma Contour' })).not.toBeChecked();
  await clean(page);
  // The name keeps readable room beside or above its price, on the narrowest phone too.
  for (const row of await dialog.locator('.catalog-starter__row .catalog-check').all()) expect((await row.boundingBox())!.width).toBeGreaterThan(130);
  const price = dialog.getByRole('textbox', { name: 'Prezzo Tinteggiatura, euro al metro quadrato' });
  await price.fill('nove');
  await expect(dialog.getByRole('button', { name: /^Salva/ })).toBeDisabled();
  await price.fill('9,50');
  await dialog.getByRole('checkbox', { name: 'Raschiatura' }).uncheck();
  await expect(dialog.getByRole('textbox', { name: /Prezzo Raschiatura/ })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Salva 13 voci' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: /^Tinteggiatura/ })).toContainText('9,50/m²');
  await expect(page.getByRole('button', { name: /^Raschiatura/ })).toHaveCount(0);
  await clean(page);
  // What was left out can still be added later, without what is already there.
  await page.getByRole('button', { name: 'Altre azioni sui prezzi' }).click();
  await page.getByRole('menuitem', { name: 'Aggiungi dalle comuni' }).click();
  await expect(dialog.getByRole('checkbox', { name: 'Raschiatura' })).toBeVisible();
  await expect(dialog.getByRole('checkbox', { name: 'Tinteggiatura' })).toHaveCount(0);
});

test('own prices arriving after the room opened are its start, not an edit; an edited price stays', async ({ page }) => {
  const arrive = () => page.evaluate(() => (window as unknown as { __catalogArrives: () => void }).__catalogArrives());
  const leaveBlocked = () => page.evaluate(() => { const event = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; });
  const price = page.getByRole('group', { name: 'Pittura e prezzo' }).getByRole('textbox', { name: /^Prezzo/ });
  const open = async () => {
    await page.goto('/tests/visual/regression.html?view=room&late=1');
    await expect(price).toHaveValue('13');
  };
  await open();
  await arrive();
  await expect(price).toHaveValue('7');
  expect(await leaveBlocked()).toBe(false);
  // Without an own price, Tinteggiatura is still found by searching a long list.
  await page.getByRole('button', { name: 'Aggiungi lavorazione' }).click();
  const picker = page.getByRole('dialog', { name: 'Aggiungi lavorazione' });
  await picker.getByLabel('Cerca').fill('tint');
  await expect(picker.getByRole('button', { name: /Tinteggiatura/ })).toBeVisible();

  await open();
  await price.fill('20');
  await arrive();
  await expect(page.getByRole('group', { name: 'Pittura e prezzo' }).getByLabel('Pittura').locator('option', { hasText: 'Lavabile' })).toHaveCount(1);
  await expect(price).toHaveValue('20');
  expect(await leaveBlocked()).toBe(true);
});

test('templates: what will be copied is shown before anything is created', async ({ page }) => {
  await page.goto(`${fixture}?view=template`);
  await clean(page);
  const picker = page.getByRole('region', { name: 'Modelli', exact: true });
  await picker.getByRole('button', { name: /^Bagno completo/ }).click();
  const chosen = page.getByRole('region', { name: 'Modello Bagno completo' });
  await expect(chosen).toContainText('Cartongesso');
  await expect(chosen).toContainText('Cliente, numero, data e foto non vengono copiati.');
  await chosen.getByRole('button', { name: 'Usa questo modello' }).click();
  await expect(page.getByTestId('used')).toHaveText('Bagno completo');
  await page.getByRole('button', { name: 'Salva il modello' }).click();
  await expect(page.getByText('Dai un nome al modello.')).toBeVisible();
});

test('#54 «Modelli»: the Titolare renames and deletes a template; a Collaboratore only sees the list', async ({ page }) => {
  await page.goto(`${fixture}?view=templates`);
  await expect(page.getByRole('heading', { name: 'Modelli', exact: true })).toBeVisible();
  await clean(page);
  await page.getByRole('button', { name: /^Bagno completo Lavori/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Modello', exact: true });
  await sheet.getByLabel('Nome del modello').fill('Cucina');
  await sheet.getByRole('button', { name: 'Salva' }).click();
  await expect(sheet).toContainText('Hai già un modello con questo nome.');
  await sheet.getByLabel('Nome del modello').fill('Bagno piccolo');
  await clean(page);
  await sheet.getByRole('button', { name: 'Salva' }).click();
  await expect(page.getByRole('button', { name: /^Bagno piccolo Lavori/ })).toBeVisible();
  await page.getByRole('button', { name: /^Cucina Lavori/ }).click();
  await sheet.getByRole('button', { name: 'Elimina modello' }).click();
  await sheet.getByRole('button', { name: 'Sì, elimina' }).click();
  await expect(page.getByRole('button', { name: /Cucina/ })).toHaveCount(0);

  await page.goto(`${fixture}?view=templates&member=1`);
  await expect(page.getByText('Bagno completo')).toBeVisible();
  await expect(page.getByRole('button', { name: /Lavori/ })).toHaveCount(0);
  await expect(page.getByText('Solo il titolare può rinominare o eliminare i modelli.')).toBeVisible();
  await clean(page);
});
