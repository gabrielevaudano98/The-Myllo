// 0004 imprese (#55, ADR 0011). Static checks on the SQL, plus a down/up round trip with
// collaborator data on a throwaway local PostgreSQL cluster (skipped when PostgreSQL is
// not installed; the main proof is `npm run test:migrations`).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, mkdtempSync, writeFileSync, chmodSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const read = (path) => readFileSync(join(root, path), 'utf8');
const up = read('database/migrations/0004_workspaces.sql');
const down = read('database/migrations/0004_workspaces.down.sql');
const code = (sql) => sql.replace(/--.*$/gm, '');

test('owner policies are replaced, never kept alongside the membership ones (R-01)', () => {
  for (const name of ['clients_owner_all', 'quotes_owner_all', 'settings_owner_all', 'quote_deliveries_owner_select', 'quote_deliveries_owner_insert']) {
    assert.match(up, new RegExp(`DROP POLICY IF EXISTS ${name} ON`));
    assert.doesNotMatch(code(up), new RegExp(`CREATE POLICY ${name}\\b`));
  }
  assert.doesNotMatch(code(up), /FOR ALL TO authenticated/);
  for (const m of code(up).matchAll(/CREATE POLICY (\w+) ON public\.(clients|quotes|company_settings|quote_deliveries) ([^;]+);/g)) {
    assert.match(m[3], /myllo_my_workspaces\('(viewer|member|owner)'\)\)::text\[\]/, `${m[1]} is membership based (initplan)`);
  }
  assert.match(up, /^BEGIN;/m);
  assert.match(up, /^COMMIT;/m);
});

test('every SECURITY DEFINER function has a fixed search_path and no PUBLIC execute', () => {
  const fns = [...code(up).matchAll(/CREATE OR REPLACE FUNCTION (public\.\w+)\(([^)]*)\)[\s\S]*?(?=\$\$)/g)];
  assert.ok(fns.length >= 15);
  for (const [header, name] of fns) {
    if (!/SECURITY DEFINER/.test(header)) continue;
    assert.match(header, /SET search_path = pg_catalog, public/, `${name} search_path`);
    assert.match(up, new RegExp(`REVOKE ALL ON FUNCTION ${name.replace('.', '\\.')}\\([^)]*\\) FROM PUBLIC, anonymous`), `${name} revoked`);
  }
});

test('idempotent statements and invites disabled by default', () => {
  assert.ok(!/CREATE TABLE(?! IF NOT EXISTS)/.test(code(up)));
  assert.ok(!/CREATE (UNIQUE )?INDEX(?! IF NOT EXISTS)/.test(code(up)));
  for (const m of code(up).matchAll(/CREATE POLICY (\w+)/g)) assert.match(up, new RegExp(`DROP POLICY IF EXISTS ${m[1]} `));
  for (const m of code(up).matchAll(/CREATE TRIGGER (\w+)/g)) assert.match(up, new RegExp(`DROP TRIGGER IF EXISTS ${m[1]} `));
  assert.match(up, /INSERT INTO public\.myllo_flags \(name, enabled\) VALUES \('invites', false\) ON CONFLICT \(name\) DO NOTHING/);
  assert.doesNotMatch(code(up), /quote_data\s*=/, 'document data never written');
});

test('down migration is marked destructive and undoes every object', () => {
  assert.match(down, /^-- DISTRUTTIVO: /);
  for (const m of code(up).matchAll(/CREATE OR REPLACE FUNCTION (public\.\w+)\(([^)]*)\)/g)) {
    if (/myllo_(quotes_trash_stamp|clients_trash_cascade)/.test(m[1])) continue; // restored to their 0003 body
    assert.match(down, new RegExp(`DROP FUNCTION IF EXISTS ${m[1].replace('.', '\\.')}\\(`), `${m[1]} dropped`);
  }
  for (const m of code(up).matchAll(/CREATE TABLE IF NOT EXISTS (public\.\w+)/g)) assert.match(down, new RegExp(`DROP TABLE IF EXISTS ${m[1].replace('.', '\\.')};`));
  for (const name of ['clients_owner_all', 'quotes_owner_all', 'settings_owner_all', 'quote_deliveries_owner_select', 'quote_deliveries_owner_insert']) {
    assert.match(down, new RegExp(`CREATE POLICY ${name}\\b`));
  }
  assert.match(down, /ADD CONSTRAINT quotes_client_owner_fk/);
});

