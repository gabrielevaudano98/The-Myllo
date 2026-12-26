import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Home «Da fare» and the three numbers (#64, #66) on the synthetic fixture: no auth, no network.
const fixture = '/tests/visual/home.html';
const tab = (page: Page, name: RegExp) => page.getByRole('tab', { name });
const panel = (page: Page, name: RegExp) => page.getByRole('tabpanel', { name });
/** Tap on a tab, then wait for its section to stop in place. */
async function show(page: Page, name: RegExp) {
  await tab(page, name).click();
  await expect.poll(() => panel(page, name).evaluate(node => Math.round(node.getBoundingClientRect().left - node.parentElement!.getBoundingClientRect().left))).toBe(0);
}
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

test.beforeEach(async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
    if (url.origin === baseURL && !url.pathname.startsWith('/api/')) return route.continue();
    return route.abort();
  });
});

async function audit(page: Page) {
  await page.waitForTimeout(400);
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(violations, JSON.stringify(violations.map(v => [v.id, v.nodes.map(n => n.target.join(' '))]))).toEqual([]);
  const { content, viewport } = await page.evaluate(() => ({ content: document.documentElement.scrollWidth, viewport: window.innerWidth }));
  expect(content).toBeLessThanOrEqual(viewport + 1);
}

for (const theme of ['light', 'dark']) {
  test(`numbers and to-do, axe at 390px (${theme})`, async ({ page }) => {
    await page.goto(`${fixture}?todo=full&theme=${theme}`);
    await expect(tab(page, /^In attesa/)).toHaveText('In attesa 4');
    await expect(tab(page, /^Da fare/)).toHaveAttribute('aria-selected', 'true');
    // One list, most urgent first; the fourth row is behind «Mostra un altro».
    const rows = panel(page, /^Da fare/).locator('.home-todo__open');
    await expect(rows).toHaveText([/Email non arrivata/, /in ritardo di 2 giorni/, /Da richiamare oggi/]);
    await page.getByRole('button', { name: 'Mostra un altro' }).click();
    await expect(rows).toHaveCount(4);
    await expect(rows.last()).toBeFocused();
    await expect(rows.last()).toContainText('Scade tra 2 giorni');
    await audit(page);
    await show(page, /^In attesa/);
    await expect(panel(page, /^In attesa/)).toContainText('IVA esclusa');
    await expect(panel(page, /^In attesa/)).toContainText('IVA inclusa');
    await audit(page);
    for (const control of await page.locator('.home-tab, .home-todo__open, .home-todo .ui-menu > button, .home-todo__actions > *').all()) {
      const box = (await control.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    }
  });
}

test('a tab opens its list, a reminder can be set from it, a row opens the quote', async ({ page }) => {
  await page.goto(`${fixture}?todo=full`);
  const awaiting = panel(page, /^In attesa/);
  await show(page, /^In attesa/);
  await expect(tab(page, /^In attesa/)).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: /Ricordami di richiamare Dario Fittizio/ }).click();
  await page.getByRole('menuitem', { name: 'Richiamare tra 3 giorni' }).click();
  await expect(page.getByRole('button', { name: /Ricordami di richiamare Dario Fittizio/ })).toHaveCount(0);
  await expect(awaiting).toContainText('richiamo 17 dic');
  await awaiting.getByRole('button', { name: /Dario Fittizio/ }).click();
  await expect(page).toHaveURL(/q4/);
  // Back lands in the same section, not in the first one.
  await page.goBack();
  await expect(tab(page, /^In attesa/)).toHaveAttribute('aria-selected', 'true');
  await expect(awaiting.getByRole('button', { name: /^Dario Fittizio/ })).toBeInViewport();
});

test('«Fatto» and «Rimanda» remove the row', async ({ page }) => {
  await page.goto(`${fixture}?todo=full`);
  await expect(page.getByRole('link', { name: 'Chiama Anna Esempio' })).toHaveAttribute('href', 'tel:+390110000010');
  await page.getByRole('button', { name: 'Fatto: richiamo di Anna Esempio' }).click();
  await page.getByRole('button', { name: 'Altre azioni per il richiamo di Bruno Campione' }).click();
  await page.getByRole('menuitem', { name: 'Rimanda: scegli la data' }).click();
  await page.getByLabel('Data').fill('2026-12-20');
  await page.getByRole('dialog').getByRole('button', { name: 'Rimanda' }).click();
  await expect(panel(page, /^Da fare/)).not.toContainText('Da richiamare');
});

