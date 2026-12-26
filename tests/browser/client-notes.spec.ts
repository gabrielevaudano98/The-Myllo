import { expect, test, type Page } from '@playwright/test';

const demo = '/tests/visual/client-archive.html?demo&sheet=d1';
const area = (page: Page) => page.getByRole('region', { name: 'Note' });
const editor = (page: Page) => area(page).getByRole('textbox', { name: 'Note' });
const tasks = (page: Page) => page.getByRole('region', { name: 'Attività' });
const tools = (page: Page) => area(page).getByRole('toolbar', { name: 'Strumenti delle note' });
const lines = (page: Page) => area(page).locator('.note-line').evaluateAll(nodes => nodes.map(node => `${(node as HTMLElement).dataset.kind}:${node.querySelector('.note-line__text')!.textContent}`));
const line = (page: Page, text: string) => area(page).locator('.note-line').filter({ hasText: text });

test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return (['blob:', 'data:'].includes(url.protocol) || url.hostname === '127.0.0.1') ? route.continue() : route.abort();
  });
});

test('one free page written with the keyboard alone', async ({ page }) => {
  await page.goto(demo + '&notes=empty');
  await editor(page).click();
  await page.keyboard.type('Vive con la figlia');
  await page.keyboard.press('Enter');
  await page.keyboard.type('# Colori');
  await page.keyboard.press('Enter');
  await page.keyboard.type('- bianco');
  await page.keyboard.press('Enter');
  await page.keyboard.type('grigio');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter'); // an empty item ends the list
  await page.keyboard.type('[] Portare i campioni');
  expect(await lines(page)).toEqual(['text:Vive con la figlia', 'heading:Colori', 'bullet:bianco', 'bullet:grigio', 'task:Portare i campioni']);
  await expect(tasks(page)).toContainText('1 da fare');
  // Backspace at the start: first plain text again, then joined to the line above.
  await page.keyboard.press('Home');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.keyboard.type(' ');
  expect((await lines(page)).slice(3)).toEqual(['bullet:grigio Portare i campioni']);
  // Enter in the middle splits; Alt and the arrows move the line.
  await line(page, 'bianco').locator('.note-line__text').click();
  await page.keyboard.press('Home');
  await page.keyboard.type('molto ');
  await page.keyboard.press('Enter');
  expect((await lines(page)).slice(2, 4)).toEqual(['bullet:molto ', 'bullet:bianco']);
  await page.keyboard.press('Alt+ArrowUp');
  expect((await lines(page)).slice(2, 4)).toEqual(['bullet:bianco', 'bullet:molto ']);
  await page.keyboard.press('ControlOrMeta+z');
  expect((await lines(page)).slice(2, 4)).toEqual(['bullet:molto ', 'bullet:bianco']);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});

