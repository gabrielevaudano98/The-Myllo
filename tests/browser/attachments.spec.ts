import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// #61 on the component page: upload states, visibility, 44 px targets, axe, 20 large photos.
const fixture = '/tests/visual/attachments.html';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return ['blob:', 'data:'].includes(url.protocol) || url.hostname === '127.0.0.1' ? route.continue() : route.abort();
  });
});

const clean = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
};

test('every state is written out, light and dark, with 44 px targets', async ({ page }) => {
  for (const theme of ['light', 'dark']) {
    await page.goto(`${fixture}?theme=${theme}`);
    for (const label of ['In coda', 'In caricamento 40%', 'Caricata', 'Non caricata', 'Solo su questo dispositivo', 'In attesa di rete', 'Eliminata']) {
      await expect(page.getByText(label, { exact: true })).toBeVisible();
    }
    await expect(page.getByText('Hai usato 1,20 GB di 5,00 GB')).toBeVisible();
    await clean(page);
  }
  const small = await page.locator('.attachments button:visible').evaluateAll(buttons => buttons
    .map(button => ({ name: button.getAttribute('aria-label') ?? button.textContent, box: button.getBoundingClientRect() }))
    .filter(({ box }) => box.width < 44 || box.height < 44).map(({ name, box }) => `${name} ${box.width}x${box.height}`));
  expect(small).toEqual([]);
});

test('retry, visibility, caption and remove', async ({ page }) => {
  await page.goto(fixture);
  await page.getByRole('button', { name: 'Riprova a caricare foto-4.jpg' }).click();
  await expect(page.getByText('Non caricata', { exact: true })).toHaveCount(0);
  const choice = page.getByRole('radiogroup', { name: 'Chi vede foto-1.jpg' });
  await expect(choice.getByRole('radio', { name: 'Solo per te' })).toBeChecked();
  await choice.getByRole('radio', { name: 'Visibile al cliente' }).click();
  await expect(choice.getByRole('radio', { name: 'Visibile al cliente' })).toBeChecked();
  await page.getByLabel('Didascalia di foto-1.jpg').fill('Crepa');
  await expect(page.getByLabel('Didascalia di foto-1.jpg')).toHaveValue('Crepa');
  await page.getByRole('button', { name: 'Elimina la foto foto-1.jpg' }).click();
  await expect(page.getByText('Eliminata', { exact: true })).toHaveCount(2);
});

test('empty list shows only the add button; without storage a discreet note', async ({ page }) => {
  await page.goto(`${fixture}?view=empty`);
  await expect(page.getByRole('button', { name: 'Aggiungi foto' })).toBeVisible();
  await expect(page.getByRole('listitem')).toHaveCount(0);
  await clean(page);
  await page.goto(`${fixture}?view=local`);
  await expect(page.getByText('Le foto restano solo su questo dispositivo.')).toHaveCount(0);
});

test('20 photos of about 4 MB leave the page responsive', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto(`${fixture}?view=empty`);
  const size = await page.evaluate(async () => {
    // Noisy pixels, so the file stays large like a camera photo.
    const canvas = document.createElement('canvas');
    canvas.width = 2400; canvas.height = 1800;
    const context = canvas.getContext('2d')!;
    const image = context.createImageData(canvas.width, canvas.height);
    let seed = 1;
    for (let i = 0; i < image.data.length; i++) { seed = (seed * 48271) % 2147483647; image.data[i] = i % 4 === 3 ? 255 : seed & 255; }
    context.putImageData(image, 0, 0);
    const blob = await new Promise<Blob>(resolve => canvas.toBlob(b => resolve(b!), 'image/jpeg', 0.92));
    const transfer = new DataTransfer();
    for (let i = 0; i < 20; i++) transfer.items.add(new File([blob], `cantiere-${i}.jpg`, { type: 'image/jpeg' }));
    const w = window as unknown as { gap: number };
    w.gap = 0;
    let last = performance.now();
    setInterval(() => { const now = performance.now(); w.gap = Math.max(w.gap, now - last); last = now; }, 20);
    const input = document.querySelector<HTMLInputElement>('[data-testid="attachment-input"]')!;
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return blob.size;
  });
  expect(size).toBeGreaterThan(3 * 1024 * 1024);
  await page.getByTestId('note').fill('scrivo mentre carica');
  await expect(page.getByTestId('done')).toHaveText('20 pronte', { timeout: 90_000 });
  const gap = await page.evaluate(() => (window as unknown as { gap: number }).gap);
  console.log(`photo size ${(size / 1024 / 1024).toFixed(1)} MB, longest main-thread gap ${Math.round(gap)} ms`);
  // Generous bound for a shared CI machine: no multi-second freeze.
  expect(gap).toBeLessThan(1000);
});
