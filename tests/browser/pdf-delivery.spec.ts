import { expect, test, type Page, type Locator } from '@playwright/test';

const fixture = '/tests/visual/pdf.html';
const triggerName = 'Apri anteprima PDF';
const previewName = 'Anteprima preventivo';
const fallbackName = 'apri il PDF in una nuova scheda';

test.beforeEach(async ({ context }) => {
  // Synthetic PDF and local Vite assets only; deny every provider/API request.
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    return url.protocol === 'blob:' || url.protocol === 'data:' ||
      (url.hostname === '127.0.0.1' && !url.pathname.startsWith('/api/')) ? route.continue() : route.abort();
  });
});

async function openPreview(page: Page, email: 'present' | 'missing', dark: boolean, textScale: 100 | 200) {
  await page.goto(`${fixture}?email=${email}`);
  if (dark) await page.getByRole('button', { name: 'Cambia tema' }).click();
  if (textScale === 200) await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  await page.getByRole('button', { name: triggerName }).click();
  const dialog = page.getByRole('dialog', { name: previewName });
  await expect(dialog.getByRole('link', { name: fallbackName })).toBeVisible();
  await page.evaluate(async () => { await document.fonts.ready; });
  return dialog;
}

async function assertReachableControls(dialog: Locator) {
  const buttons = dialog.getByRole('button');
  expect(await buttons.count()).toBe(4);
  for (const button of await buttons.all()) {
    await button.scrollIntoViewIfNeeded();
    const box = await button.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
    // Check geometry and each word's line rectangles rather than merely
    // inspecting page scroll width (overflow-x clipping can mask broken text).
    const result = await button.evaluate(element => {
      const bound = element.getBoundingClientRect();
      const panel = element.closest('.ui-dialog')!.getBoundingClientRect();
      const span = element.querySelector('span');
      const words: { word: string; fragments: number; contained: boolean }[] = [];
      if (span?.firstChild?.nodeType === Node.TEXT_NODE) {
        const node = span.firstChild;
        const text = node.textContent || '';
        for (const match of text.matchAll(/\S+/g)) {
          const range = document.createRange();
          range.setStart(node, match.index!);
          range.setEnd(node, match.index! + match[0].length);
          const rects = [...range.getClientRects()];
          words.push({ word: match[0], fragments: rects.length,
            contained: rects.every(rect => rect.left >= bound.left - 1 && rect.right <= bound.right + 1) });
        }
      }
      return { buttonText: element.textContent, words,
        contained: bound.left >= panel.left && bound.right <= panel.right && bound.left >= 0 && bound.right <= innerWidth,
        scroll: document.documentElement.scrollWidth <= innerWidth };
    });
    expect(result.contained, result.buttonText || 'close').toBe(true);
    expect(result.scroll).toBe(true);
    for (const word of result.words) {
      expect(word.fragments, word.word).toBe(1);
      expect(word.contained, word.word).toBe(true);
    }
  }
}

for (const dark of [false, true]) {
  for (const textScale of [100, 200] as const) {
    test(`delivery controls stay readable and reachable – ${dark ? 'dark' : 'light'}, text ${textScale}%`, async ({ page }, testInfo) => {
      test.setTimeout(90_000);
      // The standard browser projects use 320/390/1280. Add 768 and
      // 1440 in the desktop project without modifying shared config.
      const widths = testInfo.project.name === 'desktop' ? [768, 1440] : [page.viewportSize()!.width];
      for (const width of widths) {
        await page.setViewportSize({ width, height: width === 320 ? 740 : width === 390 ? 844 : 900 });
        for (const email of ['present', 'missing'] as const) {
          const dialog = await openPreview(page, email, dark, textScale);
          const send = dialog.getByRole('button', { name: 'Invia email', exact: true });
          if (email === 'present') {
            await expect(send).toBeEnabled();
            await expect(dialog.getByRole('status')).toContainText('cliente@example.com');
          } else {
            await expect(send).toBeDisabled();
            await expect(dialog.getByRole('status')).toContainText('aggiungi un indirizzo email');
          }
          await assertReachableControls(dialog);
          // At 200% text a small phone can scroll the dialog to the document
          // instead of losing the preview region behind the toolbar.
          const frame = dialog.getByTitle('Anteprima preventivo');
          await frame.scrollIntoViewIfNeeded();
          expect((await frame.boundingBox())!.height).toBeGreaterThan(0);
          // Focus from the close control must reach the visible button, with
          // an actual rendered outline, and reverse navigation must cycle.
          const close = dialog.getByRole('button', { name: 'Chiudi anteprima' });
          await close.focus();
          await page.keyboard.press('Tab');
          const download = dialog.getByRole('button', { name: 'Scarica PDF', exact: true });
          await expect(download).toBeFocused();
          expect(await download.evaluate(el => getComputedStyle(el).outlineStyle)).toBe('solid');
          await page.keyboard.press('Shift+Tab');
          await expect(close).toBeFocused();
          await page.keyboard.press('Shift+Tab');
          await expect(dialog.getByRole('link', { name: fallbackName })).toBeFocused();
          await page.keyboard.press('Tab');
          await expect(close).toBeFocused();
          await page.screenshot({ path: testInfo.outputPath(`pdf-delivery-${width}-${dark ? 'dark' : 'light'}-${textScale}-${email}.png`) });
          await page.keyboard.press('Escape');
          await expect(dialog).not.toBeVisible();
          await expect(page.getByRole('button', { name: triggerName })).toBeFocused();
        }
      }
    });
  }
}

