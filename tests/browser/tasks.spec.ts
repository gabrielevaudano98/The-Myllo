// «Attività» of every client, those of today in the Home, a call given to a person, and «Notifiche» in the settings.
import { expect, test } from '@playwright/test';

const sheet = '/tests/visual/client-archive.html?shot&demo';

test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return (['blob:', 'data:'].includes(url.protocol) || url.hostname === '127.0.0.1') ? route.continue() : route.abort();
  });
});

test('every task in one page, by deadline; a tick here is a tick in the sheet', async ({ page }) => {
  await page.goto(sheet + '&view=tasks');
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['In ritardo', 'Oggi', 'Prossimi giorni', 'Senza scadenza']);
  await expect(page.getByRole('region', { name: 'Oggi' })).toContainText('Ordinare 20 litri di pittura lavabile');
  await page.getByRole('radio', { name: 'Assegnate a me' }).check({ force: true });
  await expect(page.getByRole('listitem')).toHaveCount(1);
  await page.getByRole('radio', { name: 'Di tutti' }).check({ force: true });
  await page.getByRole('checkbox', { name: 'Fatta: Misurare il soffitto del bagno' }).click();
  await expect(page.getByRole('heading', { name: 'In ritardo' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Scadenza: Portare i campioni di colore' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Domani' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Salva' }).click();
  await expect(page.getByRole('region', { name: 'Prossimi giorni' })).toContainText('Portare i campioni di colore');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: /^Portare i campioni di colore/ }).click();
  await expect(page.getByRole('region', { name: 'Attività' })).toContainText('Entro domani');
});

test('Home: tasks of today and late ones under «Da fare», the others one tap away', async ({ page }) => {
  // The section shrinks when a row leaves: without the animation the next tap does not have to follow it.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/tests/visual/home.html?todo=full&tasks');
  const area = page.getByRole('region', { name: 'Attività' });
  await expect(area.getByRole('listitem')).toHaveCount(2);
  await expect(area).toContainText('Scaduta ieri');
  await area.getByRole('checkbox', { name: 'Fatta: Misurare il soffitto' }).click();
  await expect(area.getByRole('listitem')).toHaveCount(1);
  await area.getByRole('button', { name: 'Vedi tutte (2)' }).click();
  await expect(page).toHaveURL(/#\/attivita$/);
});

test('a call is given to a person with its day', async ({ page }) => {
  await page.goto(sheet + '&sheet=d1');
  await page.getByRole('button', { name: 'Rimanda', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Quando lo richiami?' });
  await dialog.getByLabel('Chi lo richiama').selectOption({ label: 'Marco Prova' });
  await dialog.getByRole('button', { name: 'Domani' }).click();
  await expect(page.getByTestId('created')).toHaveText(/^followup:d1a:set/);
  await page.getByRole('button', { name: 'Imposta un richiamo' }).click();
  await expect(dialog.getByLabel('Chi lo richiama')).toHaveValue('u2');
});

test('nobody else in the impresa: no question about who calls', async ({ page }) => {
  await page.goto(sheet + '&sheet=d1&solo');
  await page.getByRole('button', { name: 'Rimanda', exact: true }).click();
  await expect(page.getByRole('dialog').getByLabel('Chi lo richiama')).toHaveCount(0);
});

for (const [state, title, action] of [
  ['off', 'Le notifiche sono spente su questo dispositivo', 'Attiva le notifiche'],
  ['on', 'Le notifiche sono attive su questo dispositivo', 'Disattiva'],
  ['blocked', 'Le notifiche sono bloccate dal browser', null],
  ['needs-install', 'Prima aggiungi Myllo alla schermata Home', null],
] as const) test(`Notifiche: ${state}`, async ({ page }) => {
  await page.goto('/tests/visual/client-archive.html?push=' + state);
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  if (action) await expect(page.getByRole('button', { name: action })).toBeEnabled();
  else await expect(page.locator('.settings-page').getByRole('button')).toHaveCount(0);
  // The details stay closed until they are asked for.
  await expect(page.getByText('Alle 8 del mattino')).toBeHidden();
  await page.getByText('Quando arrivano gli avvisi').click();
  await expect(page.getByText('Alle 8 del mattino')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