test('«/» chooses the kind of line, «@» the person who does the task', async ({ page }) => {
  await page.goto(demo + '&notes=empty');
  await editor(page).click();
  await page.keyboard.type('/tit');
  await expect(area(page).getByRole('option')).toHaveText(['Titolo']);
  await page.keyboard.press('Enter');
  await page.keyboard.type('Cucina');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/');
  await expect(area(page).getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
  await area(page).getByRole('option', { name: 'Elenco numerato' }).click();
  await page.keyboard.type('Primo');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Costo 10/12 e poi /');
  await page.keyboard.press('Escape');
  await expect(area(page).getByRole('listbox')).toHaveCount(0);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Ritirare le chiavi @mar');
  await expect(area(page).getByRole('option')).toHaveText(['Marco Prova']);
  await page.keyboard.press('Enter');
  expect(await lines(page)).toEqual(['heading:Cucina', 'number:Primo', 'number:Costo 10/12 e poi /', 'task:Ritirare le chiavi ']);
  await expect(line(page, 'Ritirare').getByRole('button', { name: /Marco Prova/ })).toBeVisible();
  await expect(tasks(page).getByRole('listitem')).toContainText('Marco Prova');
});

test('who works alone sees nothing about people', async ({ page }) => {
  await page.goto(demo + '&notes=empty&solo');
  await editor(page).click();
  await page.keyboard.type('[] Chiavi @');
  await expect(area(page).getByRole('listbox')).toHaveCount(0);
  await area(page).getByRole('button', { name: /Aggiungi scadenza/ }).click();
  await expect(page.getByRole('dialog', { name: 'Scadenza' }).getByLabel('Chi la fa')).toHaveCount(0);
});

test('the bar: kinds, formatting, links and undo', async ({ page }) => {
  await page.goto(demo + '&notes=empty');
  const bar = tools(page);
  for (const target of await bar.getByRole('button').all()) {
    const box = (await target.boundingBox())!;
    expect(Math.min(box.height, box.width)).toBeGreaterThanOrEqual(44);
  }
  await editor(page).click();
  await page.keyboard.type('Preferisce il pomeriggio');
  await page.keyboard.press('ControlOrMeta+a');
  await bar.getByRole('button', { name: 'Grassetto' }).click();
  await expect(area(page).locator('strong')).toHaveText('Preferisce il pomeriggio');
  await expect(bar.getByRole('button', { name: 'Grassetto' })).toHaveAttribute('aria-pressed', 'true');
  await bar.getByRole('button', { name: 'Attività' }).click();
  expect(await lines(page)).toEqual(['task:Preferisce il pomeriggio']);
  await bar.getByRole('button', { name: 'Annulla' }).click();
  expect(await lines(page)).toEqual(['text:Preferisce il pomeriggio']);
  await bar.getByRole('button', { name: /^Stile/ }).click();
  await page.getByRole('menuitem', { name: 'In evidenza' }).click();
  expect(await lines(page)).toEqual(['callout:Preferisce il pomeriggio']);
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await bar.getByRole('button', { name: 'Collegamento' }).click();
  const dialog = page.getByRole('dialog', { name: 'Collegamento' });
  await dialog.getByLabel('Sito, email o telefono').fill('javascript:alert(1)');
  await dialog.getByRole('button', { name: 'Salva' }).click();
  await expect(dialog.getByText('Scrivi un sito, un’email o un numero di telefono.')).toBeVisible();
  await dialog.getByLabel('Sito, email o telefono').fill('www.colori.it');
  await dialog.getByRole('button', { name: 'Salva' }).click();
  await expect(area(page).getByRole('link', { name: 'www.colori.it' })).toHaveAttribute('href', 'https://www.colori.it');
  // One stop for Tab, then the arrows.
  expect(await bar.locator('button[tabindex="0"]').count()).toBe(1);
});

test('the tasks beside the page are the same rows: ticks, deadlines and new ones go both ways', async ({ page }) => {
  await page.goto(demo);
  await expect(editor(page)).toBeVisible();
  const list = tasks(page);
  await expect(list.locator('.note-tasks__list').first().getByRole('listitem')).toHaveText([/Misurare il soffitto.*Scaduta da 2 giorni/, /Chiavi dal portiere.*Domani alle 15:00.*Marco Prova/, /Portare i campioni/]);
  await list.getByRole('checkbox', { name: 'Fatta: Misurare il soffitto del bagno' }).click();
  await expect(list).toContainText('2 da fare');
  await expect(line(page, 'Misurare').getByRole('checkbox')).toBeChecked();
  await line(page, 'Misurare').getByRole('checkbox').click();
  await expect(list).toContainText('3 da fare');
  await list.getByRole('textbox', { name: 'Nuova attività' }).fill('Comprare il nastro');
  await page.keyboard.press('Enter');
  expect((await lines(page)).at(-1)).toBe('task:Comprare il nastro');
  await list.getByRole('button', { name: 'Scadenza: Comprare il nastro' }).click();
  const dialog = page.getByRole('dialog', { name: 'Scadenza e persona' });
  await dialog.getByRole('button', { name: 'Domani' }).click();
  await dialog.getByLabel('Ora').fill('08:30');
  await dialog.getByLabel('Chi la fa').selectOption('Sara Prova');
  await dialog.getByRole('button', { name: 'Salva' }).click();
  await expect(line(page, 'Comprare')).toContainText('Domani alle 08:30');
  await expect(line(page, 'Comprare')).toContainText('Sara Prova');
  // From the list to the place in the page.
  await list.getByRole('button', { name: /^Portare i campioni/ }).click();
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type(' chiari');
  await expect(list).toContainText('Portare i campioni di colore chiari');
  await expect(area(page).getByText('Salvato')).toBeVisible();
});

test('the lines move with the grip and are deleted from the menu', async ({ page, isMobile }) => {
  test.skip(!!isMobile || page.viewportSize()!.width < 768, 'the grip is for the mouse');
  await page.goto(demo);
  await expect(editor(page)).toBeVisible();
  await line(page, 'Il gatto').hover();
  await line(page, 'Il gatto').locator('.note-line__grip').hover();
  await page.mouse.down();
  const box = (await line(page, 'Conosciuta').boundingBox())!;
  await page.mouse.move(box.x + 60, box.y + 4, { steps: 8 });
  await expect(area(page).locator('.note-editor__drop')).toBeVisible();
  await page.mouse.up();
  expect((await lines(page))[0]).toMatch(/^bullet:Il gatto/);
  await line(page, 'Il gatto').locator('.note-line__text').click();
  await tools(page).getByRole('button', { name: 'Altre azioni sulla riga' }).click();
  await page.getByRole('menuitem', { name: 'Elimina riga' }).click();
  expect((await lines(page))[0]).toMatch(/^text:Conosciuta/);
  await tools(page).getByRole('button', { name: 'Annulla' }).click();
  expect((await lines(page))[0]).toMatch(/^bullet:Il gatto/);
});

test('text and lists pasted from other programs become lines of the page', async ({ page }) => {
  await page.goto(demo + '&notes=empty');
  await editor(page).click();
  const paste = (type: string, data: string) => editor(page).evaluate((node, [type, data]) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData(type, data);
    node.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  }, [type, data]);
  await paste('text/plain', 'Cucina\n- lavabile\n- [x] foto fatte');
  expect(await lines(page)).toEqual(['text:Cucina', 'bullet:lavabile', 'task:foto fatte']);
  await expect(area(page).getByRole('checkbox')).toBeChecked();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await paste('text/html', '<h2>Salotto</h2><ol><li><p>bianco <b>caldo</b></p></li><li>grigio</li></ol><p><a href="javascript:alert(1)">x</a><script>1</script></p>');
  expect((await lines(page)).slice(3)).toEqual(['heading:Salotto', 'number:bianco caldo', 'number:grigio', 'text:x']);
  await expect(area(page).getByRole('link')).toHaveCount(0);
});

