import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// #55 invitations through the real app and SDK: every request to auth and data hosts is answered
// here. Expired, revoked and reused links; the token kept across sign-in and never exposed; the
// «Collaboratori» states; axe.
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const TOKEN = 'Abcdefghijklmnopqrstuvwxyz0123456789_-ABCDE';
const timestamp = '2026-01-01T00:00:00.000Z';

async function install(context: BrowserContext, options: { signedIn?: boolean; status?: string; previewError?: string; minVersion?: string } = {}) {
  const origin = new URL(test.info().project.use.baseURL!).origin;
  const headers = {
    'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS', 'Access-Control-Expose-Headers': 'content-range',
  };
  const state = { signedIn: options.signedIn ?? true, joined: false, status: options.status ?? 'valid', requested: [] as string[], rpc: [] as { fn: string; body: Record<string, unknown> }[] };
  // A sandbox without a network interface reports offline: the hosts below are all mocked.
  await context.addInitScript(() => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true }));
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    state.requested.push(request.url(), request.headers().referer ?? '');
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue();
    const auth = url.hostname === 'auth.example.invalid';
    if (!auth && url.hostname !== 'data.example.invalid') return route.abort();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...headers, 'Access-Control-Allow-Headers': request.headers()['access-control-request-headers'] || '*' } });
    const respond = (json: unknown, status = 200, extra = {}) => route.fulfill({ status, headers: { ...headers, ...extra }, json });
    if (auth) {
      const session = () => {
        if (!state.signedIn) return null;
        const jwt = `synthetic.${Buffer.from(JSON.stringify({ sub: 'laura', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64')}.synthetic`;
        return {
          user: { id: 'laura', name: 'Laura Verdi', email: 'laura@example.invalid', emailVerified: true, createdAt: timestamp, updatedAt: timestamp },
          session: { id: 's', userId: 'laura', token: jwt, expiresAt: '2099-01-01T00:00:00.000Z', createdAt: timestamp, updatedAt: timestamp },
        };
      };
      if (/\/get-session\/?$/.test(url.pathname)) return respond(session());
      if (/\/sign-in\/email$/.test(url.pathname)) { state.signedIn = true; const now = session()!; return respond({ redirect: false, token: now.session.token, user: now.user }); }
      return route.abort();
    }
    const name = url.pathname.split('/').at(-1)!;
    if (url.pathname.includes('/rpc/')) {
      const body = request.postDataJSON() ?? {};
      state.rpc.push({ fn: name, body });
      if (name === 'myllo_schema_info') return respond({ migrations: ['0004'], flags: { invites: { enabled: true, min_client_version: options.minVersion ?? null } } });
      if (name === 'myllo_invite_preview') {
        if (options.previewError) return respond({ code: 'P0001', message: options.previewError }, 400);
        return respond([{ workspace_id: 'ws_marco', workspace_name: 'Colori Bianchi', label: 'Laura ufficio', role: 'member', expires_at: '2027-01-01T00:00:00Z', status: state.status }]);
      }
      if (name === 'myllo_accept_invite') {
        if (state.status !== 'valid') return respond({ code: 'P0001', message: `myllo:invite_${state.status}` }, 400);
        state.joined = true;
        state.status = 'used';
        return respond('ws_marco');
      }
      return respond({ code: 'PGRST202', message: 'no function' }, 404);
    }
    // A server without 0003: no trash or revision columns.
    if (/\b(revision|deleted_at|deleted_with_client)\b/.test(decodeURIComponent(url.search))) return respond({ code: '42703', message: 'column does not exist' }, 400);
    if (name === 'workspace_members') {
      const rows = [{ workspace_id: 'ws_laura', user_id: 'laura', role: 'owner' }, ...(state.joined ? [{ workspace_id: 'ws_marco', user_id: 'laura', role: 'member' }] : [])];
      return respond(rows);
    }
    if (name === 'company_settings') return respond({ settings: null });
    if (request.method() === 'GET') return respond([], 200, { 'content-range': '*/0' });
    return respond([]);
  });
  return state;
}

async function axe(page: Page) {
  await page.waitForTimeout(300);
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(violations, violations.map(v => `${v.id} ${v.help} ${v.nodes.map(n => n.target.join(' ')).join(', ')}`).join('\n')).toEqual([]);
}
const stored = (page: Page) => page.evaluate(() => sessionStorage.getItem('myllo.invite'));
const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { level: 1, name });

test('a valid link: preview, the token leaves the address, accept opens the impresa', async ({ page, context }) => {
  const state = await install(context);
  await page.goto(`/#/invito/${TOKEN}`);
  await expect(heading(page, 'Ti hanno invitato in «Colori Bianchi»')).toBeVisible();
  expect(page.url()).not.toContain(TOKEN);
  expect(await page.evaluate(() => JSON.stringify([history.state, { ...localStorage }, location.href]))).not.toContain(TOKEN);
  expect(await stored(page)).toBe(TOKEN);
  await expect(page.getByLabel('Il tuo nome')).toHaveValue('Laura Verdi');
  await axe(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  await axe(page);
  await page.getByRole('button', { name: 'Entra nell’impresa' }).click();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/');
  expect(await stored(page)).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem('myllo:workspaces:laura'))).toContain('"active":"ws_marco"');
  expect(state.rpc.find(c => c.fn === 'myllo_accept_invite')?.body).toEqual({ p_token: TOKEN, p_display_name: 'Laura Verdi' });
  // Only request bodies carried the token: no URL, no Referer.
  expect(state.requested.filter(value => value.includes(TOKEN) && !value.includes('#/invito/'))).toEqual([]);
});

