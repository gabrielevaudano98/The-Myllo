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
      const panel = element.closest('.pdf-preview-panel')!.getBoundingClientRect();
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
          const download = dialog.getByRole('button', { name: 'Scarica', exact: true });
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
  await dialog.getByRole('button', { name: 'Scarica', exact: true }).click();
  const output = page.getByTestId('pdf-action-result');
  await expect(output).toHaveText(JSON.stringify({ downloaded: 1, sent: 0, lastFilename: 'esempio.pdf' }));

  // Capture the anchor opened by the existing print behavior without opening
  // a native print UI or loading a provider.
  await page.evaluate(() => {
    document.addEventListener('click', event => {
      const a = event.target instanceof HTMLAnchorElement ? event.target : null;
      if (a?.href.startsWith('blob:') && a.target === '_blank') {
        event.preventDefault();
        document.body.dataset.printedBlob = a.href;
      }
    }, true);
    // handlePrint clicks a detached anchor: probe that equivalent code path.
    const original = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function() {
      if (this.href.startsWith('blob:') && this.target === '_blank') {
        document.body.dataset.printedBlob = this.href;
        return;
      }
      original.call(this);
    };
  });
  await dialog.getByRole('button', { name: 'Apri per stampare' }).click();
  const blobUrl = await dialog.getByRole('link', { name: fallbackName }).getAttribute('href');
  expect(await page.locator('body').getAttribute('data-printed-blob')).toBe(blobUrl);
  await dialog.getByRole('button', { name: 'Invia email', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Invio…' })).toBeDisabled();
  await expect(output).toHaveText(JSON.stringify({ downloaded: 1, sent: 1, lastFilename: 'esempio.pdf' }));
  await expect(dialog.getByRole('button', { name: 'Invia email', exact: true })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Chiudi anteprima' }).click();
  await expect(page.getByRole('button', { name: triggerName })).toBeFocused();

  const missing = await openPreview(page, 'missing', false, 100);
  await expect(missing.getByRole('button', { name: 'Invia email', exact: true })).toBeDisabled();
  await expect(output).toHaveText(JSON.stringify({ downloaded: 0, sent: 0, lastFilename: '' }));

  await page.goto(`${fixture}?saveError=1`);
  await page.getByRole('button', { name: triggerName }).click();
  await page.getByRole('dialog', { name: previewName }).getByRole('button', { name: 'Scarica' }).click();
  await expect(page.getByRole('alert')).toHaveText('Impossibile scaricare il PDF. Riprova.');
});
