#!/usr/bin/env node
// Cross-account isolation smoke check against a TEMPORARY Neon branch with the real Data API.
// Never point it at production. Writes one synthetic customer and quote as account A, then deletes them.
//
// Usage (values from the environment only, never on the command line or in the repo):
//   NEON_BRANCH_DATABASE_URL  owner connection string of the branch (catalog checks via `psql`)
//   NEON_BRANCH_DATA_API_URL  Data API base URL of the same branch (…/rest/v1)
//   NEON_TEST_JWT_A           access token of test account A on that branch
//   NEON_TEST_JWT_B           access token of a different test account B
//   NEON_BRANCH_CONFIRM       must be "not-production"
//   node scripts/neon-branch-check.mjs
// Exit 0 = all checks passed, 1 = a check failed, 2 = missing/invalid configuration.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const fail = (code, message) => { console.error(message); process.exit(code); };
const env = (name) => process.env[name] || fail(2, `Manca la variabile ${name} (uso in testa allo script).`);

const dbUrl = new URL(env('NEON_BRANCH_DATABASE_URL'));
const api = env('NEON_BRANCH_DATA_API_URL').replace(/\/+$/, '');
const jwtA = env('NEON_TEST_JWT_A');
const jwtB = env('NEON_TEST_JWT_B');
if (env('NEON_BRANCH_CONFIRM') !== 'not-production') fail(2, 'NEON_BRANCH_CONFIRM deve valere "not-production".');

// Both URLs must name the same Neon endpoint, otherwise the checks would mix two branches.
const endpoint = (host) => host.split('.')[0].replace(/-pooler$/, '');
if (endpoint(dbUrl.hostname) !== endpoint(new URL(api).hostname)) fail(2, 'Connection string e Data API non sono dello stesso endpoint.');

const sub = (jwt) => {
  try { return JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString('utf8')).sub || ''; } catch { return ''; }
};
const userA = sub(jwtA);
const userB = sub(jwtB);
if (!userA || !userB || userA === userB) fail(2, 'Servono due JWT validi di due account diversi.');

// Password goes through the environment, not argv.
const sql = (query) => execFileSync('psql', ['-X', '-v', 'ON_ERROR_STOP=1', '-qAt', '-c', query], {
  encoding: 'utf8',
  env: {
    ...process.env,
    PGHOST: dbUrl.hostname,
    PGPORT: dbUrl.port || '5432',
    PGUSER: decodeURIComponent(dbUrl.username),
    PGPASSWORD: decodeURIComponent(dbUrl.password),
    PGDATABASE: decodeURIComponent(dbUrl.pathname.slice(1)),
    PGSSLMODE: dbUrl.searchParams.get('sslmode') || 'require',
  },
}).trim();

async function call(jwt, method, path, body) {
  const response = await fetch(`${api}/${path}`, {
    method,
    headers: {
      ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}),
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  let data = null;
  try { data = await response.json(); } catch { /* empty body */ }
  return { status: response.status, rows: Array.isArray(data) ? data : [], ok: response.ok };
}

let failures = 0;
const check = (passed, label) => { console.log(`${passed ? 'ok' : 'FAIL'} - ${label}`); if (!passed) failures++; };
// "Nothing happened": an empty 2xx (RLS filtered) or a permission refusal. A 5xx or a bad URL is not a pass.
const nothing = (r) => (r.ok && r.rows.length === 0) || r.status === 401 || r.status === 403;
const refused = (r) => [400, 401, 403, 409].includes(r.status);

const clientId = `smoke-c-${randomUUID()}`;
const quoteId = `smoke-q-${randomUUID()}`;

try {
  check(sql("SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p') AND NOT c.relrowsecurity") === '0',
    'RLS attiva su tutte le tabelle di public');
  check(sql("SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE p.prosecdef AND n.nspname NOT IN ('pg_catalog','information_schema','auth','neon_auth') AND EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE')") === '0',
    'nessuna funzione SECURITY DEFINER eseguibile da PUBLIC');

  const created = await call(jwtA, 'POST', 'clients', { id: clientId, user_id: userA, name: 'Smoke A' });
  const quote = await call(jwtA, 'POST', 'quotes', { id: quoteId, client_id: clientId, user_id: userA, quote_data: {} });
  if (!created.ok || !quote.ok) throw new Error(`setup account A rifiutato (HTTP ${created.status}/${quote.status})`);
  if (sql(`SELECT count(*) FROM public.quotes WHERE id='${quoteId}'`) !== '1') throw new Error('la riga non è nel database della connection string');
  check((await call(jwtA, 'GET', `quotes?id=eq.${quoteId}`)).rows.length === 1, 'A legge il proprio preventivo');

  for (const [table, id] of [['clients', clientId], ['quotes', quoteId]]) {
    check(nothing(await call(jwtB, 'GET', `${table}?id=eq.${id}`)), `B non legge ${table} di A`);
    check(nothing(await call(jwtB, 'PATCH', `${table}?id=eq.${id}`, table === 'clients' ? { name: 'B' } : { quote_data: { b: 1 } })), `B non modifica ${table} di A`);
    check(nothing(await call(jwtB, 'DELETE', `${table}?id=eq.${id}`)), `B non elimina ${table} di A`);
  }
  for (const table of ['company_settings', 'quote_deliveries']) {
    check(nothing(await call(jwtB, 'GET', `${table}?user_id=eq.${encodeURIComponent(userA)}`)), `B non legge ${table} di A`);
  }
  check(refused(await call(jwtB, 'POST', 'clients', { id: `${clientId}-x`, user_id: userA, name: 'x' })), 'B non crea clienti per A');
  check(refused(await call(jwtB, 'POST', 'quotes', { id: `${quoteId}-y`, client_id: clientId, user_id: userB, quote_data: {} })), 'B non aggancia un preventivo al cliente di A');
  const anonymous = await call(null, 'GET', `clients?id=eq.${clientId}`);
  check(nothing(anonymous) || anonymous.status === 400, 'senza token non si legge nulla');
  check(sql(`SELECT c.name || '|' || q.quote_data::text || '|' || (c.deleted_at IS NULL) FROM public.clients c JOIN public.quotes q ON q.client_id=c.id WHERE q.id='${quoteId}'`) === 'Smoke A|{}|true',
    'i dati di A sono invariati');
} catch (error) {
  check(false, error instanceof Error ? error.message.split('\n')[0] : String(error));
} finally {
  // Cleanup by the owner connection: covers rows a broken policy let B create or move.
  try {
    sql(`DELETE FROM public.quotes WHERE id IN ('${quoteId}','${quoteId}-y'); DELETE FROM public.clients WHERE id IN ('${clientId}','${clientId}-x')`);
  } catch {
    check(false, `pulizia non riuscita: eliminare a mano le righe ${clientId}`);
  }
}

console.log(failures ? `${failures} controlli falliti` : 'ALL OK');
process.exit(failures ? 1 : 0);