test('delivery actions keep their behavior, missing email prevents sending, and download errors remain visible', async ({ page }) => {
  const dialog = await openPreview(page, 'present', false, 100);
  await dialog.getByRole('button', { name: 'Scarica PDF', exact: true }).click();
  const output = page.getByTestId('pdf-action-result');
  await expect(output).toHaveText(JSON.stringify({ downloaded: 1, sent: 0, lastFilename: 'esempio.pdf', savedEmails: 0 }));

  // Printing only opens the blob in a new tab; it must not generate, send or download.
  await page.evaluate(() => {
    (window as any).__opened = [];
    window.open = ((url: string) => { (window as any).__opened.push(url); return { opener: null } as any; }) as any;
  });
  await dialog.getByRole('button', { name: 'Stampa' }).click();
  const blobUrl = await dialog.getByRole('link', { name: fallbackName }).getAttribute('href');
  expect(await page.evaluate(() => (window as any).__opened)).toEqual([blobUrl]);
  await expect(dialog).toContainText('Stampa del visualizzatore');
  await expect(output).toHaveText(JSON.stringify({ downloaded: 1, sent: 0, lastFilename: 'esempio.pdf', savedEmails: 0 }));
  await dialog.getByRole('button', { name: 'Invia email', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Invio…' })).toBeDisabled();
  await expect(output).toHaveText(JSON.stringify({ downloaded: 1, sent: 1, lastFilename: 'esempio.pdf', savedEmails: 0 }));
  await expect(dialog.getByRole('button', { name: 'Invia email', exact: true })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Chiudi anteprima' }).click();
  await expect(page.getByRole('button', { name: triggerName })).toBeFocused();

  const missing = await openPreview(page, 'missing', false, 100);
  await expect(missing.getByRole('button', { name: 'Invia email', exact: true })).toBeDisabled();
  await expect(output).toHaveText(JSON.stringify({ downloaded: 0, sent: 0, lastFilename: '', savedEmails: 0 }));

  await page.goto(`${fixture}?saveError=1`);
  await page.getByRole('button', { name: triggerName }).click();
  await page.getByRole('dialog', { name: previewName }).getByRole('button', { name: 'Scarica PDF' }).click();
  await expect(page.getByRole('alert')).toHaveText('Impossibile scaricare il PDF. Riprova.');
});

test('blocked popup shows a message and keeps download available', async ({ page }) => {
  const dialog = await openPreview(page, 'present', false, 100);
  await page.evaluate(() => { window.open = (() => null) as any; });
  await dialog.getByRole('link', { name: fallbackName }).click();
  await expect(dialog.getByRole('alert')).toContainText('bloccato');
  await dialog.getByRole('button', { name: 'Stampa' }).click();
  await expect(dialog.getByRole('alert')).toContainText('bloccato');
  await dialog.getByRole('button', { name: 'Scarica PDF', exact: true }).click();
  await expect(page.getByTestId('pdf-action-result')).toContainText('"downloaded":1');
});

test('embedded viewer failure keeps Apri PDF and Scarica available', async ({ page }) => {
  const dialog = await openPreview(page, 'present', false, 100);
  await dialog.locator('iframe').evaluate(frame => frame.dispatchEvent(new Event('error')));
  await expect(dialog.getByRole('alert')).toContainText('non riesce a mostrare il PDF');
  await expect(dialog.getByRole('link', { name: fallbackName })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Scarica PDF', exact: true })).toBeEnabled();
});

test('«Opzioni PDF» and «Cambia aspetto» appear in the preview only when the screen offers them', async ({ page }) => {
  const plain = await openPreview(page, 'present', false, 100);
  for (const name of ['Opzioni PDF', 'Cambia aspetto']) await expect(plain.getByRole('button', { name })).toHaveCount(0);
  await page.goto(`${fixture}?extras=1`);
  await page.getByRole('button', { name: triggerName }).click();
  const dialog = page.getByRole('dialog', { name: previewName });
  await dialog.getByRole('button', { name: 'Opzioni PDF' }).click();
  await dialog.getByRole('button', { name: 'Cambia aspetto' }).click();
  await expect(page.getByTestId('pdf-extras')).toHaveText('options appearance');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

// #93: add a missing email from the preview without leaving it or sending anything.
test('missing email can be added in the preview: invalid, cancel, offline and success never send', async ({ page, context }) => {
  await page.goto(`${fixture}?email=missing&addEmail=1`);
  await page.getByRole('button', { name: triggerName }).click();
  const dialog = page.getByRole('dialog', { name: previewName });
  const frameSrc = await dialog.locator('iframe').getAttribute('src');
  const output = page.getByTestId('pdf-action-result');
  const send = dialog.getByRole('button', { name: 'Invia email', exact: true });
  await expect(send).toBeDisabled();

  // Cancel (button and Escape) keeps the preview open.
  await dialog.getByRole('button', { name: 'Aggiungi email' }).click();
  await dialog.getByRole('button', { name: 'Annulla' }).click();
  await expect(dialog.getByRole('button', { name: 'Aggiungi email' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Aggiungi email' }).click();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Email del cliente')).toHaveCount(0);

  // Wrong address is rejected and nothing is saved.
  await dialog.getByRole('button', { name: 'Aggiungi email' }).click();
  await dialog.getByLabel('Email del cliente').fill('mario@');
  await dialog.getByRole('button', { name: 'Salva email' }).click();
  await expect(dialog.getByRole('alert')).toContainText('non valido');
  await expect(output).toContainText('"savedEmails":0');

  // Offline: saved on the device, still no send.
  await context.setOffline(true);
  await dialog.getByLabel('Email del cliente').fill('nuovo@example.com');
  await page.evaluate(() => Object.defineProperty(navigator, 'onLine', { value: false, configurable: true }));
  await dialog.getByRole('button', { name: 'Salva email' }).click();
  await expect(dialog).toContainText('salvata sul dispositivo');
  await expect(dialog).toContainText('Destinatario: nuovo@example.com.');
  await context.setOffline(false);

  // Same preview, same PDF, send only on explicit action.
  expect(await dialog.locator('iframe').getAttribute('src')).toBe(frameSrc);
  await expect(output).toHaveText(JSON.stringify({ downloaded: 0, sent: 0, lastFilename: '', savedEmails: 1 }));
  await expect(send).toBeEnabled();
  await expect(dialog.getByRole('button', { name: 'Scarica PDF', exact: true })).toBeEnabled();
});

test('email save failure keeps the form and the preview', async ({ page }) => {
  await page.goto(`${fixture}?email=missing&addEmail=fail`);
  await page.getByRole('button', { name: triggerName }).click();
  const dialog = page.getByRole('dialog', { name: previewName });
  await dialog.getByRole('button', { name: 'Aggiungi email' }).click();
  await dialog.getByLabel('Email del cliente').fill('nuovo@example.com');
  await dialog.getByRole('button', { name: 'Salva email' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Non è stato possibile salvare');
  await expect(dialog.getByLabel('Email del cliente')).toHaveValue('nuovo@example.com');
  await expect(dialog.getByRole('button', { name: 'Invia email', exact: true })).toBeDisabled();
});

// #118/#81: photo selection, order and missing-photo handling in the PDF options dialog.
const imagesFixture = '/tests/visual/pdf-images.html';
const generated = async (page: Page) => {
  await expect(page.getByTestId('result')).not.toBeEmpty({ timeout: 30_000 });
  return JSON.parse(await page.getByTestId('result').innerText()) as { pages: number; widths: number[] };
};

test('photos can be excluded and reordered; the PDF has exactly the chosen photos in order', async ({ page }) => {
  await page.goto(`${imagesFixture}?scenario=three`);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByTestId('pdf-images-count')).toContainText('3 foto verranno incluse su 3');
  await dialog.getByRole('checkbox', { name: 'Includi Foto due (Ambiente A)' }).uncheck();
  await expect(dialog.getByTestId('pdf-images-count')).toContainText('2 foto verranno incluse su 3');
  await expect(dialog.getByTestId('pdf-images-summary-room:A')).toContainText('1 escluse');
  // Invert the two remaining photos (Foto tre moves above Foto uno).
  await dialog.getByRole('button', { name: 'Sposta su Foto tre' }).click();
  await dialog.getByRole('button', { name: 'Sposta su Foto tre' }).click();
  await dialog.getByRole('button', { name: 'Crea il PDF' }).click();
  const out = await generated(page);
  expect(out.widths).toEqual([33, 31]);
});

test('missing and unreadable photos are counted and need an explicit choice; no photos means no attachments page', async ({ page }) => {
  await page.goto(`${imagesFixture}?scenario=broken`);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByTestId('pdf-images-problems')).toContainText('2 foto non sono disponibili');
  await expect(dialog.getByTestId('pdf-images-summary-room:A')).toContainText('2 mancanti o illeggibili');
  await expect(dialog.getByTestId('pdf-images-count')).toContainText('1 foto verrà inclusa su 3');
  await expect(dialog.getByRole('button', { name: 'Crea il PDF' })).toBeDisabled();
  await dialog.getByRole('checkbox', { name: 'Genera il PDF senza queste foto' }).check();
  await dialog.getByRole('button', { name: 'Crea il PDF' }).click();
  const withPhotos = await generated(page);
  expect(withPhotos.widths).toEqual([31]);

  await page.goto(`${imagesFixture}?scenario=none`);
  await expect(page.getByTestId('pdf-images-empty')).toContainText('non avrà la pagina degli allegati');
  await page.getByRole('button', { name: 'Crea il PDF' }).click();
  const none = await generated(page);
  expect(none.widths).toEqual([]);
  expect(none.pages).toBeLessThan(withPhotos.pages);
});
