import { expect, test, type Page } from '@playwright/test';
import { mockSyntheticAccount, openSyntheticApp } from './synthetic-account';

// Ready texts placed before the costs or at the end, formatted texts with links and images,
// a paint that is not in the list, before/after photos, a new customer without losing the quote.
// Synthetic fixtures only; no network beyond the dev server.
test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
    if (url.origin === baseURL && !url.pathname.startsWith('/api/')) return route.continue();
    return route.abort();
  });
});

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const storedModules = async (page: Page) => JSON.parse(await page.getByTestId('stored-modules').textContent() || '[]') as { title: string; content: string; place?: string }[];
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

async function newText(page: Page, title: string) {
  await page.getByRole('button', { name: 'Scrivi un testo nuovo' }).click();
  await page.getByRole('textbox', { name: 'Titolo del testo' }).fill(title);
}

test('a ready text is placed before the costs or at the end, from the row and while writing it', async ({ page }) => {
  await page.goto('/tests/visual/quote.html?modules=1');
  await page.getByRole('navigation', { name: 'Fasi del preventivo' }).getByRole('button', { name: /Documento/ }).click();
  const start = page.getByRole('region', { name: 'Prima dei costi' });
  const end = page.getByRole('region', { name: 'Alla fine' });
  await expect(start).toContainText('Nessun testo qui');
  await newText(page, 'Garanzia');
  await page.getByRole('button', { name: 'Conferma testo' }).click();
  await expect(start.getByRole('button', { name: 'Modifica Garanzia' })).toBeVisible();

  await start.getByRole('button', { name: 'Altre azioni per Garanzia' }).click();
  await page.getByRole('menuitem', { name: 'Metti alla fine' }).click();
  await expect(end.getByRole('button', { name: 'Altre azioni per Garanzia' })).toBeFocused();
  await expect(start).toContainText('Nessun testo qui');
  await expect.poll(() => storedModules(page)).toMatchObject([{ title: 'Garanzia', place: 'end' }]);

  await end.getByRole('button', { name: 'Modifica Garanzia' }).click();
  await page.getByRole('radiogroup', { name: 'Dove va nel PDF' }).getByRole('radio', { name: 'Prima dei costi' }).click();
  await page.getByRole('button', { name: 'Conferma testo' }).click();
  await expect(start.getByRole('button', { name: 'Modifica Garanzia' })).toBeVisible();
  await expect.poll(async () => (await storedModules(page))[0].place).toBeUndefined();
  await noOverflow(page);
});

test('the real pages are the editor: a tap opens a text, a drag moves it, «+ Testo» writes one there', async ({ page }) => {
  await page.goto('/tests/visual/mount.html?shell&commerce=1&catalog=1&demo=interni');
  await page.getByRole('navigation', { name: 'Fasi del preventivo' }).getByRole('button', { name: /Documento/ }).click();
  const sheet = page.locator('.doc-paper');
  const text = (id = '') => sheet.locator(`.doc-block--text${id}`);
  await expect(sheet.locator('.doc-page')).toHaveCount(2);
  await expect(text()).toHaveCount(2);
  const names = () => page.locator('.quote-module__open').evaluateAll(list => list.map(row => row.textContent!.slice(1)));
  const [first, second] = await names();

  // The drag: below the second text, before the costs.
  // In the middle of the screen: near the edges the pages scroll by themselves.
  await text().nth(1).evaluate(node => node.scrollIntoView({ block: 'center' }));
  const grip = (await sheet.locator('.doc-block__grip').first().boundingBox())!;
  const lower = (await text().nth(1).boundingBox())!;
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + 30, lower.y + lower.height + 4, { steps: 6 });
  await expect(sheet.locator('.doc-drop')).toBeVisible();
  await page.mouse.up();
  await expect.poll(names).toEqual([second, first]);

  // A tap opens the text in the panel and shows where it is on the page.
  await text().first().locator('.doc-block__open').click();
  await expect(page.getByRole('textbox', { name: 'Titolo del testo' })).toBeVisible();
  await expect(sheet.locator('[data-current]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Annulla', exact: true }).click();

  await sheet.locator('.doc-add').first().click();
  await page.getByRole('textbox', { name: 'Titolo del testo' }).fill('Orari di cantiere');
  await page.getByRole('button', { name: 'Conferma testo' }).click();
  await expect(page.getByRole('region', { name: 'Prima dei costi' })).toContainText('Orari di cantiere');
  await expect(text()).toHaveCount(3);
  await sheet.getByRole('button', { name: 'Ingrandisci' }).click();
  await noOverflow(page);
});