test('the token survives the sign-in', async ({ page, context }) => {
  await install(context, { signedIn: false });
  await page.goto(`/#/invito/${TOKEN}`);
  await expect(page.getByRole('heading', { name: 'Bentornato.' })).toBeVisible();
  expect(page.url()).not.toContain(TOKEN);
  await page.reload();
  await page.getByLabel('Email', { exact: true }).fill('laura@example.invalid');
  await page.getByLabel('Password', { exact: true }).fill('una-password-sintetica');
  await page.getByRole('button', { name: 'Accedi', exact: true }).click();
  await expect(heading(page, 'Ti hanno invitato in «Colori Bianchi»')).toBeVisible();
});

for (const [status, title] of [['expired', 'Invito scaduto'], ['revoked', 'Invito revocato'], ['used', 'Invito già usato']] as const) {
  test(`${status} link: clear copy, no accept, token dropped`, async ({ page, context }) => {
    await install(context, { status });
    await page.goto(`/#/invito/${TOKEN}`);
    await expect(heading(page, title)).toBeVisible();
    await expect(page.getByText('Chiedi un nuovo link a chi ti ha invitato.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Entra nell’impresa' })).toHaveCount(0);
    expect(await stored(page)).toBeNull();
    await axe(page);
  });
}

test('a link reused between preview and accept, and a second visit', async ({ page, context }) => {
  const state = await install(context);
  await page.goto(`/#/invito/${TOKEN}`);
  await expect(heading(page, /Colori Bianchi/)).toBeVisible();
  state.status = 'used';
  await page.getByRole('button', { name: 'Entra nell’impresa' }).click();
  await expect(heading(page, 'Invito già usato')).toBeVisible();
  await page.reload();
  await expect(heading(page, 'Apri di nuovo il link dell’invito')).toBeVisible();
});

test('unknown link, already a member, old client', async ({ page, context }) => {
  const state = await install(context, { previewError: 'myllo:invite_not_found' });
  await page.goto(`/#/invito/${TOKEN}`);
  await expect(heading(page, 'Link non valido')).toBeVisible();
  await context.unrouteAll();
  Object.assign(state, await install(context, { status: 'already_member' }));
  await page.goto('/#/');
  await page.goto(`/#/invito/${TOKEN}`);
  await expect(heading(page, 'Fai già parte di «Colori Bianchi»')).toBeVisible();
  await context.unrouteAll();
  await install(context, { minVersion: '99.0.0' });
  await page.reload();
  await expect(heading(page, 'Aggiorna Myllo')).toBeVisible();
});

for (const theme of ['light', 'dark']) {
  test(`Collaboratori states and Cambia impresa (${theme})`, async ({ page }) => {
    const open = (state: string) => page.goto(`/tests/visual/collaborators.html?state=${state}&theme=${theme}`);
    await open('off');
    await expect(page.getByText('Gli inviti non sono attivi in questo momento.')).toBeVisible();
    await expect(page.getByRole('button', { name: /Invita/ })).toHaveCount(0);
    await open('update');
    await expect(page.getByText(/aggiorna Myllo/)).toBeVisible();
    await open('failed');
    await page.getByRole('button', { name: 'Riprova' }).click();
    await expect(page.locator('body')).toHaveAttribute('data-retried', 'yes');
    await axe(page);
    await open('solo');
    await expect(page.getByRole('heading', { name: 'Per ora lavori solo tu' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Come funziona l’invito' })).toBeVisible();
    await expect(page.getByRole('term')).toHaveText(['Titolare', 'Collaboratore']);
    await expect(page.getByRole('button', { name: 'Cambia impresa' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Invita un collaboratore' }).click();
    await page.getByRole('button', { name: 'Crea il link di invito' }).click();
    await expect(page.getByRole('button', { name: 'WhatsApp' })).toBeVisible();
    await page.getByRole('button', { name: 'Copia link' }).click();
    await expect(page.getByText('Link copiato.')).toBeVisible();
    await axe(page);
    await open('team');
    await expect(page.getByText('Scade il 2 gennaio')).toBeVisible();
    await axe(page);
    await page.getByRole('button', { name: 'Azioni per Laura Verdi' }).click();
    await page.getByRole('menuitem', { name: 'Togli accesso' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Togli accesso' }).click();
    await expect(page.getByRole('alertdialog').getByRole('alert')).toContainText('Serve la connessione');
    await axe(page);
    await page.getByRole('button', { name: 'Annulla' }).click();
    await page.getByRole('button', { name: 'Cambia impresa' }).click();
    await page.getByRole('button', { name: 'Edil Rossi' }).click();
    await expect(page.getByText(/Ci sono 2 modifiche/)).toBeVisible();
    await axe(page);
    await page.getByRole('dialog').getByRole('button', { name: 'Cambia impresa' }).click();
    await expect(page.locator('body')).toHaveAttribute('data-switched', 'b');
    await open('collaborator');
    await expect(page.getByRole('button', { name: 'Esci dall’impresa' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Azioni per|Invita/ })).toHaveCount(0);
    const small = await page.locator('.collaborators button').evaluateAll(nodes => nodes.filter(n => n.getBoundingClientRect().height < 44).length);
    expect(small).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}
