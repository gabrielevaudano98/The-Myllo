import { expect, test, type Page } from '@playwright/test';
import { mockAuthSdk } from './auth-mock';

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-01-01T10:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T10:01:00Z'));
  await mockAuthSdk(page);
  await page.goto('/tests/visual/auth.html');
  await expect(page.getByRole('button', { name: 'Accedi', exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-fresh-read', 'yes');
});

async function submit(page: Page, name: string) {
  await page.locator('input[type=email]').fill(name + '@example.invalid');
  await page.locator('#access-password').fill('synthetic-only');
  await page.locator('button[type=submit]').click();
}

test('successful email login reads the session without a provider event', async ({ page }) => {
  await submit(page, 'valid');
  await expect(page.getByRole('heading', { name: 'Sessione valid' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-fresh-read', 'yes');
});

test('invalid credentials leave a usable form and a recovery action', async ({ page }) => {
  await submit(page, 'invalid');
  await expect(page.getByRole('alert')).toContainText('Email o password non corrette');
  await expect(page.getByRole('button', { name: 'Password dimenticata?' })).toBeEnabled();
  await expect(page.locator('input[type=email]')).toHaveValue('invalid@example.invalid');
  await submit(page, 'valid');
  await expect(page.getByRole('heading', { name: 'Sessione valid' })).toBeVisible();
});

for (const name of ['late', 'late-error', 'slow-read']) {
  test('timeout ignores stale ' + name + ' completion during a retry', async ({ page }) => {
    await submit(page, name);
    const root = page.locator('html');
    await page.locator('form').evaluate(form => (form as HTMLFormElement).requestSubmit());
    await expect(root).toHaveAttribute('data-attempts', '1');
    await page.clock.fastForward(15_000);
    if (name === 'slow-read') await expect(root).toHaveAttribute('data-read', name);
    await page.clock.fastForward(5_100);
    await expect(page.getByRole('alert')).toContainText('troppo tempo');
    await expect(root).toHaveAttribute('data-aborted', 'yes');
    await submit(page, 'retry');
    await page.clock.fastForward(2_500);
    await expect(page.locator('button[type=submit]')).toBeDisabled();
    await expect(page.getByRole('alert')).toHaveCount(0);
    if (name === 'late') await expect(root).not.toHaveAttribute('data-read', 'late');
    await page.clock.fastForward(3_000);
    await expect(page.getByRole('heading', { name: 'Sessione retry' })).toBeVisible();
    await expect(root).toHaveAttribute('data-attempts', '2');
  });
}

test('resuming a tab does not replace the interactive session check', async ({ page }) => {
  await submit(page, 'resume');
  await expect(page.locator('html')).toHaveAttribute('data-read', 'resume');
  await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
  await page.clock.fastForward(1100);
  await expect(page.getByRole('heading', { name: 'Sessione resume' })).toBeVisible();
});

test('expired social sign-in cannot navigate away from a retry', async ({ page }) => {
  const social = page.getByRole('button', { name: /Google/ });
  test.skip(!await social.count(), 'Requires VITE_AUTH_SOCIAL_PROVIDERS=google on the local test server');
  await social.click();
  await expect(page.locator('html')).toHaveAttribute('data-redirect', 'controlled');
  await page.clock.fastForward(20_100);
  await submit(page, 'retry');
  await page.clock.fastForward(5500);
  await expect(page.getByRole('heading', { name: 'Sessione retry' })).toBeVisible();
});


for (const scenario of ['lookalike', 'userinfo', 'port', 'http', 'malformed']) {
  test('social sign-in rejects authorization URL: ' + scenario, async ({ page }) => {
    const social = page.getByRole('button', { name: /Google/ });
    test.skip(!await social.count(), 'Requires VITE_AUTH_SOCIAL_PROVIDERS=google on the local test server');
    // Never let an unexpected navigation contact a real provider.
    let externalRequests = 0;
    const localOrigin = new URL(page.url()).origin;
    await page.route(url => url.origin !== localOrigin, async route => {
      if (route.request().isNavigationRequest()) externalRequests++;
      await route.abort();
    });
    await page.goto('/tests/visual/auth.html?social=' + scenario);
    await social.click();
    await expect(page.getByRole('alert')).toContainText('Non è stato possibile completare la richiesta');
    expect(externalRequests).toBe(0);
    await expect(social).toBeEnabled();
  });
}

test('social sign-in follows the exact approved authorization origin', async ({ page }) => {
  const social = page.getByRole('button', { name: /Google/ });
  test.skip(!await social.count(), 'Requires VITE_AUTH_SOCIAL_PROVIDERS=google on the local test server');
  await page.route('https://accounts.google.com/**', route => route.fulfill({ contentType: 'text/html', body: '<h1>Mock OAuth</h1>' }));
  await page.goto('/tests/visual/auth.html?social=valid');
  await social.click();
  await expect(page.getByRole('heading', { name: 'Mock OAuth' })).toBeVisible();
});

test('magic link error offers a neutral manual recovery and a password alternative without sending anything', async ({ page }) => {
  const magic = page.getByRole('button', { name: 'Accedi con un link via email' });
  test.skip(!await magic.count(), 'Requires VITE_AUTH_MAGIC_LINK=true on the local test server');
  await page.goto('/tests/visual/auth.html?auth=magic-error&error=INVALID_TOKEN');
  const root = page.locator('html');
  await expect(page.getByRole('alert')).toContainText('Non è stato possibile usare il link');
  await expect(page.getByRole('alert')).toBeFocused();
  await expect(page.getByRole('button', { name: 'Richiedi un nuovo link' })).toBeEnabled();
  expect(new URL(page.url()).searchParams.has('error')).toBe(false);
  await expect(page.getByRole('button', { name: 'Accedi con la password' })).toBeEnabled();
  await expect(root).not.toHaveAttribute('data-magic-requests', /.+/);
  await page.getByRole('button', { name: 'Accedi con la password' }).click();
  await expect(page.getByRole('button', { name: 'Accedi', exact: true })).toBeEnabled();
});

test('magic link uses a distinct error callback and cooldown survives changing modes', async ({ page }) => {
  const magic = page.getByRole('button', { name: 'Accedi con un link via email' });
  test.skip(!await magic.count(), 'Requires VITE_AUTH_MAGIC_LINK=true on the local test server');
  const root = page.locator('html');
  await magic.click();
  await page.locator('input[type=email]').fill('unknown@example.invalid');
  await page.getByRole('button', { name: 'Invia il link' }).click();
  await expect(root).toHaveAttribute('data-magic-requests', '1');
  await expect(root).toHaveAttribute('data-magic-callback', 'callback');
  await expect(root).toHaveAttribute('data-magic-error-callback', 'magic-error');
  await expect(page.getByRole('status')).toContainText('Se esiste un account associato');
  await page.getByRole('button', { name: 'Accedi con la password' }).click();
  await page.getByRole('button', { name: 'Password dimenticata?' }).click();
  // A different channel is available; returning to magic must retain its cooldown.
  await expect(page.getByRole('button', { name: 'Invia le istruzioni' })).toBeEnabled();
  await page.getByRole('button', { name: 'Torna all’accesso' }).click();
  await magic.click();
  await expect(page.locator('input[type=email]')).toHaveValue('unknown@example.invalid');
  await expect(page.locator('button[type=submit]')).toBeDisabled();
  await page.locator('form').evaluate(form => (form as HTMLFormElement).requestSubmit());
  await expect(root).toHaveAttribute('data-magic-requests', '1');
  await page.clock.fastForward(61_000);
  await page.getByRole('button', { name: 'Invia il link' }).click();
  await expect(root).toHaveAttribute('data-magic-requests', '2');
});


test('interactive sign-in cancels a stale background session read even if the SDK ignores abort', async ({ page }) => {
  const root = page.locator('html');
  await root.evaluate(el => { (el as HTMLElement).dataset.nextSlowRead = 'yes'; window.dispatchEvent(new Event('pageshow')); });
  await expect(root).toHaveAttribute('data-next-slow-read', 'started');
  const reads = await root.getAttribute('data-session-reads');
  await page.evaluate(() => { window.dispatchEvent(new Event('online')); window.dispatchEvent(new Event('pageshow')); });
  await expect(root).toHaveAttribute('data-session-reads', reads!);
  await expect(root).not.toHaveAttribute('data-background-aborted', 'yes');
  await submit(page, 'valid');
  await expect(root).toHaveAttribute('data-background-aborted', 'yes');
  await expect(page.getByRole('heading', { name: 'Sessione valid' })).toBeVisible();
  await page.clock.fastForward(8000);
  await expect(page.getByRole('heading', { name: 'Sessione valid' })).toBeVisible();
});


test('offline bootstrap and its ordinary wake retain the cached restoration policy', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'onLine', { configurable: true,
      get: () => document.documentElement?.dataset.testOnline === 'yes' });
  });
  await page.goto('/tests/visual/auth.html');
  const root = page.locator('html');
  await expect(page.getByRole('button', { name: 'Accedi', exact: true })).toBeVisible();
  await expect(root).toHaveAttribute('data-fresh-read', 'no');
  const reads = Number(await root.getAttribute('data-session-reads'));
  await root.evaluate(el => {
    (el as HTMLElement).dataset.testOnline = 'yes';
    window.dispatchEvent(new Event('online'));
  });
  await expect.poll(async () => Number(await root.getAttribute('data-session-reads'))).toBeGreaterThan(reads);
  await expect(root).toHaveAttribute('data-fresh-read', 'no');
  // An explicit successful login after resume must still force a fresh read.
  await submit(page, 'valid');
  await expect(page.getByRole('heading', { name: 'Sessione valid' })).toBeVisible();
  await expect(root).toHaveAttribute('data-fresh-read', 'yes');
});

