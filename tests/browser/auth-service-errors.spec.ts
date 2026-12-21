import { expect, test, type Page } from '@playwright/test';

// The real SDK against synthetic HTTP answers: auth.spec.ts replaces the SDK, so it cannot see how
// the SDK reports a refusal. Answers copied from the hosted service.
const refusals: Record<string, { status: number; body: object }> = {
  wrong: { status: 401, body: { code: 'INVALID_EMAIL_OR_PASSWORD', message: 'Invalid email or password' } },
  unverified: { status: 403, body: { code: 'EMAIL_NOT_VERIFIED', message: 'Email not verified' } },
  limited: { status: 429, body: { message: 'Too many requests. Please try again later.' } },
  broken: { status: 500, body: {} },
};
const codes: Record<string, { status: number; body: object }> = {
  '111111': { status: 400, body: { code: 'INVALID_OTP', message: 'Invalid OTP' } },
  '222222': { status: 400, body: { code: 'OTP_EXPIRED', message: 'OTP expired' } },
  '333333': { status: 403, body: { code: 'TOO_MANY_ATTEMPTS', message: 'Too many attempts' } },
};

async function signIn(page: Page, name: string) {
  await page.getByLabel('Email').fill(`${name}@example.invalid`);
  await page.locator('#access-password').fill('synthetic-only');
  await page.getByRole('button', { name: 'Accedi', exact: true }).click();
}

test.beforeEach(async ({ page, baseURL }) => {
  const headers = { 'Access-Control-Allow-Origin': new URL(baseURL!).origin, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
  await page.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === new URL(baseURL!).origin && !url.pathname.startsWith('/api/')) return route.continue();
    if (url.hostname !== 'auth.example.invalid') return route.abort();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...headers, 'Access-Control-Allow-Headers': request.headers()['access-control-request-headers'] || '*' } });
    const respond = (json: unknown, status = 200) => route.fulfill({ status, headers, json });
    if (/\/get-session$/.test(url.pathname)) return respond(null);
    if (/\/sign-in\/email$/.test(url.pathname)) {
      const name = request.postDataJSON().email.split('@')[0];
      return name === 'dropped' ? route.abort('connectionreset') : respond(refusals[name].body, refusals[name].status);
    }
    if (/\/verify-email$/.test(url.pathname)) { const answer = codes[request.postDataJSON().otp]; return respond(answer.body, answer.status); }
    if (/\/reset-password$/.test(url.pathname)) return respond({ code: 'INVALID_TOKEN', message: 'Invalid token' }, 400);
    return respond({ status: true, success: true });
  });
});

test('refused sign-ins say what happened', async ({ page }) => {
  await page.goto('/');
  await signIn(page, 'wrong');
  await expect(page.getByRole('alert')).toContainText('Email o password non corrette.');
  await signIn(page, 'broken');
  await expect(page.getByRole('alert')).toContainText('Non è stato possibile completare la richiesta.');
  await signIn(page, 'dropped');
  await expect(page.getByRole('alert')).toContainText('Connessione al servizio interrotta.');
  await signIn(page, 'limited');
  await expect(page.getByRole('alert')).toContainText('Hai fatto troppi tentativi.');
});

test('an unverified address is taken to the code, and each refused code is explained', async ({ page }) => {
  await page.goto('/');
  await signIn(page, 'unverified');
  await expect(page.getByRole('heading', { name: 'Controlla la tua posta.' })).toBeVisible();
  const code = page.getByLabel('Codice di verifica');
  for (const [value, text] of [['111111', 'Il codice non è corretto.'], ['222222', 'Il codice è scaduto.'], ['333333', 'Troppi tentativi']]) {
    await code.fill(value);
    await page.getByRole('button', { name: 'Verifica codice' }).click();
    await expect(page.getByText(text)).toBeVisible();
  }
});

test('a used recovery link offers a new one', async ({ page }) => {
  await page.goto('/?auth=reset&token=used');
  await page.locator('#access-password').fill('synthetic-only-1');
  await page.locator('form button[type=submit]').click();
  await expect(page.getByRole('alert')).toContainText('Il link è scaduto o è già stato usato.');
});
