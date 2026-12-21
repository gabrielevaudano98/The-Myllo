#!/usr/bin/env bash
# Isolated migration + restore proof (#27/#32). Uses a throwaway local PostgreSQL cluster, never Neon
# or production. Synthetic data only (tests/fixtures/quote-payloads.json).
# Needs PostgreSQL binaries (initdb, pg_ctl, psql, pg_dump) and a non-root user (or run via runuser).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BIN="${PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
[ -x "$BIN/initdb" ] || { echo "SKIP: PostgreSQL binaries not found (set PG_BIN)"; exit 3; }
if [ "$(id -u)" = 0 ]; then if command -v runuser >/dev/null && id postgres >/dev/null 2>&1; then exec runuser -u postgres -- env PG_BIN="$BIN" bash "$0" "$@"; else echo "Run as a non-root user"; exit 1; fi; fi
WORK="$(mktemp -d)"; PORT="${PGPORT:-54329}"; export PGHOST="$WORK" PGPORT="$PORT" PGUSER=postgres
trap '"$BIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$WORK"' EXIT
"$BIN/initdb" -D "$WORK/data" -U postgres --auth=trust >/dev/null
"$BIN/pg_ctl" -D "$WORK/data" -o "-k $WORK -p $PORT -c listen_addresses=''" -l "$WORK/log" -w start >/dev/null
export PGOPTIONS="-c client_min_messages=warning"
P() { "$BIN/psql" -v ON_ERROR_STOP=1 -qAt "$@"; }
ok() { echo "ok - $1"; }

P -c "CREATE DATABASE myllo" -d postgres
export PGDATABASE=myllo
# Stand-ins for what Neon Auth/Data API provide: the authenticated role and auth.user_id().
P <<'SQL'
CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth;
CREATE FUNCTION auth.user_id() RETURNS text LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.uid', true), '') $$;
GRANT USAGE ON SCHEMA auth TO authenticated;
SQL

# 1. Baseline schema, applied twice (idempotent).
P -f "$ROOT/database/schema.sql" >/dev/null; P -f "$ROOT/database/schema.sql" >/dev/null
ok "baseline schema applies and is idempotent"

# 2. Fixture: two synthetic accounts, every payload variant for account A.
node -e '
const {cases}=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));
const q=s=>"$j$"+JSON.stringify(s)+"$j$";
let sql="INSERT INTO clients(id,user_id,name) VALUES(\x27c1\x27,\x27userA\x27,\x27Cliente A\x27),(\x27c2\x27,\x27userB\x27,\x27Cliente B\x27);\n";
for(const k of cases) sql+=`INSERT INTO quotes(id,client_id,user_id,quote_data) VALUES(\x27${k.id}\x27,\x27c1\x27,\x27userA\x27,${q(k.payload)}::jsonb);\n`;
sql+="INSERT INTO quotes(id,client_id,user_id,quote_data) VALUES(\x27qB\x27,\x27c2\x27,\x27userB\x27,\x27{}\x27);\n";
process.stdout.write(sql)' "$ROOT/tests/fixtures/quote-payloads.json" | P >/dev/null
SNAP() { P -c "SELECT id, quote_data::text, quote_number FROM quotes ORDER BY id"; }
BEFORE="$(SNAP)"; N="$(P -c 'SELECT count(*) FROM quotes')"
ok "fixture loaded ($N quotes, 2 accounts)"

# 3. Backup before migrating, then apply every versioned migration in order, twice.
"$BIN/pg_dump" -Fc myllo -f "$WORK/before.dump"
for f in $(ls "$ROOT"/database/migrations/*.sql | grep -v '\.down\.sql$' | sort); do P -f "$f" >/dev/null; P -f "$f" >/dev/null; ok "applied twice: $(basename "$f")"; done
[ "$(SNAP)" = "$BEFORE" ] || { echo "FAIL: migration changed existing quote data"; exit 1; }
ok "existing quote data unchanged after migrations"

# 4. RLS with two accounts.
P -c "SET ROLE authenticated; SET app.uid='userA'; SELECT count(*) FROM quotes" | grep -qx "$((N-1))" || { echo "FAIL: userA sees wrong rows"; exit 1; }
P -c "SET ROLE authenticated; SET app.uid='userB'; SELECT count(*) FROM quotes" | grep -qx 1 || { echo "FAIL: userB sees wrong rows"; exit 1; }
P -c "SET ROLE authenticated; SET app.uid='userB'; SELECT count(*) FROM quotes WHERE id='q-future'" | grep -qx 0 || { echo "FAIL: cross-account read"; exit 1; }
ok "RLS isolates the two accounts"

# 5. Down migrations in reverse order, schema returns to the pre-migration state, data intact.
for f in $(ls "$ROOT"/database/migrations/*.down.sql | sort -r); do P -f "$f" >/dev/null; ok "reverted: $(basename "$f")"; done
[ "$(P -c "SELECT to_regclass('public.quote_deliveries') IS NULL")" = t ] || { echo "FAIL: down left quote_deliveries"; exit 1; }
[ "$(SNAP)" = "$BEFORE" ] || { echo "FAIL: down changed quote data"; exit 1; }
ok "down migrations restore the previous schema, data intact"

# 6. Restore proof: drop the database and restore the pre-migration backup into a fresh one.
P -d postgres -c "DROP DATABASE myllo" ; P -d postgres -c "CREATE DATABASE myllo"
P -d postgres -c "CREATE ROLE authenticated NOLOGIN" 2>/dev/null || true
"$BIN/pg_restore" -d myllo --no-owner "$WORK/before.dump" 2>"$WORK/restore.err" || { cat "$WORK/restore.err"; exit 1; }
[ "$(SNAP)" = "$BEFORE" ] || { echo "FAIL: restored data differs"; exit 1; }
P -c "SET ROLE authenticated; SET app.uid='userA'; SELECT count(*) FROM quotes" | grep -qx "$((N-1))" || { echo "FAIL: RLS missing after restore"; exit 1; }
ok "restore from backup reproduces data byte-for-byte (jsonb text, quote_number) and RLS"
echo "ALL OK"
