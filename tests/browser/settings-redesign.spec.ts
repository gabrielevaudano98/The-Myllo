import { expect, test } from '@playwright/test';

// Impostazioni: the example of the totals, and «Testi pronti» saved as it is made. Synthetic fixture only.
test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return (['blob:', 'data:'].includes(url.protocol) || url.hostname === '127.0.0.1') ? route.continue() : route.abort();
  });
});

test('terms: the example follows every choice; back to the start there is nothing to save', async ({ page }) => {
  await page.goto('/tests/visual/regression.html?view=settings&page=condizioni');
  const example = page.getByRole('group', { name: 'Esempio di totale' });
  const save = page.getByRole('button', { name: 'Salva', exact: true });
  await expect(example).toContainText('Importi IVA esclusa');
  await expect(save).toHaveCount(0);

  await page.getByRole('radio', { name: 'Aggiunta al totale' }).check();
  await expect(example).toContainText('1.220,00');
  await page.getByRole('button', { name: '30%' }).click();
  await expect(example).toContainText('366,00');
  await page.getByRole('button', { name: '30 giorni' }).click();
  await expect(example).toContainText('Valido fino al');
  await expect(save).toBeVisible();

  await page.getByRole('button', { name: 'Scarta' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  await expect(save).toHaveCount(0);
  await page.getByRole('radio', { name: 'Senza IVA, regime forfettario' }).check();
  await expect(save).toBeVisible();
  await page.getByRole('radio', { name: 'Esclusa dal totale' }).check();
  await expect(save).toHaveCount(0);

  await page.locator('#settings-validityDays').fill('9999');
  await save.click();
  await expect(page.locator('#settings-validityDays')).toBeFocused();
  await expect(page.getByRole('alert')).toContainText('3650');
});

test('ready texts: order, edits and deletions are saved as they are made', async ({ page }) => {
  await page.goto('/tests/visual/regression.html?view=modules');
  const stored = page.getByTestId('stored');
  const act = async (name: string, action: string) => {
    await page.getByRole('button', { name: `Altre azioni per ${name}` }).click();
    await page.getByRole('menuitem', { name: action }).click();
  };
  await act('Garanzia', 'Sposta sopra');
  await act('Garanzia', 'Sposta sopra'); // while the first one is still being written
  await expect(stored).toHaveText('["Garanzia","Condizioni di pagamento","Preparazione delle superfici"]');

  await page.getByRole('button', { name: /^Modifica Garanzia/ }).click();
  await page.getByRole('textbox', { name: 'Titolo', exact: true }).fill('Garanzia di due anni');
  await page.getByRole('button', { name: 'Salva testo' }).click();
  await expect(stored).toContainText('Garanzia di due anni');
  await expect(page.getByRole('button', { name: /^Modifica Garanzia/ })).toBeFocused();
});

test('ready texts: a failed save says so, keeps the change and can be retried', async ({ page }) => {
  await page.goto('/tests/visual/regression.html?view=modules&error');
  await page.getByRole('button', { name: 'Altre azioni per Garanzia' }).click();
  await page.getByRole('menuitem', { name: 'Sposta sopra' }).click();
  await expect(page.getByText('Non salvato')).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Garanzia' })).toBeVisible();
  await page.locator('.settings-head').getByRole('button', { name: 'Impostazioni' }).click();
  await expect(page.getByRole('alertdialog', { name: 'Uscire senza salvare?' })).toBeVisible();
  await page.getByRole('button', { name: 'Annulla' }).click();
  await page.getByRole('button', { name: 'Riprova' }).click();
  await expect(page.getByText('Non salvato')).toHaveCount(0);
  await expect(page.getByTestId('stored')).toHaveText('["Condizioni di pagamento","Garanzia","Preparazione delle superfici"]');
});
