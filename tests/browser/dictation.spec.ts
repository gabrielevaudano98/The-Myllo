import { expect, test, type Page } from '@playwright/test';

const demo = '/tests/visual/client-archive.html?demo&sheet=d1';
const area = (page: Page) => page.getByRole('region', { name: 'Note' });
const lines = (page: Page) => area(page).locator('.note-line__text').allTextContents();
type Mic = { onstart(): void; onend(): void; onerror(event: { error: string }): void; onresult(event: unknown): void };
type Scope = typeof window & { mic: Mic };
const say = (page: Page, text: string, isFinal = true) => page.evaluate(([text, isFinal]) => {
  (window as unknown as Scope).mic.onresult({ resultIndex: 0, results: [{ isFinal, 0: { transcript: text } }] });
}, [text, isFinal] as const);

test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return (['blob:', 'data:'].includes(url.protocol) || url.hostname === '127.0.0.1') ? route.continue() : route.abort();
  });
});

async function withMicrophone(page: Page, start = 'this.onstart()') {
  await page.addInitScript(`window.SpeechRecognition = window.webkitSpeechRecognition = class {
    start() { window.mic = this; setTimeout(() => { ${start} }); }
    stop() { setTimeout(() => this.onend()); }
    abort() {}
  };`);
}

test('what is said is written where the caret is, and can be undone', async ({ page }) => {
  await withMicrophone(page);
  await page.goto(demo + '&notes=empty');
  const box = area(page).getByRole('textbox', { name: 'Note' });
  await area(page).getByRole('button', { name: 'Detta' }).click();
  await expect(area(page).getByRole('button', { name: 'Ferma' })).toHaveAttribute('aria-pressed', 'true');
  await expect(area(page)).toContainText('non da Myllo');
  await say(page, 'vuole il bianco', false);
  await expect(area(page).locator('.note-dictation')).toContainText('vuole il bianco');
  expect(await lines(page)).toEqual(['']);
  await say(page, 'vuole il bianco caldo');
  expect(await lines(page)).toEqual(['Vuole il bianco caldo']);
  await area(page).getByRole('button', { name: 'Ferma' }).click();
  await expect(area(page).getByRole('button', { name: 'Detta' })).toBeVisible();
  await expect(area(page).locator('.note-dictation')).toHaveCount(0);

  // With the caret inside a line, the words go there.
  await box.click();
  // Just after a click the editor sets its own caret again: a person is slower than that.
  await expect(async () => {
    await page.keyboard.press('Home');
    await page.waitForTimeout(80);
    expect(await page.evaluate(() => getSelection()!.anchorOffset)).toBe(0);
  }).toPass();
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
  await area(page).getByRole('button', { name: 'Detta' }).click();
  await say(page, 'sempre');
  expect(await lines(page)).toEqual(['Vuole sempre il bianco caldo']);
  await area(page).getByRole('button', { name: 'Ferma' }).click();
  await box.focus();
  await page.keyboard.press('ControlOrMeta+z');
  expect(await lines(page)).toEqual(['Vuole il bianco caldo']);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});

test('a page already written gets a new line at the end', async ({ page }) => {
  await withMicrophone(page);
  await page.goto(demo);
  await area(page).getByRole('button', { name: 'Detta' }).click();
  const before = await lines(page);
  await say(page, 'citofono rotto');
  expect(await lines(page)).toEqual([...before, 'Citofono rotto']);
});

test('a blocked microphone and a browser that cannot listen say what to do', async ({ page }) => {
  await withMicrophone(page, "this.onerror({ error: 'not-allowed' }); this.onend()");
  await page.goto(demo);
  await area(page).getByRole('button', { name: 'Detta' }).click();
  await expect(area(page)).toContainText('Il microfono è bloccato.');
  await page.addInitScript(() => { Object.assign(window, { SpeechRecognition: undefined, webkitSpeechRecognition: undefined }); });
  await page.reload();
  await area(page).getByRole('button', { name: 'Detta' }).click();
  await expect(area(page).locator('.note-dictation__message')).toContainText(/dettatura|tastiera|dettare/);
  await expect(area(page).getByRole('textbox', { name: 'Note' })).toBeFocused();
});
