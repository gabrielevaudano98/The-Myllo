import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mockAuthSdk } from './auth-mock';

// Accessibility of the access screens (#8): synthetic SDK, no auth service is contacted.
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const heading = (page: Page, name: string) => expect(page.getByRole('heading', { name })).toBeVisible();

const screens: Record<string, (page: Page) => Promise<void>> = {
  login: async page => {
    await page.goto('/tests/visual/auth.html');
    await heading(page, 'Bentornato.');
  },
  register: async page => {
    await screens.login(page);
    await page.getByRole('button', { name: 'Registrati', exact: true }).click();
  },
  verify: async page => {
    await screens.register(page);
    await page.getByLabel('Nome').fill('Persona Sintetica');
    await page.getByLabel('Email').fill('fresh@example.invalid');
    await page.locator('#access-password').fill('synthetic-only');
    await page.locator('button[type=submit]').click();
    await heading(page, 'Controlla la tua posta.');
  },
  forgot: async page => {
    await screens.login(page);
    await page.getByRole('button', { name: 'Password dimenticata?' }).click();
  },
  reset: async page => {
    await page.goto('/tests/visual/auth.html?auth=reset&token=good');
    await heading(page, 'Scegli una nuova password.');
  },
  'reset-expired': async page => {
    await page.goto('/tests/visual/auth.html?auth=reset');
    await heading(page, 'Scegli una nuova password.');
  },
};

test.beforeEach(async ({ page }) => { await mockAuthSdk(page); });

async function audit(page: Page) {
  await page.waitForTimeout(400); // let transitions settle so contrast is measured on final colours
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

/** WCAG contrast of the rendered placeholder (colour and opacity) against its field background. */
const placeholderContrast = (page: Page) => page.locator('input[placeholder]').evaluateAll(inputs => inputs.map(input => {
  const placeholder = getComputedStyle(input, '::placeholder');
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  const paint = (colour: string, alpha = 1) => {
    context.globalAlpha = alpha; context.fillStyle = colour; context.fillRect(0, 0, 1, 1);
    return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
  };
  const luminance = (rgb: number[]) => rgb.map(v => v / 255)
    .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const background = luminance(paint(getComputedStyle(input).backgroundColor));
  const text = luminance(paint(placeholder.color, Number(placeholder.opacity)));
  return (Math.max(text, background) + 0.05) / (Math.min(text, background) + 0.05);
}));

for (const theme of ['light', 'dark'] as const) {
  for (const [name, open] of Object.entries(screens)) {
    test(`axe and placeholder contrast: ${name} (${theme})`, async ({ page }) => {
      await open(page);
      if (theme === 'dark') await page.evaluate(() => document.documentElement.classList.add('dark'));
      await audit(page);
      for (const ratio of await placeholderContrast(page)) expect(ratio).toBeGreaterThanOrEqual(4.5);
      // Same screen with its field errors shown.
      if (await page.locator('form').count()) {
        for (const input of await page.locator('form input').all()) await input.fill('');
        await page.locator('button[type=submit]:not([disabled])').click();
        await expect(page.locator('.auth-field-error').first()).toBeVisible();
        await audit(page);
      }
    });
  }
}

/** Presses Tab until the target has focus: proves it is reachable by keyboard, with a visible outline. */
async function tabTo(page: Page, name: string | RegExp, role: 'button' | 'textbox' = 'button') {
  const target = role === 'textbox' ? page.getByLabel(name) : page.getByRole('button', { name, exact: true });
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press('Tab');
    if (await target.evaluate(el => el === document.activeElement)) {
      expect(await target.evaluate(el => getComputedStyle(el).outlineStyle)).not.toBe('none');
      return;
    }
  }
  throw new Error('Not reachable by keyboard: ' + name);
}

test('keyboard only: register, correct the address, verify', async ({ page }) => {
  await screens.login(page);
  await tabTo(page, 'Registrati');
  await page.keyboard.press('Enter');
  await tabTo(page, 'Nome', 'textbox');
  await page.keyboard.type('Persona Sintetica');
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Email')).toBeFocused();
  await page.keyboard.type('fresh@example.invalid');
  await tabTo(page, /^Password$/, 'textbox');
  await page.keyboard.type('synthetic-only');
  await page.keyboard.press('Enter');
  await heading(page, 'Controlla la tua posta.');
  await tabTo(page, 'Correggi email');
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Email')).toBeFocused();
  await tabTo(page, 'Ho già un codice');
  await page.keyboard.press('Space');
  await tabTo(page, 'Codice di verifica', 'textbox');
  await page.keyboard.type('123 456');
  await page.keyboard.press('Enter');
  await heading(page, 'Sessione fresh');
});

test('keyboard only: password recovery and reset', async ({ page }) => {
  await screens.login(page);
  await tabTo(page, 'Password dimenticata?');
  await page.keyboard.press('Enter');
  await tabTo(page, 'Email', 'textbox');
  await page.keyboard.type('fresh@example.invalid');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toContainText('Se esiste un account associato');
  await screens.reset(page);
  await tabTo(page, 'Mostra password');
  await page.keyboard.press('Enter');
  await expect(page.locator('#access-password')).toHaveAttribute('type', 'text');
});

// 320 CSS px is also a 1280px window at 400%; 640x450 is 1280x900 at 200% zoom.
for (const viewport of [{ width: 320, height: 640 }, { width: 640, height: 450 }, { width: 320, height: 450 }]) {
  test(`no horizontal scroll and 44px targets at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    for (const [name, open] of Object.entries(screens)) {
      await open(page);
      const submit = page.locator('form button[type=submit]');
      if (await submit.count() && name !== 'verify') await submit.click(); // include field errors
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, name).toBeLessThanOrEqual(0);
      const small = await page.locator('.auth-card button, .auth-card input').evaluateAll(elements => elements
        .map(el => ({ label: el.getAttribute('aria-label') || el.textContent || el.id, box: el.getBoundingClientRect() }))
        .filter(({ box }) => box.width < 44 || box.height < 44)
        .map(({ label, box }) => `${label} ${box.width}x${box.height}`));
      expect(small, name).toEqual([]);
    }
  });
}

test('link targets on the sign-in form are not covered by their neighbours', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await screens.login(page);
  for (const name of ['Password dimenticata?', 'Registrati']) {
    const button = page.getByRole('button', { name, exact: true });
    await button.scrollIntoViewIfNeeded();
    const hit = await button.evaluate(el => {
      const box = el.getBoundingClientRect();
      // 40px of the 44px box, centred, must hit the button itself.
      return [box.top + 2, box.top + box.height / 2, box.bottom - 3]
        .map(y => document.elementFromPoint(box.left + box.width / 2, y) === el);
    });
    expect(hit, name).toEqual([true, true, true]);
  }
});

test('with the on-screen keyboard (400px high) the focused field and submit stay reachable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 400 });
  await screens.register(page);
  for (const field of [page.getByLabel('Nome'), page.getByLabel('Email'), page.locator('#access-password')]) {
    await field.focus();
    await expect(field).toBeInViewport({ ratio: 0.98 }) // sub-pixel scroll rounding;
  }
  const submit = page.locator('button[type=submit]');
  await page.keyboard.press('Tab'); // password toggle
  await page.keyboard.press('Tab');
  await expect(submit).toBeFocused();
  await expect(submit).toBeInViewport({ ratio: 0.98 }) // sub-pixel scroll rounding;
});
