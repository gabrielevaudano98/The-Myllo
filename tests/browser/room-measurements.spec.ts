import { expect, test, type Page } from '@playwright/test';

// #43: room measures, openings, live formula, empty vs zero, Italian decimals and duplication.
// Synthetic quote only; no network beyond the dev server.
test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
    if (url.origin === baseURL && !url.pathname.startsWith('/api/')) return route.continue();
    return route.abort();
  });
});

async function openNewRoom(page: Page) {
  await page.goto('/tests/visual/quote.html?rooms=1');
  await page.getByRole('button', { name: 'Aggiungi stanza' }).click();
  await expect(page.getByRole('heading', { name: 'Nuova stanza' })).toBeVisible();
}
const field = (page: Page, name: RegExp) => page.getByRole('textbox', { name });
const calc = (page: Page) => page.locator('.room-calc');
/** Waits for the debounced draft, then accepts the browser's «leave page» warning on the next load. */
async function leaveKeepingDraft(page: Page) {
  await page.waitForTimeout(1500);
  page.once('dialog', dialog => void dialog.accept());
}

test('measures recalculate live with the formula, openings are deducted from the walls', async ({ page }) => {
  await openNewRoom(page);
  await expect(field(page, /^Altezza in metri/)).toHaveValue('2,7');
  await expect(field(page, /^Lunghezza/)).toHaveAttribute('inputmode', 'decimal');
  await expect(calc(page)).toContainText('Completa le misure');

  await field(page, /^Lunghezza/).fill('4,20');
  await field(page, /^Larghezza in metri/).first().fill('3.5');
  await field(page, /^Larghezza in metri/).first().blur();
  await expect(field(page, /^Larghezza in metri/).first()).toHaveValue('3,5');
  await expect(calc(page)).toContainText('2 × (4,20 + 3,50)');
  await expect(calc(page)).toContainText('41,58 m²');
  await expect(calc(page)).toContainText('14,70 m²');
  await expect(calc(page).getByRole('status')).toContainText('56,28 m²');

  await page.getByRole('button', { name: 'Aggiungi finestra' }).click();
  await page.getByRole('button', { name: 'Misure particolari' }).click();
  await field(page, /^Quante Finestra 1/).fill('2');
  await expect(calc(page)).toContainText('−3,36 m²');
  await expect(calc(page).getByRole('status')).toContainText('52,92 m²');

  await page.getByRole('button', { name: 'Rimuovi finestra 1' }).click();
  await expect(calc(page).getByRole('status')).toContainText('56,28 m²');

  // Ceiling only: height and openings are not asked.
  await page.getByRole('radiogroup', { name: 'Superfici da trattare' }).getByRole('radio', { name: 'Soffitto', exact: true }).click();
  await expect(field(page, /^Altezza in metri/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Aggiungi porta' })).toHaveCount(0);
  await expect(calc(page).getByRole('status')).toContainText('14,70 m²');
});

test('invalid text, empty and zero give different local errors and block the save', async ({ page }) => {
  await openNewRoom(page);
  const length = field(page, /^Lunghezza/);
  await length.fill('4');
  await length.fill('12abc');
  await expect(length).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('alert').filter({ hasText: 'numero valido' })).toBeVisible();
  await length.fill('1,2,3');
  await expect(page.getByRole('alert').filter({ hasText: 'numero valido' })).toBeVisible();
  const width = field(page, /^Larghezza in metri/).first();
  await width.fill('0');
  await width.blur();
  await expect(page.getByText('La larghezza deve essere maggiore di zero.')).toBeVisible();
  await width.fill('');
  await width.blur();
  await expect(page.getByText('Inserisci la larghezza in metri, ad esempio 3,50.')).toBeVisible();
  await page.getByRole('button', { name: 'Salva stanza' }).click();
  await expect(page.getByText(/Controlla (la misura|le \d+ misure) evidenziat/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Nuova stanza' })).toBeVisible();
});

test('a new room saves with its measures and can be duplicated from the menu', async ({ page }) => {
  await openNewRoom(page);
  await page.getByRole('button', { name: 'Seleziona stanza Cucina' }).click();
  await field(page, /^Lunghezza/).fill('4');
  await field(page, /^Larghezza in metri/).first().fill('3');
  await page.getByRole('button', { name: 'Altre azioni per la stanza' }).click();
  await page.getByRole('menuitem', { name: 'Duplica stanza' }).click();
  const dialog = page.getByRole('dialog', { name: 'Duplicare la stanza?' });
  await expect(dialog.getByRole('textbox', { name: 'Nome della copia' })).toHaveValue('Cucina 2');
  await dialog.getByRole('button', { name: 'Duplica stanza' }).click();
  const stored = page.getByTestId('stored-rooms');
  await expect(stored).toContainText('"Cucina"');
  await expect(stored).toContainText('"Cucina 2"');
});

// ?router=1 wires the editor to the workspace router, navigation bar and leave dialog like App.
const routed = '/tests/visual/quote.html?rooms=1&router=1#/preventivi/fixture-quote';
const mainNav = (page: Page) => page.getByRole('navigation', { name: 'Navigazione principale' });
async function openRoutedRoom(page: Page) {
  await page.goto(routed);
  await page.getByRole('button', { name: 'Aggiungi stanza' }).click();
  await expect(page.getByRole('heading', { name: 'Nuova stanza' })).toBeVisible();
  await expect(page).toHaveURL(/#\/preventivi\/fixture-quote\/stanze\/nuova$/);
}

test('duplicating a room closes the form once: the quote editor stays open with both rooms', async ({ page }) => {
  await openRoutedRoom(page);
  await page.getByRole('button', { name: 'Seleziona stanza Cucina' }).click();
  await field(page, /^Lunghezza/).fill('4');
  await field(page, /^Larghezza in metri/).first().fill('3');
  await page.getByRole('button', { name: 'Altre azioni per la stanza' }).click();
  await page.getByRole('menuitem', { name: 'Duplica stanza' }).click();
  await page.getByRole('dialog', { name: 'Duplicare la stanza?' }).getByRole('button', { name: 'Duplica stanza' }).click();
  await expect(page.getByTestId('stored-rooms')).toContainText('"Soggiorno","Cucina","Cucina 2"');
  await expect(page.getByRole('heading', { name: 'Nuova stanza' })).toBeHidden();
  await expect(page.getByRole('heading', { level: 1, name: 'Restauro pareti e porte' })).toBeVisible();
  await expect(page).toHaveURL(/#\/preventivi\/fixture-quote$/);
  const editor = page.locator('.quote-editor');
  await expect(editor.getByText('Cucina', { exact: true })).toBeVisible();
  await expect(editor.getByText('Cucina 2', { exact: true })).toBeVisible();
  // Still the editor after a moment: no second Back queued behind the first.
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(/#\/preventivi\/fixture-quote$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Restauro pareti e porte' })).toBeVisible();
});

test('leaving a room with unsaved measures asks first', async ({ page }) => {
  await openRoutedRoom(page);
  await field(page, /^Lunghezza/).fill('4,5');
  await mainNav(page).getByRole('link', { name: 'Clienti' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Uscire senza salvare?' });
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: 'Annulla' }).click();
  await expect(confirm).toBeHidden();
  await expect(field(page, /^Lunghezza/)).toHaveValue('4,5');
  await expect(page).toHaveURL(/stanze\/nuova$/);

  // Browser Back asks too; confirming returns to the quote.
  await page.goBack();
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: 'Esci senza salvare' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Restauro pareti e porte' })).toBeVisible();
  await expect(page).toHaveURL(/#\/preventivi\/fixture-quote$/);
});

test('an unchanged room form leaves without asking', async ({ page }) => {
  await openRoutedRoom(page);
  await mainNav(page).getByRole('link', { name: 'Clienti' }).click();
  await expect(page).toHaveURL(/#\/clienti$/);
  await expect(page.getByRole('alertdialog', { name: 'Uscire senza salvare?' })).toHaveCount(0);
});

test('a room URL the quote cannot show opens the quote instead of a blank or new-room screen', async ({ page }) => {
  await page.goto('/tests/visual/quote.html?rooms=1&router=1#/preventivi/fixture-quote/stanze/non-esiste');
  await expect(page).toHaveURL(/#\/preventivi\/fixture-quote$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Restauro pareti e porte' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Nuova stanza' })).toHaveCount(0);

  await page.goto('/tests/visual/quote.html?rows=1&router=1#/preventivi/fixture-quote/stanze/nuova');
  await expect(page).toHaveURL(/#\/preventivi\/fixture-quote$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Restauro pareti e porte' })).toBeVisible();

  // An existing room id still opens that room.
  await page.goto('/tests/visual/quote.html?rooms=1&router=1#/preventivi/fixture-quote/stanze/room-1');
  await expect(page.getByRole('heading', { name: 'Modifica stanza' })).toBeVisible();
});

// Signed in, the first change schedules the local draft: a crash there replaced the whole
// editor with «Preventivo non disponibile». The other tests have no account, so no drafts.
test('signed in, editing a room keeps the form open and its draft can be resumed', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const openRoom = async () => {
    await page.goto('/tests/visual/quote.html?rooms=1&account=1');
    await page.getByRole('button', { name: 'Aggiungi stanza' }).click();
    await expect(page.getByRole('heading', { name: 'Nuova stanza' })).toBeVisible();
  };
  await openRoom();
  await page.getByRole('button', { name: 'Seleziona stanza Cucina' }).click();
  await expect(page.getByRole('textbox', { name: 'Nome stanza' })).toHaveValue('Cucina');
  await field(page, /^Lunghezza/).fill('4');
  await page.getByRole('button', { name: 'Aggiungi finestra' }).click();
  await expect(page.getByRole('heading', { name: 'Nuova stanza' })).toBeVisible();

  // Leaving the page without saving keeps the draft; reopening the form offers it.
  await leaveKeepingDraft(page);
  await openRoom();
  const draft = page.getByRole('region', { name: 'Bozza stanza' });
  await expect(draft).toContainText('Cucina');
  await draft.getByRole('button', { name: 'Riprendi' }).click();
  await expect(page.getByRole('textbox', { name: 'Nome stanza' })).toHaveValue('Cucina');
  await expect(field(page, /^Lunghezza/)).toHaveValue('4');

  // Saving removes the draft.
  await field(page, /^Larghezza in metri/).first().fill('3');
  await page.getByRole('button', { name: 'Salva stanza' }).click();
  await expect(page.getByTestId('stored-rooms')).toContainText('Cucina');
  await openRoom();
  await expect(draft).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a draft without all its measures resumes in measured mode with what was typed', async ({ page }) => {
  const openRoom = async () => {
    await page.goto('/tests/visual/quote.html?rooms=1&account=1');
    await page.getByRole('button', { name: 'Aggiungi stanza' }).click();
  };
  await openRoom();
  await page.getByRole('button', { name: 'Seleziona stanza Salotto' }).click();
  await field(page, /^Larghezza in metri/).first().fill('3,5');
  await page.getByRole('button', { name: 'Aggiungi finestra' }).click();
  await leaveKeepingDraft(page);
  await openRoom();
  await page.getByRole('region', { name: 'Bozza stanza' }).getByRole('button', { name: 'Riprendi' }).click();
  await expect(page.getByRole('button', { name: 'Ho già i m²' })).toBeVisible();
  await expect(field(page, /^Lunghezza/)).toHaveValue('');
  await expect(field(page, /^Larghezza in metri/).first()).toHaveValue('3,5');
  await page.getByRole('button', { name: 'Misure particolari' }).click();
  await expect(page.getByRole('button', { name: 'Rimuovi finestra 1' })).toBeVisible();
});

test('«Salva e aggiungi un’altra» stores the room and starts an empty one with height, paint and rate', async ({ page }) => {
  await page.goto('/tests/visual/quote.html?rooms=1&account=1&router=1#/preventivi/fixture-quote/stanze/nuova');
  const name = page.getByRole('textbox', { name: 'Nome stanza' });
  const next = page.getByRole('button', { name: 'Salva e aggiungi un’altra' });
  const paint = page.getByRole('group', { name: 'Pittura e prezzo' });
  await page.getByRole('button', { name: 'Seleziona stanza Cucina' }).click();
  await field(page, /^Lunghezza/).fill('4');
  await field(page, /^Larghezza in metri/).first().fill('3');
  await field(page, /^Altezza in metri/).fill('3,1');
  await paint.getByRole('textbox', { name: /^Prezzo/ }).fill('11');
  const product = await paint.getByLabel('Pittura').locator('option').nth(1).getAttribute('value');
  await paint.getByLabel('Pittura').selectOption(product!);
  await paint.getByRole('textbox', { name: /^Prezzo/ }).fill('11');
  await next.click();

  // The form stays open on the same route, empty, and nothing is offered as a draft.
  await expect(page.getByTestId('stored-rooms')).toContainText('"Soggiorno","Cucina"');
  await expect(page).toHaveURL(/stanze\/nuova$/);
  await expect(page.getByRole('heading', { name: 'Nuova stanza' })).toBeFocused();
  await expect(name).toHaveValue('');
  await expect(field(page, /^Lunghezza/)).toHaveValue('');
  await expect(field(page, /^Altezza in metri/)).toHaveValue('3,1');
  await expect(paint.getByRole('textbox', { name: /^Prezzo/ })).toHaveValue('11');
  await expect(paint.getByLabel('Pittura')).toHaveValue(product!);
  await expect(page.getByRole('region', { name: 'Bozza stanza' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Seleziona stanza Bagno' }).click();
  await field(page, /^Lunghezza/).fill('2');
  await field(page, /^Larghezza in metri/).first().fill('2');
  await page.getByRole('button', { name: 'Salva stanza' }).click();
  // Both rooms are kept, once each: a reused id would have replaced the first.
  await expect(page.getByTestId('stored-rooms')).toContainText('"rooms":["Soggiorno","Cucina","Bagno"]');
  await expect(page.getByTestId('stored-rooms')).toContainText('"writes":2');
  await expect(page).toHaveURL(/#\/preventivi\/fixture-quote$/);
});

test('an existing room has no «Salva e aggiungi un’altra»', async ({ page }) => {
  await page.goto('/tests/visual/quote.html?rooms=1&router=1#/preventivi/fixture-quote/stanze/room-1');
  await expect(page.getByRole('heading', { name: 'Modifica stanza' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Salva e aggiungi un’altra' })).toHaveCount(0);
});

test('at 320 px the three measures sit side by side without horizontal scroll', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await openNewRoom(page);
  const boxes = await Promise.all([/^Lunghezza/, /^Larghezza in metri/, /^Altezza in metri/].map(label => field(page, label).first().boundingBox()));
  expect(new Set(boxes.map(box => Math.round(box!.y))).size).toBe(1);
  for (const box of boxes) expect(box!.width).toBeGreaterThanOrEqual(70);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('«Salva stanza» stays in view at the top and at the bottom of the form, without covering it', async ({ page }) => {
  await page.goto('/tests/visual/mount.html?shell&demo=interni');
  await page.getByRole('button', { name: 'Aggiungi stanza' }).first().click();
  const save = page.getByRole('button', { name: 'Salva stanza', exact: true });
  const phone = page.viewportSize()!.width < 980;
  if (!phone) return; // on computers the bar closes the form
  await expect(save).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: 'Salva e aggiungi un’altra' })).toBeInViewport({ ratio: 1 });
  const bar = page.locator('.room-form__bar');
  expect((await bar.boundingBox())!.height).toBeLessThanOrEqual(76);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(save).toBeInViewport({ ratio: 1 });
  const last = (await page.locator('.room-notes').boundingBox())!;
  expect(last.y + last.height).toBeLessThanOrEqual((await bar.boundingBox())!.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test.describe('touch', () => {
  test.use({ hasTouch: true });

  test('one tap on «Salva stanza» saves while a measure has the keyboard', async ({ page }) => {
    await page.goto('/tests/visual/mount.html?shell&demo=interni');
    await page.getByRole('button', { name: 'Aggiungi stanza' }).first().tap();
    await page.getByRole('button', { name: 'Seleziona stanza Cucina' }).tap();
    await field(page, /^Lunghezza/).fill('4');
    await field(page, /^Larghezza in metri/).first().fill('3');
    await field(page, /^Larghezza in metri/).first().tap();
    await page.getByRole('button', { name: 'Salva stanza', exact: true }).tap();
    await expect(page.getByRole('heading', { name: 'Nuova stanza' })).toHaveCount(0);
    await expect(page.getByText('Cucina', { exact: true }).first()).toBeVisible();
  });
});

test('the X asks what to do with unsaved changes, and closes at once without them', async ({ page }) => {
  const open = () => page.getByRole('button', { name: 'Aggiungi stanza' }).click();
  const heading = page.getByRole('heading', { name: 'Nuova stanza' });
  const close = page.getByRole('button', { name: 'Chiudi', exact: true });
  const ask = page.getByRole('alertdialog', { name: 'Salvare la stanza?' });
  await page.goto('/tests/visual/quote.html?rooms=1&account=1&router=1#/preventivi/fixture-quote');
  await open();
  await close.click();
  await expect(ask).toHaveCount(0);
  await expect(heading).toHaveCount(0);

  await open();
  await field(page, /^Lunghezza/).fill('4');
  await close.click();
  await ask.getByRole('button', { name: 'Continua' }).click();
  await expect(field(page, /^Lunghezza/)).toHaveValue('4');

  await close.click();
  await ask.getByRole('button', { name: 'Esci senza salvare' }).click();
  await expect(heading).toHaveCount(0);
  await expect(page).toHaveURL(/#\/preventivi\/fixture-quote$/);
  await open();
  await expect(heading).toBeVisible();
  await expect(page.getByRole('region', { name: 'Bozza stanza' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Seleziona stanza Cucina' }).click();
  await field(page, /^Lunghezza/).fill('4');
  await field(page, /^Larghezza in metri/).first().fill('3');
  await close.click();
  await ask.getByRole('button', { name: 'Salva stanza' }).click();
  await expect(page.getByTestId('stored-rooms')).toContainText('"Soggiorno","Cucina"');
  await expect(page).toHaveURL(/#\/preventivi\/fixture-quote$/);
});

test('Enter walks the measures and the last one closes the keyboard', async ({ page }) => {
  await openNewRoom(page);
  const length = field(page, /^Lunghezza/);
  const width = field(page, /^Larghezza in metri/).first();
  const height = field(page, /^Altezza in metri/);
  await expect(length).toHaveAttribute('enterkeyhint', 'next');
  await expect(height).toHaveAttribute('enterkeyhint', 'done');
  await length.fill('4');
  await length.press('Enter');
  await expect(width).toBeFocused();
  await width.press('Enter');
  await expect(height).toBeFocused();
  await height.press('Enter');
  await expect(height).not.toBeFocused();

  await page.getByRole('button', { name: 'Ho già i m²' }).click();
  const walls = field(page, /^Superficie pareti/);
  const ceiling = field(page, /^Superficie soffitto/);
  await walls.press('Enter');
  await expect(ceiling).toBeFocused();
  await ceiling.press('Enter');
  await expect(ceiling).not.toBeFocused();
});

test('a room opens from its top and the list comes back where it was; the paint in use is not offered twice', async ({ page }) => {
  await page.goto('/tests/visual/mount.html?shell&commerce=1&catalog=1&demo=interni');
  const add = page.getByRole('button', { name: /^Aggiungi stanza/ });
  await add.evaluate(button => button.scrollIntoView({ block: 'center' }));
  const before = await page.evaluate(() => window.scrollY);
  await add.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Nuova stanza' })).toBeInViewport();
  await page.getByRole('button', { name: 'Aggiungi lavorazione' }).click();
  const paint = page.locator('.room-picker__item').filter({ hasText: 'Idropittura lavabile' });
  if (await paint.count()) await expect(paint).toBeDisabled();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Chiudi', exact: true }).last().click();
  await expect(add).toBeInViewport();
  expect(Math.abs(await page.evaluate(() => window.scrollY) - before)).toBeLessThan(3);
});
