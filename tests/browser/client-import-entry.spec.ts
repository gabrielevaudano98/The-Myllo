import { expect, test } from '@playwright/test';

// #65: the import is reachable from Clienti, both with an empty list and with a full one.
for (const [name, url] of [['elenco', '/tests/visual/client-archive.html'], ['elenco vuoto', '/tests/visual/client-archive.html?view=empty']] as const) {
  test(`«Importa clienti» da ${name}`, async ({ page }) => {
    await page.goto(url);
    if (name === 'elenco') {
      await page.getByRole('button', { name: 'Altre azioni sui clienti' }).click();
      await page.getByRole('menuitem', { name: 'Importa clienti' }).click();
    } else await page.getByRole('button', { name: 'Importa clienti' }).click();
    await expect(page.getByTestId('created')).toHaveText('import');
  });
}