test('links, numbered lists and images are written into a text and can be changed', async ({ page }) => {
  await page.goto('/tests/visual/quote.html?modules=1');
  await page.getByRole('navigation', { name: 'Fasi del preventivo' }).getByRole('button', { name: /Documento/ }).click();
  await newText(page, 'Materiali');
  const editor = page.getByRole('textbox', { name: 'Testo', exact: true });
  const tools = page.getByRole('toolbar', { name: 'Formattazione: Testo' });
  await editor.fill('Scheda tecnica');
  await editor.press('Control+a');
  await tools.getByRole('button', { name: 'Collegamento' }).click();
  const link = page.getByRole('dialog');
  await link.getByRole('textbox').first().fill('javascript:alert(1)');
  await link.getByRole('button', { name: 'Salva' }).or(link.getByRole('button', { name: /^Aggiungi/ })).click();
  await expect(link).toBeVisible();
  await expect(editor.locator('a')).toHaveCount(0);
  await link.getByRole('textbox').first().fill('example.com/scheda');
  await link.getByRole('button', { name: 'Salva' }).or(link.getByRole('button', { name: /^Aggiungi/ })).click();
  await expect(editor.locator('a')).toHaveAttribute('href', /^https:\/\/example\.com\/scheda/);

  await editor.press('End');
  await editor.press('Enter');
  await tools.getByRole('button', { name: 'Elenco numerato' }).click();
  await page.keyboard.type('Fondo');
  await expect(editor.locator('ol > li')).toHaveText('Fondo');

  await page.getByTestId('rich-text-image').first().setInputFiles({ name: 'campione.png', mimeType: 'image/png', buffer: PNG });
  const picture = page.getByRole('dialog');
  await picture.getByRole('radio', { name: 'Piccola' }).click();
  await picture.getByRole('button', { name: /^(Salva|Aggiungi|Inserisci)/ }).click();
  await expect(editor.locator('img')).toHaveAttribute('data-size', 'small');
  await page.getByRole('button', { name: 'Conferma testo' }).click();
  await expect.poll(async () => (await storedModules(page))[0]?.content).toMatch(/<a [^>]*href="https:\/\/example\.com\/scheda"[\s\S]*<ol>[\s\S]*<img [^>]*src="data:image\/(?:jpeg|png);base64,/);
});

test('the room keeps a paint written by hand and formatted notes, and compares before with after', async ({ page }) => {
  await page.goto('/tests/visual/mount.html?interni=1&catalog=1&painting=1');
  await page.getByRole('button', { name: 'Aggiungi stanza' }).click();
  await page.getByRole('textbox', { name: 'Nome stanza' }).fill('Studio');
  await page.getByRole('textbox', { name: /^Lunghezza/ }).fill('4');
  await page.getByRole('textbox', { name: /^Larghezza in metri/ }).first().fill('3');
  const paint = page.getByRole('group', { name: 'Pittura e prezzo' });
  await paint.getByLabel('Pittura', { exact: true }).selectOption({ label: 'Altra pittura, scrivi il nome' });
  await expect(paint.getByRole('textbox', { name: 'Nome della pittura' })).toBeFocused();
  await page.keyboard.type('Boero Superlativa');
  await expect(paint.getByRole('textbox', { name: /^Prezzo/ })).toHaveValue('9,5');
  await expect(paint.getByRole('button', { name: 'Salva nei miei prezzi' })).toBeVisible();

  await page.getByRole('button', { name: /Note e foto/ }).click();
  const note = page.getByRole('textbox', { name: 'Note interne' });
  await note.fill('Chiavi dal portiere');
  await note.press('Control+a');
  await page.getByRole('toolbar', { name: 'Formattazione: Note interne' }).getByRole('button', { name: 'Grassetto' }).click();

  const picked = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Foto prima' }).click();
  await (await picked).setFiles({ name: 'muro.png', mimeType: 'image/png', buffer: PNG });
  const compare = page.getByRole('region', { name: 'Prima e dopo' });
  await expect(compare.getByRole('img', { name: 'muro.png' })).toBeVisible();
  await expect(compare.getByRole('button', { name: /Manca la foto «dopo»/ })).toBeVisible();
  await noOverflow(page);

  await page.getByRole('button', { name: 'Salva stanza' }).click();
  await page.getByRole('button', { name: /^Studio/ }).click();
  await expect(paint.getByRole('textbox', { name: 'Nome della pittura' })).toHaveValue('Boero Superlativa');
  await expect(note.locator('strong')).toHaveText('Chiavi dal portiere');
  await expect(compare.getByRole('img', { name: 'muro.png' })).toBeVisible();
});

test('final notes keep the space being typed and their formatting', async ({ page }) => {
  await page.goto('/tests/visual/mount.html?shell&commerce=1&catalog=1&demo=interni');
  await page.getByRole('button', { name: /Documento/ }).first().click();
  const notes = page.getByRole('textbox', { name: 'Note per il cliente' });
  await expect(page.getByText(/Valgono per tutto il preventivo, non per una sola stanza/)).toBeVisible();
  await notes.fill('');
  await notes.click();
  await page.keyboard.type('Uno ', { delay: 30 });
  await page.waitForTimeout(400);
  await page.keyboard.type('due', { delay: 30 });
  await expect(notes).toHaveText('Uno due');
});

test('the title of a quote is changed on its row', async ({ page }) => {
  await page.goto('/tests/visual/client-archive.html?demo&view=quotes');
  const open = async () => {
    await page.getByRole('button', { name: 'Altre azioni per Facciata e balconi' }).click();
    await page.getByRole('menuitem', { name: 'Rinomina preventivo' }).click();
  };
  await open();
  const title = page.locator('[data-quote-id="d2a"]').getByRole('textbox');
  await expect(title).toBeFocused();
  await title.fill('Altro');
  await title.press('Escape');
  await expect(page.getByTestId('created')).toHaveText('');
  await open();
  await title.fill('Facciata nord');
  await title.press('Enter');
  await expect(page.getByTestId('created')).toHaveText('rename:d2:d2a:Facciata nord');
  await noOverflow(page);
});

test('a quote waiting for its new customer comes back with what was chosen', async ({ page, baseURL }) => {
  await mockSyntheticAccount(page, baseURL);
  await openSyntheticApp(page, '/#/preventivi');
  await page.locator('#new-quote-action').first().click();
  const sheet = page.getByRole('dialog', { name: 'Nuovo preventivo' });
  await sheet.getByRole('radio', { name: /Esterni/ }).click();
  await sheet.getByRole('button', { name: 'Aggiungi nuovo cliente' }).click();
  await expect(page).toHaveURL(/clienti\/nuovo/);
  await expect(page.getByRole('button', { name: 'Torna al preventivo da fare' })).toBeVisible();
  await page.getByRole('textbox', { name: /Nome/ }).first().fill('Cliente Sintetico Nuovo');
  await page.getByRole('button', { name: 'Salva e torna al preventivo' }).click();
  await expect(page).toHaveURL(/#\/preventivi$/);
  await expect(sheet).toContainText('Cliente Sintetico Nuovo');
  await expect(sheet.getByRole('radio', { name: /Esterni/ })).toBeChecked();
});
