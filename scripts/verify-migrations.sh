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

# 4b. Cross-account CRUD must fail (#32): every write on someone else's rows is refused or touches nothing.
AS() { local u="$1"; shift; P -c "SET ROLE authenticated; SET app.uid='$u'; $*"; }
DENIED() { local label="$1"; shift; if AS "$@" >/dev/null 2>&1; then echo "FAIL: $label was allowed"; exit 1; fi; }
ROWS() { AS "$1" "$2" | tail -1; }
DENIED "insert quote for another account" userB "INSERT INTO quotes(id,client_id,user_id,quote_data) VALUES('qx','c1','userA','{}')"
DENIED "insert client owned by another account" userB "INSERT INTO clients(id,user_id,name) VALUES('cx','userA','x')"
DENIED "hand a row to another account (UPDATE user_id)" userB "UPDATE clients SET user_id='userA' WHERE id='c2'"
DENIED "attach own quote to a foreign client (composite FK)" userB "INSERT INTO quotes(id,client_id,user_id,quote_data) VALUES('qy','c1','userB','{}')"
DENIED "write another account's settings" userB "INSERT INTO company_settings(user_id,settings) VALUES('userA','{}')"
DENIED "anonymous (no uid) insert" "" "INSERT INTO clients(id,user_id,name) VALUES('cz','','x')"
[ "$(ROWS userB "WITH u AS (UPDATE quotes SET quote_data='{\"x\":1}' WHERE id='q-future' RETURNING 1) SELECT count(*) FROM u")" = 0 ] || { echo "FAIL: foreign UPDATE touched rows"; exit 1; }
[ "$(ROWS userB "WITH d AS (DELETE FROM clients WHERE id='c1' RETURNING 1) SELECT count(*) FROM d")" = 0 ] || { echo "FAIL: foreign DELETE touched rows"; exit 1; }
[ "$(SNAP)" = "$BEFORE" ] || { echo "FAIL: cross-account attempts changed data"; exit 1; }
ok "cross-account insert/update/delete/anonymous are refused or touch nothing"
AS userA "INSERT INTO company_settings(user_id,settings) VALUES('userA','{\"k\":1}')" >/dev/null
[ "$(ROWS userB "SELECT count(*) FROM company_settings")" = 0 ] || { echo "FAIL: settings leak"; exit 1; }
ok "company_settings isolated per account"
# Atomicity: a failing statement inside a transaction leaves nothing behind.
if P -c "SET ROLE authenticated; SET app.uid='userA'; BEGIN; INSERT INTO clients(id,user_id,name) VALUES('c-atom','userA','x'); INSERT INTO quotes(id,client_id,user_id,quote_data) VALUES('q-atom','c-missing','userA','{}'); COMMIT" >/dev/null 2>&1; then echo "FAIL: transaction with a dangling FK committed"; exit 1; fi
[ "$(P -c "SELECT count(*) FROM clients WHERE id='c-atom'")" = 0 ] || { echo "FAIL: partial write survived"; exit 1; }
ok "failed transaction leaves no partial write"
# Document numbers: unique, never reused after a rollback or delete.
N1="$(P -c "SELECT last_value FROM quotes_quote_number_seq")"
P -c "SET ROLE authenticated; SET app.uid='userA'; INSERT INTO quotes(id,client_id,user_id) VALUES('q-n1','c1','userA'); DELETE FROM quotes WHERE id='q-n1'; INSERT INTO quotes(id,client_id,user_id) VALUES('q-n2','c1','userA')" >/dev/null
[ "$(P -c "SELECT quote_number > $N1 FROM quotes WHERE id='q-n2'")" = t ] || { echo "FAIL: quote number reused"; exit 1; }
[ "$(P -c "SELECT count(*) - count(DISTINCT quote_number) FROM quotes")" = 0 ] || { echo "FAIL: duplicate quote numbers"; exit 1; }
P -c "DELETE FROM quotes WHERE id='q-n2'; DELETE FROM company_settings" >/dev/null
[ "$(SNAP)" = "$BEFORE" ] || { echo "FAIL: cleanup changed data"; exit 1; }
ok "quote numbers stay unique and are never reused"

# 4c. 0003 (#50, #30): backfill, server revision, trash cascade, restore guard, RLS on soft delete.
[ "$(P -c "SELECT count(*) FROM quotes WHERE revision <> 1 OR deleted_at IS NOT NULL OR deleted_with_client")" = 0 ] || { echo "FAIL: 0003 backfill"; exit 1; }
[ "$(P -c "SELECT count(*) FROM clients WHERE revision <> 1 OR deleted_at IS NOT NULL")" = 0 ] || { echo "FAIL: 0003 client backfill"; exit 1; }
ok "0003 backfill: revision 1, nothing in the trash"
[ "$(ROWS userA "WITH u AS (UPDATE quotes SET quote_data = quote_data, revision = 99 WHERE id='q-future' AND revision = 1 RETURNING revision) SELECT string_agg(revision::text, ',') FROM u")" = 2 ] || { echo "FAIL: revision not bumped by the server"; exit 1; }
[ "$(ROWS userA "WITH u AS (UPDATE quotes SET quote_data = quote_data WHERE id='q-future' AND revision = 1 RETURNING 1) SELECT count(*) FROM u")" = 0 ] || { echo "FAIL: stale revision write touched a row"; exit 1; }
ok "revision is server-managed; a write conditioned on a stale revision affects 0 rows"
[ "$(ROWS userB "WITH u AS (UPDATE clients SET deleted_at = now() WHERE id='c1' RETURNING 1) SELECT count(*) FROM u")" = 0 ] || { echo "FAIL: cross-account soft delete"; exit 1; }
AS userA "UPDATE clients SET deleted_at = '2000-01-01' WHERE id='c1'" >/dev/null
[ "$(P -c "SELECT count(*) FROM quotes WHERE client_id='c1' AND (deleted_at IS NULL OR NOT deleted_with_client)")" = 0 ] || { echo "FAIL: trash cascade"; exit 1; }
[ "$(P -c "SELECT bool_and(deleted_at > now() - interval '1 hour') FROM clients WHERE id='c1'")" = t ] || { echo "FAIL: trash date not stamped by the server"; exit 1; }
DENIED "restore a quote while its customer is in the trash" userA "UPDATE quotes SET deleted_at = NULL WHERE id='q-future'"
AS userA "UPDATE clients SET deleted_at = NULL WHERE id='c1'" >/dev/null
[ "$(P -c "SELECT count(*) FROM quotes WHERE deleted_at IS NOT NULL OR deleted_with_client")" = 0 ] || { echo "FAIL: restore cascade"; exit 1; }
[ "$(SNAP)" = "$BEFORE" ] || { echo "FAIL: trash round trip changed quote data"; exit 1; }
ok "customer trash/restore cascades to its quotes atomically, server-stamped, owner-only, no data change"

# 5. Down migrations in reverse order, schema returns to the pre-migration state, data intact.
for f in $(ls "$ROOT"/database/migrations/*.down.sql | sort -r); do P -f "$f" >/dev/null; ok "reverted: $(basename "$f")"; done
[ "$(P -c "SELECT to_regclass('public.quote_deliveries') IS NULL")" = t ] || { echo "FAIL: down left quote_deliveries"; exit 1; }
[ "$(P -c "SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND column_name IN ('revision','deleted_at','deleted_with_client')")" = 0 ] || { echo "FAIL: down left 0003 columns"; exit 1; }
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
