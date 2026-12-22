// Throwaway local PostgreSQL cluster for the compatibility matrix (#68). Same stand-ins for Neon as
// scripts/verify-migrations.sh: non-superuser owner, Data API roles, auth.user_id(). Never Neon.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const MIGRATIONS = join(ROOT, 'database/migrations');
const AS_POSTGRES = process.getuid?.() === 0;

function findBin() {
  const candidates = [process.env.PG_BIN];
  try { candidates.push(...readdirSync('/usr/lib/postgresql').sort((a, b) => b - a).map(v => `/usr/lib/postgresql/${v}/bin`)); } catch { /* none */ }
  return candidates.find(dir => dir && existsSync(join(dir, 'initdb')));
}
const BIN = findBin();
export const clusterSkip = BIN ? false : 'PostgreSQL binaries not found (set PG_BIN)';

/** initdb/pg_ctl refuse root: run them as the postgres user, as verify-migrations.sh does. */
const server = (cmd, args) => AS_POSTGRES
  ? execFileSync('runuser', ['-u', 'postgres', '--', cmd, ...args], { cwd: '/tmp', stdio: 'pipe' })
  : execFileSync(cmd, args, { stdio: 'pipe' });

export const versions = () => readdirSync(MIGRATIONS).filter(f => /^\d{4}_.*\.sql$/.test(f) && !f.endsWith('.down.sql')).sort().map(f => f.slice(0, 4));
export const migrationFile = (version, down = false) => join(MIGRATIONS,
  readdirSync(MIGRATIONS).find(f => f.startsWith(`${version}_`) && f.endsWith('.down.sql') === down));

export class SqlError extends Error {
  constructor(code, message, detail) { super(message); this.code = code; this.detail = detail; }
}

export function startCluster() {
  const work = mkdtempSync(join(tmpdir(), 'myllo-compat-'));
  if (AS_POSTGRES) execFileSync('chown', ['postgres', work]);
  const data = join(work, 'data');
  server(join(BIN, 'initdb'), ['-D', data, '-U', 'postgres', '--auth=trust']);
  server(join(BIN, 'pg_ctl'), ['-D', data, '-o', `-k ${work} -c listen_addresses=''`, '-l', join(work, 'log'), '-w', 'start']);

  const psql = (args, { input, user = 'neondb_owner', db = 'myllo' } = {}) => {
    try {
      return execFileSync(join(BIN, 'psql'), ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose', '-h', work, '-U', user, '-d', db, ...args], {
        input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024,
        env: { ...process.env, PGOPTIONS: '-c client_min_messages=warning' },
      }).replace(/\n$/, '');
    } catch (error) {
      const text = String(error.stderr ?? error.message);
      const match = /(?:ERROR|FATAL):\s+([0-9A-Z]{5}):\s+(.*)/.exec(text);
      if (!match) throw error;
      throw new SqlError(match[1], match[2], /DETAIL:\s+(.*)/.exec(text)?.[1]);
    }
  };

  psql([], { user: 'postgres', db: 'postgres', input: `
    CREATE ROLE neondb_owner LOGIN NOSUPERUSER CREATEDB CREATEROLE NOBYPASSRLS NOREPLICATION;
    CREATE ROLE authenticated NOLOGIN;
    CREATE ROLE anonymous NOLOGIN;
    GRANT authenticated, anonymous TO neondb_owner WITH INHERIT FALSE, SET TRUE;
    CREATE DATABASE myllo OWNER neondb_owner;` });
  psql([], { user: 'postgres', input: `
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.user_id() RETURNS text LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.uid', true), '') $$;
    GRANT USAGE ON SCHEMA auth TO neondb_owner, authenticated, anonymous;` });
  psql(['-c', 'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO authenticated, anonymous']);
  psql(['-f', join(ROOT, 'database/schema.sql')]);

  return {
    /** Run SQL as the database owner; returns the raw psql output. */
    sql: text => psql([], { input: text }),
    /** Run SQL as a signed-in user through the Data API role (RLS applies). */
    as: (uid, text) => psql([], { input: `SET ROLE authenticated;\nSET app.uid = '${uid.replaceAll("'", "''")}';\n${text}` }),
    json(text) { return JSON.parse(this.sql(`SELECT coalesce(json_agg(t), '[]') FROM (${text}) t`) || '[]'); },
    migrate(...list) { for (const v of list) psql(['-f', migrationFile(v)]); },
    revert(...list) { for (const v of list) psql(['-f', migrationFile(v, true)]); },
    stop() {
      try { server(join(BIN, 'pg_ctl'), ['-D', data, '-m', 'immediate', 'stop']); } finally { rmSync(work, { recursive: true, force: true }); }
    },
  };
}

export const upTo = last => versions().filter(v => v <= last);
