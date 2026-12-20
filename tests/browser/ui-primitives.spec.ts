import { expect, test } from '@playwright/test';

// #36 primitives: keyboard and ARIA contracts on the synthetic gallery fixture.
const fixture = '/tests/visual/ui-primitives.html';

test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return ['blob:', 'data:'].includes(url.protocol) || url.hostname === '127.0.0.1' ? route.continue() : route.abort();
  });
});

test('dialog: least destructive focus, Tab stays inside, Escape closes and focus returns to the opener', async ({ page }) => {
  await page.goto(fixture);
  const opener = page.getByRole('button', { name: 'Apri dialogo' });
  await opener.click();
  const dialog = page.getByRole('alertdialog', { name: 'Eliminare “Cucina”?' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  await expect(dialog.getByRole('button', { name: 'Annulla' })).toBeFocused();
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate(node => node.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
  await expect(page.getByTestId('log')).toHaveText('close');
});

test('menu button: arrows, Escape refocus, destructive item last', async ({ page }) => {
  await page.goto(fixture);
  const trigger = page.getByRole('button', { name: 'Altre azioni per Cliente Demo' });
  await trigger.focus();
  await page.keyboard.press('ArrowDown');
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('menuitem', { name: 'Chiama' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Elimina cliente' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await page.getByRole('menuitem', { name: 'Chiama' }).click();
  await expect(page.getByTestId('log')).toHaveText('call');
});

test('segmented control is one radio group with arrow keys; fields wire hint and error', async ({ page }) => {
  await page.goto(fixture);
  const group = page.getByRole('radiogroup', { name: 'Tipo cliente' });
  await group.getByRole('radio', { name: 'Persona' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(group.getByRole('radio', { name: 'Azienda' })).toBeFocused();
  await expect(group.getByRole('radio', { name: 'Azienda' })).toHaveAttribute('aria-checked', 'true');
  const name = page.getByRole('textbox', { name: /Nome e cognome/ });
  await expect(name).toHaveAccessibleDescription('Come compare nel preventivo');
  const area = page.getByRole('textbox', { name: 'Superficie pareti (m²)' });
  await expect(area).toHaveAttribute('inputmode', 'decimal');
  await area.fill('12abc');
  await expect(area).toHaveAttribute('aria-invalid', 'true');
  await expect(area).toHaveAccessibleDescription('Inserisci un numero, ad esempio 12,50');
  const sizes = await page.locator('button').evaluateAll(nodes => nodes.filter(node => (node as HTMLElement).offsetParent)
    .map(node => node.getBoundingClientRect()).map(box => Math.min(box.width, box.height)));
  expect(Math.min(...sizes)).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});