test('the calendar file is downloaded from a follow-up row', async ({ page }) => {
  await page.goto(`${fixture}?todo=full`);
  await page.getByRole('button', { name: 'Altre azioni per il richiamo di Anna Esempio' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Aggiungi al calendario' }).click();
  expect((await download).suggestedFilename()).toBe('richiamo.ics');
});

test('nothing sent yet: an invitation, never zeros, no to-do section', async ({ page }) => {
  await page.goto(`${fixture}?todo=invite`);
  await expect(page.getByText('Quando invii un preventivo')).toBeVisible();
  await expect(page.getByRole('tab')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Preventivi recenti' })).toBeVisible();
  await expect(page.getByText('0,00 €', { exact: true })).toHaveCount(0);
  await audit(page);
});

test('recent quotes say their state; a sent quote is not offered to resume, a draft is', async ({ page }) => {
  await page.goto(`${fixture}?todo=full`);
  const recent = panel(page, /^Recenti/);
  await show(page, /^Recenti/);
  await expect(recent.getByRole('link', { name: /Ripristino soffitto bagno/ })).toContainText('Inviato');
  // The last one opened was sent: the draft is offered instead, alone, so there is nothing more to show.
  await expect(page.getByRole('region', { name: 'Riprendi' }).getByRole('link')).toHaveText([/Cartongesso camera/]);
  await expect(page.getByRole('button', { name: /^Mostra altro \(/ })).toHaveCount(0);

  await page.goto(`${fixture}?todo=full&last=q6`);
  const resume = page.getByRole('region', { name: 'Riprendi' });
  await expect(resume).toContainText('Cartongesso camera');
  // Above the sections, and the whole card opens the quote.
  const card = (await resume.boundingBox())!;
  expect(card.y + card.height).toBeLessThan((await page.getByRole('tablist').boundingBox())!.y);
  await show(page, /^Recenti/);
  await expect(recent.getByRole('link', { name: /Ripristino soffitto bagno/ })).toBeVisible();
  await expect(recent.getByRole('link', { name: /Cartongesso camera/ })).toHaveCount(0);
  await resume.click({ position: { x: 8, y: 8 } });
  await expect(page).toHaveURL(/preventivi\/q6$/);
});

test('«Recenti» counts the quotes in it that need attention, and the rows say why', async ({ page }) => {
  await page.goto(`${fixture}?todo=full`);
  await expect(tab(page, /^Recenti/)).toHaveText('Recenti 4');
  await show(page, /^Recenti/);
  const row = panel(page, /^Recenti/).getByRole('link', { name: /Tinteggiatura appartamento/ });
  await expect(row).toContainText('in ritardo di 2 giorni');
  await audit(page);
  // Done from «Da fare»: the number follows.
  await show(page, /^Da fare/);
  await page.getByRole('button', { name: 'Fatto: richiamo di Anna Esempio' }).click();
  await expect(tab(page, /^Recenti/)).toHaveText('Recenti 3');
  await show(page, /^Recenti/);
  await expect(row).not.toContainText('Da richiamare');
});

for (const theme of ['light', 'dark']) {
  test(`more quotes to finish: the first in sight, the others on request (${theme})`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto(`${fixture}?todo=calm&theme=${theme}`);
    const resume = page.getByRole('region', { name: 'Riprendi' });
    const links = resume.getByRole('link');
    await expect(links).toHaveText([/Ripristino soffitto bagno/]);
    const more = resume.getByRole('button', { name: 'Mostra altro (4)' });
    expect((await more.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await more.click();
    await expect(links).toHaveCount(5);
    await expect(links.nth(1)).toBeFocused();
    await audit(page);
    await resume.getByRole('button', { name: 'Mostra meno' }).click();
    await expect(links).toHaveCount(1);
    await more.click();
    await links.last().click();
    await expect(page).toHaveURL(/preventivi\/q6$/);
  });
}

test('sent quotes but nothing due: it says so', async ({ page }) => {
  await page.goto(`${fixture}?todo=calm`);
  await expect(tab(page, /^Recenti/)).toHaveText('Recenti');
  await expect(panel(page, /^Da fare/)).toContainText('Niente da fare oggi');
});

test('no horizontal scroll at 320px, with every list open', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto(`${fixture}?todo=full&last=q6`);
  await page.getByRole('button', { name: 'Mostra un altro' }).click();
  await audit(page);
  for (const name of [/^Recenti/, /^In attesa/, /^Accettati/]) {
    await show(page, name);
    await expect(panel(page, name)).toBeInViewport();
    await audit(page);
    await expect(tab(page, name)).toBeInViewport({ ratio: 1 });
  }
});

test('a swipe changes section, a turned screen keeps it', async ({ page }) => {
  await page.goto(`${fixture}?todo=full`);
  const track = page.locator('.home-track');
  const left = () => track.evaluate(node => Math.round(node.scrollLeft / node.clientWidth * 100) / 100);
  await track.hover();
  await page.mouse.wheel(300, 0);
  await expect(tab(page, /^Recenti/)).toHaveAttribute('aria-selected', 'true');
  await expect.poll(left).toBe(1);
  // Only the section in view can be reached; the track is as tall as it.
  await expect(page.locator('#home-panel-todo')).toHaveAttribute('inert', '');
  await expect(page.locator('#home-panel-recent')).not.toHaveAttribute('inert');
  await expect.poll(() => page.evaluate(() => Math.abs(document.querySelector<HTMLElement>('.home-track')!.offsetHeight - document.querySelector<HTMLElement>('#home-panel-recent')!.offsetHeight))).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 844, height: 390 });
  await expect.poll(left).toBe(1);
  await expect(tab(page, /^Recenti/)).toHaveAttribute('aria-selected', 'true');
});

test('tabs with the keyboard: arrows, Home and End', async ({ page }) => {
  await page.goto(`${fixture}?todo=full`);
  await tab(page, /^Da fare/).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(tab(page, /^Accettati/)).toBeFocused();
  await expect(panel(page, /^Accettati/)).toBeInViewport();
  await page.keyboard.press('Home');
  await expect(tab(page, /^Da fare/)).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(tab(page, /^Recenti/)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(panel(page, /^Recenti/)).toBeFocused();
});

test('the menu of the last row is not cut by the section', async ({ page }) => {
  await page.goto(`${fixture}?todo=full`);
  await page.getByRole('button', { name: 'Fatto: richiamo di Bruno Campione' }).waitFor();
  await show(page, /^In attesa/);
  await page.getByRole('button', { name: 'Ricordami di richiamare Dario Fittizio' }).click();
  const item = page.getByRole('menuitem', { name: 'Richiamare tra 7 giorni' });
  await expect.poll(() => item.evaluate(node => {
    const box = node.getBoundingClientRect(), track = document.querySelector('.home-track')!.getBoundingClientRect();
    return box.bottom <= track.bottom;
  })).toBe(true);
});

test.describe('«Prossimi giorni»', () => {
  const days = (page: Page) => panel(page, /^Da fare/).getByRole('heading', { level: 3 });
  const toggle = (page: Page) => page.getByRole('button', { name: /^Prossimi giorni/ });

  for (const theme of ['light', 'dark']) {
    test(`closed at first, dated rows when open, axe at 320px (${theme})`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 700 });
      await page.goto(`${fixture}?todo=ahead&last=q6&theme=${theme}`);
      await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
      await expect(days(page)).toHaveCount(0);
      await toggle(page).click();
      await expect(days(page)).toHaveText(['Domani, martedì 15 dicembre', 'Giovedì 17 dicembre', 'Venerdì 18 dicembre']);
      await audit(page);
      for (const control of await page.locator('.home-ahead button, .home-ahead a').all()) {
        const box = (await control.boundingBox())!;
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      }
      await toggle(page).click();
      await expect(days(page)).toHaveCount(0);
    });
  }

  test('scrolling down opens more days, up to the last', async ({ page }) => {
    await page.goto(`${fixture}?todo=ahead`);
    await toggle(page).click();
    await expect(days(page)).toHaveCount(3);
    await page.mouse.move(200, 400);
    await expect(async () => {
      await page.mouse.wheel(0, 300);
      await expect(days(page)).toHaveCount(7, { timeout: 200 });
    }).toPass();
    await expect(days(page).last()).toHaveText('Venerdì 8 gennaio 2027');
    await expect(page.getByRole('button', { name: /altr[io] giorn/ })).toHaveCount(0);
  });

  test('the button opens more days and moves there; back from a quote they are still open', async ({ page }) => {
    await page.goto(`${fixture}?todo=ahead`);
    await toggle(page).click();
    await page.getByRole('button', { name: 'Mostra altri giorni' }).press('Enter');
    await expect(days(page)).toHaveCount(6);
    const row = panel(page, /^Da fare/).getByRole('button', { name: /Scade il preventivo · Soffitto cantina/ });
    await expect(row).toBeFocused();
    await row.click();
    await expect(page).toHaveURL(/a5$/);
    await page.goBack();
    await expect(days(page)).toHaveCount(6);
    // The browser puts the page back where it was: that is not a request for more days.
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(200);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(300);
    await expect(days(page)).toHaveCount(6);
  });

  test('a reminder can be moved or marked as done; a postponed one lands here', async ({ page }) => {
    await page.goto(`${fixture}?todo=ahead`);
    await toggle(page).click();
    await page.getByRole('button', { name: 'Altre azioni per il richiamo di Elena Modello' }).click();
    await page.getByRole('menuitem', { name: 'Cambia data' }).click();
    await expect(page.getByLabel('Data')).toHaveValue('2026-12-15');
    await page.getByLabel('Data').fill('2026-12-16');
    await page.getByRole('dialog').getByRole('button', { name: 'Salva' }).click();
    await expect(page.getByRole('region', { name: 'Mercoledì 16 dicembre' })).toContainText('Elena Modello');
    const tomorrow = page.getByRole('region', { name: /^Domani/ });
    await page.getByRole('button', { name: 'Altre azioni per il richiamo di Franco Demo' }).click();
    await page.getByRole('menuitem', { name: 'Segna come fatto' }).click();
    await expect(tomorrow).toHaveCount(0);
    await page.getByRole('button', { name: 'Altre azioni per il richiamo di Bruno Campione' }).click();
    await page.getByRole('menuitem', { name: 'Rimanda a domani' }).click();
    await expect(tomorrow).toContainText('Bruno Campione');
  });
});