test('sql tests exist for 0004', () => {
  const files = readdirSync(join(root, 'database/tests'));
  assert.ok(files.includes('0004_workspaces.sql') && files.includes('0004_explain.sql'));
});

// ---------------------------------------------------------------------------
// Down/up round trip with a collaborator's rows (local cluster).
// ---------------------------------------------------------------------------
const pgBin = process.env.PG_BIN || (() => {
  try {
    const versions = readdirSync('/usr/lib/postgresql').sort((a, b) => Number(a) - Number(b));
    return versions.length ? `/usr/lib/postgresql/${versions.at(-1)}/bin` : '';
  } catch { return ''; }
})();
const isRoot = process.getuid?.() === 0;
const canRunAsPostgres = !isRoot || spawnSync('id', ['postgres']).status === 0;
const skip = !pgBin || !existsSync(join(pgBin, 'initdb')) || !canRunAsPostgres ? 'PostgreSQL not available' : false;

const roundTrip = String.raw`
set -euo pipefail
BIN="$1"; ROOT="$2"; WORK="$3"; PORT=$((54400 + RANDOM % 500))
export PGHOST="$WORK" PGPORT="$PORT" PGUSER=postgres PGDATABASE=myllo PGOPTIONS="-c client_min_messages=warning"
trap '"$BIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true' EXIT
"$BIN/initdb" -D "$WORK/data" -U postgres --auth=trust >/dev/null
"$BIN/pg_ctl" -D "$WORK/data" -o "-k $WORK -p $PORT -c listen_addresses=''" -l "$WORK/log" -w start >/dev/null
S() { "$BIN/psql" -v ON_ERROR_STOP=1 -qAt "$@"; }
P() { S -U neondb_owner "$@"; }
S -d postgres -c "CREATE ROLE neondb_owner LOGIN NOSUPERUSER CREATEDB CREATEROLE NOBYPASSRLS; CREATE ROLE authenticated NOLOGIN; CREATE ROLE anonymous NOLOGIN; GRANT authenticated, anonymous TO neondb_owner WITH INHERIT FALSE, SET TRUE;"
S -d postgres -c "CREATE DATABASE myllo OWNER neondb_owner"
S -c "CREATE SCHEMA auth; CREATE FUNCTION auth.user_id() RETURNS text LANGUAGE sql STABLE AS \$\$ SELECT nullif(current_setting('app.uid', true), '') \$\$; GRANT USAGE ON SCHEMA auth TO neondb_owner, authenticated, anonymous;"
P -f "$ROOT/database/schema.sql" >/dev/null
for f in 0002_quote_deliveries 0003_trash_and_revisions 0004_workspaces; do P -f "$ROOT/database/migrations/$f.sql" >/dev/null; done
P >/dev/null <<'SQL'
INSERT INTO clients (id, user_id, name) VALUES ('cm', 'M', 'Cliente di Marco');
INSERT INTO quotes (id, client_id, user_id, quote_data) VALUES ('qm', 'cm', 'M', '{"a":1}');
UPDATE myllo_flags SET enabled = true WHERE name = 'invites';
SET ROLE authenticated;
SET app.uid = 'M';
CREATE TEMP TABLE tok AS SELECT token FROM myllo_create_invite('ws_M', 'Laura');
SET app.uid = 'L';
SELECT myllo_accept_invite((SELECT token FROM tok));
INSERT INTO clients (id, user_id, workspace_id, name) VALUES ('cl', 'L', 'ws_M', 'Cliente creato da Laura');
INSERT INTO quotes (id, client_id, user_id, workspace_id, quote_data) VALUES ('ql', 'cm', 'L', 'ws_M', '{"b":2}'), ('ql2', 'cl', 'L', 'ws_M', '{"c":3}');
INSERT INTO quote_deliveries (user_id, quote_id, client_id, idempotency_key, status) VALUES ('L', 'ql', 'cm', 'k1', 'accepted');
SQL
SNAP() { P -c "SELECT string_agg(id || ':' || quote_data::text || ':' || quote_number, ',' ORDER BY id) FROM quotes"; }
BEFORE="$(SNAP)"
P -f "$ROOT/database/migrations/0004_workspaces.down.sql" >/dev/null
[ "$(SNAP)" = "$BEFORE" ] || { echo "down changed documents"; exit 1; }
[ "$(P -c "SELECT string_agg(DISTINCT user_id, ',') FROM (SELECT user_id FROM clients UNION ALL SELECT user_id FROM quotes UNION ALL SELECT user_id FROM quote_deliveries) x")" = M ] || { echo "rows not returned to the Titolare"; exit 1; }
[ "$(P -c "SELECT count(*) FROM pg_policies WHERE policyname IN ('clients_owner_all','quotes_owner_all','settings_owner_all','quote_deliveries_owner_select','quote_deliveries_owner_insert')")" = 5 ] || { echo "owner policies not restored"; exit 1; }
[ "$(P -c "SELECT convalidated FROM pg_constraint WHERE conname = 'quotes_client_owner_fk'")" = t ] || { echo "old FK not restored"; exit 1; }
[ "$(P -c "SELECT to_regclass('public.workspaces') IS NULL AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND column_name='workspace_id')")" = t ] || { echo "0004 objects left"; exit 1; }
[ "$(P -c "SET ROLE authenticated; SET app.uid='M'; SELECT count(*) FROM quotes")" = 3 ] || { echo "Marco does not see every quote after down"; exit 1; }
[ "$(P -c "SET ROLE authenticated; SET app.uid='M'; SELECT count(*) FROM quote_deliveries")" = 1 ] || { echo "send record lost after down"; exit 1; }
[ "$(P -c "SET ROLE authenticated; SET app.uid='L'; SELECT count(*) FROM quotes")" = 0 ] || { echo "Laura keeps access after down"; exit 1; }
# Up again after down (roll-forward), then 0003 and 0002 down still work.
P -f "$ROOT/database/migrations/0004_workspaces.sql" >/dev/null
[ "$(P -c "SET ROLE authenticated; SET app.uid='M'; SELECT count(*) FROM quotes")" = 3 ] || { echo "re-up broke Marco"; exit 1; }
[ "$(P -c "SELECT count(*) FROM workspace_members")" = 1 ] || { echo "re-up membership"; exit 1; }
for f in 0004_workspaces 0003_trash_and_revisions 0002_quote_deliveries; do P -f "$ROOT/database/migrations/$f.down.sql" >/dev/null; done
[ "$(SNAP)" = "$BEFORE" ] || { echo "full down changed documents"; exit 1; }
echo ROUNDTRIP_OK
`;

test('down migration with collaborator data returns everything to the Titolare, up again works', { skip, timeout: 60_000 }, () => {
  const work = mkdtempSync(join(tmpdir(), 'myllo-0004-'));
  try {
    const script = join(work, 'roundtrip.sh');
    writeFileSync(script, roundTrip);
    chmodSync(work, 0o777);
    chmodSync(script, 0o755);
    const args = [script, pgBin, root, work];
    const result = isRoot
      ? spawnSync('runuser', ['-u', 'postgres', '--', 'bash', ...args], { encoding: 'utf8' })
      : spawnSync('bash', args, { encoding: 'utf8' });
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stdout, /ROUNDTRIP_OK/);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
