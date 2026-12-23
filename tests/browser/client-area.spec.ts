import { readFileSync } from 'node:fs';
import { test, expect, type Page, type Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Customer page (#57) against a mocked /api/public-quote: rendering, answers, uniform errors, the
// «Aperto il» beacon, axe (light and dark) and the 390 px layout. Synthetic data only.
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const TOKEN = 'Abcdefghijklmnopqrstuvwxyz0123456789_-ABCDE';
// Before the quote arrives the page speaks the browser language (Italian customers, Italian phones).
test.use({ locale: 'it-IT' });

const payload = {
  status: 'ok', lang: 'it',
  company: { name: 'Ditta Colori', address: 'Via Roma 1', city: 'Torino', phone: '+39 011 111111', email: 'info@ditta.example', disclaimer: 'Pagamento a 30 giorni dalla fine lavori.' },
  client: { name: 'Mario Rossi' },
  quote: {
    type: 'INTERNI', date: '01/12/2026', subject: 'Tinteggiatura soggiorno e bagno', discount: 0, notes: 'Lavori in due giornate.',
    rooms: [{ id: 'r1', name: 'Soggiorno', surfaceType: 'PARETI', priceMode: 'unified', paintType: 'Idropittura traspirante', paintCostPerSqm: 10,
      areaWalls: 40, areaCeiling: 0, totalArea: 40, dimensions: { length: 4, width: 6, height: 2 },
      extras: [{ id: 'p', name: 'Tinteggiatura', kind: 'painting', price: 10, type: 'per_sqm' }, { id: 'e', name: 'Rasatura pareti', price: 150, type: 'fixed', quantity: 1 }] }],
    customModules: [{ title: 'Preparazione', content: '<p>Protezione di pavimenti e mobili.</p><ul><li>Nastratura</li><li>Teli</li></ul><script>alert(1)</script>' }],
    pricing: { vat: { mode: 'rate', ratePct: 10 } },
  },
  revision: { no: 1, printedRef: '45', sentAt: '2026-12-01T10:00:00Z', validUntil: '2027-01-15' },
  totals: { subtotal: 55000, discount: 0, net: 55000, vat: 5500, gross: 60500 },
  state: { status: 'sent', at: null }, response: null, expiresAt: '2027-01-15T23:00:00Z',
};

interface Seen { method: string; token: string | null; body: Record<string, unknown> | null; url: string }

async function mockApi(page: Page, reply: (seen: Seen) => { status: number; body: unknown }) {
  const seen: Seen[] = [];
  await page.route('**/api/public-quote**', async (route: Route) => {
    const request = route.request();
    const entry = { method: request.method(), token: request.headers()['x-myllo-share'] ?? null, body: request.postDataJSON?.() ?? null, url: request.url() };
    seen.push(entry);
    const { status, body } = reply(entry);
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  });
  return seen;
}

const open = (page: Page, token = TOKEN) => page.goto(`/client.html#${token}`);

async function axe(page: Page) {
  await page.waitForTimeout(300);
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const report = violations.map(v => `${v.id} [${v.impact}] ${v.help}\n` + v.nodes.map(n => `   ${n.target.join(' ')}`).join('\n')).join('\n');
  expect(violations, report).toEqual([]);
}

test('renders the quote like the PDF, token only in a header, opened beacon after rendering', async ({ page }) => {
  const seen = await mockApi(page, s => ({ status: 200, body: s.method === 'GET' ? payload : { status: 'ok', counted: true } }));
  await open(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Preventivo n. 45' })).toBeVisible();
  await expect(page.getByText('Tinteggiatura soggiorno e bagno')).toBeVisible();
  await expect(page.getByText('Mario Rossi')).toBeVisible();
  await expect(page.getByText('15 gennaio 2027')).toBeVisible();
  await expect(page.locator('.c-headline')).toContainText('Totale IVA inclusa');
  await expect(page.locator('.c-headline')).toContainText('605,00');
  await expect(page.getByText('Rasatura pareti')).toBeVisible();
  await expect(page.getByText('Nastratura')).toBeVisible();
  await expect(page.locator('#app script')).toHaveCount(0); // the editor HTML is shown as text only
  await expect(page.getByText('non è una firma digitale').first()).toBeVisible();
  await expect.poll(() => seen.filter(s => s.method === 'POST' && s.body?.op === 'opened').length).toBe(1);
  for (const request of seen) {
    expect(request.token).toBe(TOKEN);
    expect(request.url).not.toContain(TOKEN);
  }
  await expect(page).toHaveTitle(/Preventivo n\. 45 · Ditta Colori/);
});

test('the creator device does not count as opened', async ({ page }) => {
  const seen = await mockApi(page, s => ({ status: 200, body: s.method === 'GET' ? payload : { status: 'ok' } }));
  await page.addInitScript(() => localStorage.setItem('myllo:share-creator', '1'));
  await open(page);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.waitForTimeout(500);
  expect(seen.filter(s => s.body?.op === 'opened')).toHaveLength(0);
});

test('accept: name and consent required, then confirmation; double tap is idempotent on the server', async ({ page }) => {
  const seen = await mockApi(page, s => {
    if (s.method === 'GET') return { status: 200, body: payload };
    if (s.body?.op === 'respond') return { status: 200, body: { status: 'ok', kind: 'accept', at: '2026-12-22T10:15:00Z', replayed: false } };
    return { status: 200, body: { status: 'ok' } };
  });
  await open(page);
  await page.getByRole('button', { name: 'Accetto il preventivo' }).click();
  const submit = page.getByRole('button', { name: 'Confermo e accetto' });
  await submit.click();
  await expect(page.getByRole('alert')).toHaveText('Scrivi nome e cognome (almeno 2 caratteri).');
  await page.getByLabel('Nome e cognome').fill('Mario Rossi');
  await submit.click();
  await expect(page.getByRole('alert')).toHaveText(/Spunta la casella/);
  await page.getByLabel('Ho letto il preventivo e le condizioni indicate.').check();
  await submit.click();
  await expect(page.getByRole('status').filter({ hasText: 'Preventivo accettato' })).toBeVisible();
  await expect(page.getByText(/Accettato il 22 dic 2026/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Accetto il preventivo' })).toHaveCount(0);
  const respond = seen.filter(s => s.body?.op === 'respond');
  expect(respond).toHaveLength(1);
  expect(respond[0].body).toMatchObject({ kind: 'accept', name: 'Mario Rossi', termsAccepted: true, consentVersion: expect.stringMatching(/^acc-/) });
});

test('reject with optional reason; already decided by the company is explained', async ({ page }) => {
  await mockApi(page, s => {
    if (s.method === 'GET') return { status: 200, body: payload };
    if (s.body?.op === 'respond') return { status: 409, body: { status: 'already_decided', kind: 'accept', at: '2026-12-20T09:00:00Z' } };
    return { status: 200, body: { status: 'ok' } };
  });
  await open(page);
  await page.getByRole('button', { name: 'Rifiuto' }).click();
  await page.getByLabel('Motivo (facoltativo)').selectOption('price');
  await page.getByRole('button', { name: 'Invia il rifiuto' }).click();
  await expect(page.getByRole('alert')).toContainText('ha già una risposta');
  await expect(page.getByRole('status').filter({ hasText: 'Preventivo accettato' })).toBeVisible();
});

test('question opens WhatsApp, phone and email of the company with the reference prefilled', async ({ page }) => {
  const seen = await mockApi(page, s => ({ status: 200, body: s.method === 'GET' ? payload : { status: 'ok', kind: 'question' } }));
  await open(page);
  await page.getByRole('button', { name: 'Ho una domanda' }).click();
  await page.getByLabel('La tua domanda (facoltativa)').fill('Si può iniziare a febbraio?');
  const whatsapp = page.getByRole('link', { name: 'Scrivi su WhatsApp' });
  await expect(whatsapp).toHaveAttribute('href', /^https:\/\/wa\.me\/39011111111\?text=/);
  expect(decodeURIComponent(await whatsapp.getAttribute('href') ?? '')).toContain('preventivo n. 45');
  await expect(page.getByRole('link', { name: 'Chiama' })).toHaveAttribute('href', 'tel:+39011111111');
  await expect(page.getByRole('link', { name: 'Manda un’email' })).toHaveAttribute('href', /^mailto:info@ditta\.example\?/);
  await page.getByRole('link', { name: 'Chiama' }).evaluate(link => link.addEventListener('click', event => event.preventDefault()));
  await page.getByRole('link', { name: 'Chiama' }).click();
  await expect.poll(() => seen.filter(s => s.body?.kind === 'question').length).toBe(1);
});

test('uniform errors: missing token, unknown/expired/revoked (404), superseded (410), unavailable with retry', async ({ page }) => {
  let status = 404;
  let body: unknown = { status: 'not_found' };
  const seen = await mockApi(page, () => ({ status, body }));
  await page.goto('/client.html');
  await expect(page.getByRole('heading', { level: 1, name: 'Link non valido' })).toBeVisible();
  expect(seen).toHaveLength(0);
  await open(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Link non valido' })).toBeVisible();
  status = 410; body = { status: 'superseded' };
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'È disponibile una versione aggiornata' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Accetto il preventivo' })).toHaveCount(0);
  await expect(page.getByText('605,00')).toHaveCount(0);
  status = 502; body = { status: 'unavailable' };
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Preventivo non raggiungibile' })).toBeVisible();
  status = 200; body = payload;
  await page.getByRole('button', { name: 'Riprova' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Preventivo n. 45' })).toBeVisible();
});

test('page not switched on yet: explained, without blaming the connection', async ({ page }) => {
  await mockApi(page, () => ({ status: 503, body: { status: 'not_configured' } }));
  await open(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Pagina non ancora attiva' })).toBeVisible();
  await expect(page.getByText('Chiedile di mandarti il preventivo in PDF.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Riprova' })).toHaveCount(0);
});

test('English labels when the PDF language is English', async ({ page }) => {
  await mockApi(page, s => ({ status: 200, body: s.method === 'GET' ? { ...payload, lang: 'en' } : { status: 'ok' } }));
  await open(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Quote no. 45' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'I accept the quote' })).toBeVisible();
  await expect(page.getByText('not a digital signature').first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.lang)).toBe('en');
});

for (const theme of ['light', 'dark'] as const) {
  test(`axe clean and 390 px layout (${theme})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: theme });
    await mockApi(page, s => ({ status: 200, body: s.method === 'GET' ? payload : { status: 'ok' } }));
    await open(page);
    await expect(page.getByRole('heading', { level: 1, name: 'Preventivo n. 45' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(theme === 'dark');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    for (const name of ['Accetto il preventivo', 'Ho una domanda', 'Rifiuto']) {
      const box = await page.getByRole('button', { name }).boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }
    await axe(page);
    await page.getByRole('button', { name: 'Accetto il preventivo' }).click();
    await expect(page.getByLabel('Nome e cognome')).toBeFocused();
    await axe(page);
    await page.getByRole('button', { name: 'Ho una domanda' }).click();
    await axe(page);
  });
}

test('error page is axe clean too', async ({ page }) => {
  await mockApi(page, () => ({ status: 410, body: { status: 'superseded' } }));
  await open(page);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await axe(page);
});

for (const [lang, button, file] of [['it', 'Scarica PDF', 'Preventivo_45.pdf'], ['en', 'Download PDF', 'Quote_45.pdf']] as const) {
  test(`downloads the quote as PDF, engine loaded only on request (${lang})`, async ({ page }) => {
    const requests: string[] = [];
    page.on('request', request => requests.push(request.url()));
    await mockApi(page, s => ({ status: 200, body: s.method === 'GET' ? { ...payload, lang } : { status: 'ok' } }));
    await open(page);
    const action = page.getByRole('button', { name: button });
    await expect(action).toBeVisible();
    expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(requests.filter(url => /jspdf|pdfService|WorkSans-\w+\.ttf/i.test(url))).toEqual([]);
    const download = page.waitForEvent('download');
    await action.click();
    const saved = await download;
    expect(saved.suggestedFilename()).toBe(file);
    const bytes = readFileSync(await saved.path());
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
    expect(bytes.length).toBeGreaterThan(5000);
    expect(requests.some(url => url.includes('/api/translate'))).toBe(false);
  });
}

test('a PDF that cannot be prepared is explained and can be retried', async ({ page }) => {
  await mockApi(page, s => ({ status: 200, body: s.method === 'GET' ? payload : { status: 'ok' } }));
  await page.route('**/assets/fonts/**', route => route.abort());
  await open(page);
  await page.getByRole('button', { name: 'Scarica PDF' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'PDF non riuscito' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Scarica PDF' })).toBeEnabled();
});