// --- Sign-up, verification, recovery and field validation (#5, #6, #7, #8) ---

const root = (page: Page) => page.locator('html');
const NEUTRAL = 'Se l’indirizzo può essere registrato, riceverai un codice. Hai già un account? Accedi o recupera la password.';

async function register(page: Page, name: string) {
  await page.getByRole('button', { name: 'Registrati', exact: true }).click();
  await page.getByLabel('Nome').fill('Persona Sintetica');
  await page.getByLabel('Email').fill(name + '@example.invalid');
  await page.locator('#access-password').fill('synthetic-only');
  await page.locator('button[type=submit]').click();
  await expect(page.getByRole('heading', { name: 'Controlla la tua posta.' })).toBeVisible();
}

test('sign-up with an existing address looks exactly like a new one', async ({ page }) => {
  const screens: string[] = [];
  for (const name of ['fresh', 'existing']) {
    await page.reload();
    await register(page, name);
    await expect(page.getByRole('status')).toHaveText(NEUTRAL);
    await expect(page.getByRole('button', { name: 'Accedi', exact: true })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Recupera password' })).toBeEnabled();
    await expect(page.getByRole('alert')).toHaveCount(0);
    screens.push((await page.locator('.auth-card').innerText()).replace(name[0] + '•••', 'x•••'));
  }
  expect(screens[1]).toBe(screens[0]);
});

test('sign-in and recovery from the verification screen keep the email', async ({ page }) => {
  await register(page, 'existing');
  await page.getByRole('button', { name: 'Accedi', exact: true }).click();
  await expect(page.getByLabel('Email')).toHaveValue('existing@example.invalid');
  await register(page, 'existing');
  await page.getByRole('button', { name: 'Recupera password' }).click();
  await expect(page.getByRole('button', { name: 'Invia le istruzioni' })).toBeVisible();
  await expect(page.getByLabel('Email')).toHaveValue('existing@example.invalid');
});

test('verification masks the address and lets the user correct it', async ({ page }) => {
  await register(page, 'fresh');
  await expect(page.locator('.auth-verify-address')).toContainText('f•••@example.invalid');
  await expect(page.locator('.auth-card')).not.toContainText('fresh@');
  await expect(page.locator('.auth-card')).toContainText('Il codice scade dopo pochi minuti');
  await expect(page.getByRole('button', { name: /Invia di nuovo tra 60 s/ })).toBeDisabled();
  await page.getByRole('button', { name: 'Correggi email' }).click();
  await expect(page.getByRole('heading', { name: 'Crea il tuo account.' })).toBeVisible();
  await expect(page.getByLabel('Email')).toHaveValue('fresh@example.invalid');
  await expect(page.getByLabel('Email')).toBeFocused();
  await expect(page.getByLabel('Nome')).toHaveValue('Persona Sintetica');
});

test('a pasted code with spaces or dashes is accepted', async ({ page }) => {
  await register(page, 'fresh');
  const code = page.getByLabel('Codice di verifica');
  await code.focus();
  for (const pasted of ['123 456', '123-456', ' 12 34 - 56 ']) {
    await code.fill('');
    await page.evaluate(text => document.execCommand('insertText', false, text), pasted);
    await expect(code).toHaveValue('123456');
  }
  await page.getByRole('button', { name: 'Verifica codice' }).click();
  await expect(root(page)).toHaveAttribute('data-otp', '123456');
  await expect(page.getByRole('heading', { name: 'Sessione fresh' })).toBeVisible();
});

test('wrong, expired and exhausted codes have distinct messages, clear and refocus the field', async ({ page }) => {
  await register(page, 'fresh');
  const code = page.getByLabel('Codice di verifica');
  for (const [otp, message] of [
    ['111111', 'Il codice non è corretto'],
    ['222222', 'Il codice è scaduto'],
    ['333333', 'Troppi tentativi'],
  ]) {
    await code.fill(otp);
    await page.getByRole('button', { name: 'Verifica codice' }).click();
    await expect(code).toHaveAccessibleDescription(new RegExp(message));
    await expect(code).toHaveAttribute('aria-invalid', 'true');
    await expect(code).toHaveValue('');
    await expect(code).toBeFocused();
  }
});

test('after closing the browser an unverified account lands on verification and gets a code', async ({ page }) => {
  await register(page, 'unverified');
  await page.reload();
  await expect(page.getByLabel('Email')).toHaveValue('');
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain('example.invalid');
  await submit(page, 'unverified');
  await expect(page.getByRole('heading', { name: 'Controlla la tua posta.' })).toBeVisible();
  await expect(root(page)).toHaveAttribute('data-code-requests', '1');
  await expect(root(page)).toHaveAttribute('data-code-email', 'unverified@example.invalid');
  await expect(page.getByRole('status')).toContainText('Controlla la posta in arrivo');
  // Correcting the address goes back to the sign-in form that led here.
  await page.getByRole('button', { name: 'Correggi email' }).click();
  await expect(page.getByRole('button', { name: 'Accedi', exact: true })).toBeVisible();
  await expect(page.getByLabel('Email')).toHaveValue('unverified@example.invalid');
});

test('a code already received can be entered without requesting another', async ({ page }) => {
  await page.getByRole('button', { name: 'Registrati', exact: true }).click();
  await page.getByRole('button', { name: 'Ho già un codice' }).click();
  await expect(page.getByLabel('Email')).toBeFocused();
  await expect(page.getByLabel('Email')).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('Email').fill('fresh@example.invalid');
  await page.getByRole('button', { name: 'Ho già un codice' }).click();
  await expect(page.getByLabel('Codice di verifica')).toBeFocused();
  await page.getByLabel('Codice di verifica').fill('123456');
  await expect(root(page)).not.toHaveAttribute('data-code-requests', /.+/);
  await page.getByRole('button', { name: 'Verifica codice' }).click();
  await expect(page.getByRole('heading', { name: 'Sessione fresh' })).toBeVisible();
});

test('password recovery answers the same for existing, 404 and unknown addresses', async ({ page }) => {
  const screens: string[] = [];
  for (const name of ['existing', 'unknown', 'nobody']) {
    await page.reload();
    await page.getByRole('button', { name: 'Password dimenticata?' }).click();
    await page.getByLabel('Email').fill(name + '@example.invalid');
    await page.getByRole('button', { name: 'Invia le istruzioni' }).click();
    await expect(page.getByRole('status')).toContainText('Se esiste un account associato, riceverai le istruzioni');
    await expect(page.getByRole('alert')).toHaveCount(0);
    screens.push(await page.locator('.auth-card').innerText());
  }
  expect(new Set(screens).size).toBe(1);
});

test('recovery explains the options for Google-only accounts', async ({ page }) => {
  const google = await page.getByRole('button', { name: /Google/ }).count();
  test.skip(!google, 'Requires VITE_AUTH_SOCIAL_PROVIDERS=google on the local test server');
  await page.getByRole('button', { name: 'Password dimenticata?' }).click();
  await expect(page.locator('.auth-card')).toContainText('Puoi continuare con Google dalla schermata di accesso, oppure impostare da qui anche una password');
});

for (const query of ['auth=reset', 'auth=reset&token=good&error=INVALID_TOKEN']) {
  test('a missing or rejected reset link offers a new request: ' + query, async ({ page }) => {
    await page.goto('/tests/visual/auth.html?' + query);
    await expect(page.getByRole('alert')).toContainText('non è valido o è scaduto');
    await expect(page.locator('#access-password')).toHaveCount(0);
    await page.getByRole('button', { name: 'Richiedi un nuovo link' }).click();
    await expect(page.getByRole('button', { name: 'Invia le istruzioni' })).toBeVisible();
    expect(new URL(page.url()).searchParams.has('auth')).toBe(false);
  });
}

test('an expired or used token rejected on save shows a clear new-link button', async ({ page }) => {
  await page.goto('/tests/visual/auth.html?auth=reset&token=used');
  await page.locator('#access-password').fill('synthetic-new-password');
  await page.getByRole('button', { name: 'Salva la password' }).click();
  await expect(page.getByRole('alert')).toContainText('scaduto o è già stato usato');
  await expect(page.locator('#access-password')).toHaveCount(0);
  await page.getByRole('button', { name: 'Richiedi un nuovo link' }).click();
  await expect(page.getByRole('button', { name: 'Invia le istruzioni' })).toBeVisible();
});

test('field errors sit next to their field and focus the first invalid one', async ({ page }) => {
  await page.getByRole('button', { name: 'Registrati', exact: true }).click();
  const [name, email, password] = [page.getByLabel('Nome'), page.getByLabel('Email'), page.locator('#access-password')];
  await page.locator('button[type=submit]').click();
  await expect(name).toBeFocused();
  for (const [field, message] of [[name, 'Inserisci il tuo nome'], [email, 'Inserisci il tuo indirizzo email'], [password, 'Inserisci la password']] as const) {
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await expect(field).toHaveAccessibleDescription(new RegExp(message));
  }
  await expect(page.locator('.auth-field-error svg')).toHaveCount(3);
  await name.fill('Persona Sintetica');
  await expect(name).not.toHaveAttribute('aria-invalid', 'true');
  await email.fill('incompleta@dominio');
  await password.fill('corta');
  await page.locator('button[type=submit]').click();
  await expect(email).toBeFocused();
  await expect(email).toHaveAccessibleDescription(/indirizzo email completo/);
  await expect(password).toHaveAccessibleDescription(/Usa almeno 12 caratteri.*almeno 12 caratteri/);
  await expect(root(page)).not.toHaveAttribute('data-code-requests', /.+/);
});

test('password fields keep paste and the 12 to 128 policy', async ({ page }) => {
  await page.getByRole('button', { name: 'Registrati', exact: true }).click();
  const password = page.locator('#access-password');
  await expect(password).toHaveAttribute('minlength', '12');
  await expect(password).toHaveAttribute('maxlength', '128');
  await expect(password).toHaveAccessibleDescription('Usa almeno 12 caratteri.');
  expect(await password.evaluate(input => input.dispatchEvent(new ClipboardEvent('paste', { cancelable: true, bubbles: true })))).toBe(true);
});

test('offline state is announced before submitting and clears on reconnection', async ({ page, context }) => {
  await context.setOffline(true);
  await expect(page.getByRole('status')).toContainText('Sei offline');
  await expect(root(page)).not.toHaveAttribute('data-attempts', /.+/);
  await context.setOffline(false);
  await expect(page.getByRole('status')).toHaveCount(0);
});

test('too many requests: every submit waits, longer each time, and says how long', async ({ page }) => {
  const send = page.locator('button[type=submit]');
  for (const seconds of [10, 20]) {
    await submit(page, 'limited');
    await expect(page.getByRole('alert')).toContainText('troppi tentativi');
    await expect(send).toBeDisabled();
    await expect(send).toHaveText(new RegExp('Riprova tra ' + seconds + ' s'));
    await page.locator('#access-password').press('Enter');
    await page.clock.runFor(seconds * 1000 + 1000);
    await expect(send).toBeEnabled();
  }
  await expect(page.locator('html')).toHaveAttribute('data-attempts', '2');
});

test('a changed password is announced to its owner once and the sealed notice leaves the address', async ({ page }) => {
  const notice = 'A'.repeat(80);
  const sent: unknown[] = [];
  await page.route('**/api/auth-notice', route => { sent.push(route.request().postDataJSON()); return route.fulfill({ status: 204 }); });
  await page.goto('/tests/visual/auth.html?auth=reset&notice=' + notice + '&token=good');
  await expect(page.locator('#access-password')).toBeVisible();
  expect(page.url()).not.toContain(notice);
  expect(page.url()).not.toContain('token=');
  await page.locator('#access-password').fill('synthetic-new-password');
  await page.getByRole('button', { name: 'Salva la password' }).click();
  await page.waitForURL(/auth=password-updated/);
  expect(sent).toEqual([{ notice }]);
});

test('a refused password change is not announced', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/auth-notice', route => { calls += 1; return route.fulfill({ status: 204 }); });
  await page.goto('/tests/visual/auth.html?auth=reset&notice=' + 'A'.repeat(80) + '&token=used');
  await page.locator('#access-password').fill('synthetic-new-password');
  await page.getByRole('button', { name: 'Salva la password' }).click();
  await expect(page.getByRole('alert')).toContainText('scaduto o è già stato usato');
  expect(calls).toBe(0);
});