test('the page is saved on the device while writing; without the server table nothing is shown', async ({ page }) => {
  await page.goto('/tests/visual/mount.html?view=client');
  await expect(page.getByRole('region', { name: 'Dati del cliente' })).toBeVisible();
  await expect(area(page)).toHaveCount(0);
  await expect(tasks(page)).toHaveCount(0);
  await page.goto('/tests/visual/mount.html?view=client&notes=1');
  await editor(page).click();
  await page.keyboard.press('ControlOrMeta+b');
  await page.keyboard.type('Citofono');
  await page.keyboard.press('ControlOrMeta+b');
  await page.keyboard.type(' rotto');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('[] Chiamare al telefono');
  await expect(area(page).getByText('Salvato')).toBeVisible();
  await page.reload();
  await expect(editor(page)).toBeVisible();
  await expect.poll(() => lines(page)).toEqual(['text:Citofono rotto', 'text:', 'task:Chiamare al telefono']);
  await expect(area(page).locator('strong')).toHaveText('Citofono');
  // Leaving the page right after the last key loses nothing.
  await line(page, 'Citofono').locator('.note-line__text').click();
  await page.keyboard.press('End');
  await page.keyboard.type(', bussare');
  await page.getByRole('heading', { level: 1 }).click();
  await expect(area(page).getByText('Salvato')).toBeVisible();
  await page.reload();
  await expect.poll(async () => (await lines(page))[0]).toBe('text:Citofono rotto, bussare');
});
