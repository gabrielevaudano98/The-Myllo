#!/usr/bin/env bash
# Isolated migration + restore proof (#27/#32). Uses a throwaway local PostgreSQL cluster, never Neon
# or production. Synthetic data only (tests/fixtures/quote-payloads.json).
# Schema and migrations are applied by a NON-superuser owner (neondb_owner, like Neon), then the
# security gates and database/tests/*.sql run. See database/migrations/README.md.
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
# S = cluster superuser (bootstrap only); P = database owner, everything else.
S() { "$BIN/psql" -v ON_ERROR_STOP=1 -qAt "$@"; }
P() { S -U neondb_owner "$@"; }
ok() { echo "ok - $1"; }

# Stand-ins for what Neon provides: the non-superuser owner, the Data API roles, auth.user_id().
# NOBYPASSRLS: stricter than Neon; table owners are not subject to RLS anyway (no FORCE).
S -d postgres <<'SQL'
CREATE ROLE neondb_owner LOGIN NOSUPERUSER CREATEDB CREATEROLE NOBYPASSRLS NOREPLICATION;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE anonymous NOLOGIN;
GRANT authenticated, anonymous TO neondb_owner WITH INHERIT FALSE, SET TRUE;
CREATE DATABASE myllo OWNER neondb_owner;
SQL
export PGDATABASE=myllo
S <<'SQL'
CREATE SCHEMA auth;
CREATE FUNCTION auth.user_id() RETURNS text LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.uid', true), '') $$;
GRANT USAGE ON SCHEMA auth TO neondb_owner, authenticated, anonymous;
SQL
# Worst case of the provider's defaults: every new function in public executable by the Data API
# roles. Each migration must revoke explicitly what is internal (checked by the gates below).
P -c "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO authenticated, anonymous" >/dev/null
# Same worst case for tables and sequences (P4-A, SECURITY-REVIEW-004 S-02): the provider may have granted
# every privilege on new tables, TRUNCATE included, which ignores RLS. Each migration must take back what a
# Data API role must not hold (checked by database/tests/security_004_*.sql).
P -c "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO authenticated, anonymous" >/dev/null
P -c "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO authenticated, anonymous" >/dev/null
[ "$(P -c "SELECT rolsuper FROM pg_roles WHERE rolname = current_user")" = f ] || { echo "FAIL: migration owner is a superuser"; exit 1; }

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
# 0016 backfill input: a quote whose work address differs from the customer's (two for one place).
P -c "INSERT INTO quotes(id,client_id,user_id,quote_data) VALUES('q-site1','c1','userA','{\"workSite\":{\"address\":\"Via del Mare 2\",\"city\":\"Genova\"}}'),('q-site2','c1','userA','{\"workSite\":{\"address\":\" via del mare 2 \",\"city\":\"genova\"}}'),('q-site3','c1','userA','{\"workSite\":{\"address\":\"Via Altrove 1\",\"sameAsClient\":true}}')" >/dev/null
SNAP() { P -c "SELECT id, quote_data::text, quote_number FROM quotes ORDER BY id"; }
BEFORE="$(SNAP)"; N="$(P -c 'SELECT count(*) FROM quotes')"
ok "fixture loaded ($N quotes, 2 accounts)"

# 3. Backup before migrating, then apply every versioned migration in order, twice.
"$BIN/pg_dump" -Fc myllo -f "$WORK/before.dump"
for f in $(ls "$ROOT"/database/migrations/*.sql | grep -v '\.down\.sql$' | sort); do
  [ -f "${f%.sql}.down.sql" ] || { echo "FAIL: $(basename "$f") has no .down.sql"; exit 1; }
done
for f in $(ls "$ROOT"/database/migrations/*.sql | grep -v '\.down\.sql$' | sort); do P -f "$f" >/dev/null; P -f "$f" >/dev/null; ok "applied twice: $(basename "$f")"; done
[ "$(SNAP)" = "$BEFORE" ] || { echo "FAIL: migration changed existing quote data"; exit 1; }
ok "existing quote data unchanged after migrations"
[ "$(P -c "SELECT count(*) FROM work_sites WHERE client_id='c1' AND workspace_id IS NOT NULL")" = 1 ] || { echo "FAIL: 0016 backfill"; exit 1; }
ok "0016 backfill: one work site per customer and address, quote data untouched"

# 3b. Security gates on the migrated schema.
# SECURITY DEFINER functions callable by PUBLIC/anonymous (the default for new functions), tables
# without RLS, and views that would bypass RLS by running as their owner.
GATE_SQL="
SELECT 'SECURITY DEFINER eseguibile da PUBLIC/anonymous: ' || p.oid::regprocedure
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE p.prosecdef AND n.nspname NOT IN ('pg_catalog', 'information_schema', 'auth')
   AND (has_function_privilege('anonymous', p.oid, 'EXECUTE')
        OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                    WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE'))
UNION ALL
SELECT 'tabella senza RLS: ' || c.oid::regclass
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity
UNION ALL
SELECT 'vista senza security_invoker: ' || c.oid::regclass
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND (c.relkind = 'm' OR (c.relkind = 'v'
       AND NOT coalesce(c.reloptions, '{}') && ARRAY['security_invoker=true', 'security_invoker=on']))
"
# Self-test first: a gate that cannot fail proves nothing.
SELF="$(P <<SQL
BEGIN;
CREATE TABLE public.gate_probe (id int);
CREATE VIEW public.gate_probe_view AS SELECT 1 AS id;
CREATE FUNCTION public.gate_probe_fn() RETURNS int LANGUAGE sql SECURITY DEFINER AS 'SELECT 1';
$GATE_SQL;
ROLLBACK;
SQL
)"
[ "$(printf '%s\n' "$SELF" | grep -c gate_probe)" = 3 ] || { echo "FAIL: security gates do not detect their probes"; exit 1; }
FOUND="$(P -c "$GATE_SQL")"
[ -z "$FOUND" ] || { printf 'FAIL: security gate\n%s\n' "$FOUND"; exit 1; }
ok "security gates: no PUBLIC SECURITY DEFINER, RLS on every public table, no owner-rights views"
# SECURITY DEFINER callable by authenticated: only the RPCs meant for the app (allow-list).
DEFINER_RPC="myllo_my_workspaces myllo_ensure_workspace myllo_list_my_workspaces myllo_schema_info myllo_create_invite
myllo_invite_preview myllo_accept_invite myllo_revoke_invite myllo_remove_member myllo_leave_workspace myllo_change_role
myllo_rename_workspace myllo_record_export myllo_record_revision myllo_transition_quote myllo_purge_quote myllo_purge_client
myllo_purge_expired_trash myllo_create_share myllo_revoke_share
myllo_take_send_slot myllo_set_follow_up myllo_delete_workspace myllo_uid myllo_accept_agreement myllo_attach_revision_pdf
myllo_push_save myllo_push_remove myllo_assign_follow_up myllo_quote_numbering myllo_set_quote_numbering"
EXTRA="$(P -c "SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE p.prosecdef AND n.nspname = 'public' AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
    AND NOT p.proname = ANY (string_to_array(regexp_replace('$(echo $DEFINER_RPC)', '\\s+', ' ', 'g'), ' '))")"
[ -z "$EXTRA" ] || { printf 'FAIL: SECURITY DEFINER interna eseguibile da authenticated\n%s\n' "$EXTRA"; exit 1; }
ok "security gates: authenticated executes only the allow-listed SECURITY DEFINER RPCs"

# 3b-bis. 0019: the server writes the codes exactly as the preview of the app (same cases as tests/quote-numbering.test.mjs).
node -e '
const q=s=>"$j$"+s+"$j$";
for(const k of JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")))
  console.log(`DO $t$ BEGIN ASSERT public.myllo_format_quote_code(${q(k.prefix)}, ${q(k.layout)}, ${q(k.separator)}, ${k.digits}, ${k.number}, ${q(k.day)}::date) = ${q(k.code)}, ${q(k.code)}; END $t$;`);
' "$ROOT/tests/fixtures/quote-codes.json" | P >/dev/null || { echo "FAIL: 0019 codes differ from the app"; exit 1; }
ok "0019 writes the same codes as the app"

# 3c. SQL assertion tests, one session each, always rolled back.
for f in $(ls "$ROOT"/database/tests/*.sql | sort); do
  P -c "BEGIN" -f "$f" -c "ROLLBACK" >/dev/null || { echo "FAIL: $(basename "$f")"; exit 1; }
  ok "sql test: $(basename "$f")"
done
# 3d. Concurrency tests (many sessions at once): database/tests/*.sh, run with psql in $PSQL as the owner.
#     They commit their own synthetic rows and must remove them before exiting.
for f in $(ls "$ROOT"/database/tests/*.sh 2>/dev/null | sort); do
  PSQL="$BIN/psql" bash "$f" || { echo "FAIL: $(basename "$f")"; exit 1; }
  ok "concurrency test: $(basename "$f")"
done
[ "$(SNAP)" = "$BEFORE" ] || { echo "FAIL: sql tests changed data"; exit 1; }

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
# Document numbers: unique (globally before 0005, per workspace after it), never reused after a delete.
P -c "SET ROLE authenticated; SET app.uid='userA'; INSERT INTO quotes(id,client_id,user_id) VALUES('q-n1','c1','userA')" >/dev/null
N1="$(P -c "SELECT quote_number FROM quotes WHERE id='q-n1'")"
P -c "SET ROLE authenticated; SET app.uid='userA'; DELETE FROM quotes WHERE id='q-n1'; INSERT INTO quotes(id,client_id,user_id) VALUES('q-n2','c1','userA')" >/dev/null
[ "$(P -c "SELECT quote_number::bigint > $N1 FROM quotes WHERE id='q-n2'")" = t ] || { echo "FAIL: quote number reused"; exit 1; }
[ "$(P -c "SELECT count(*) - count(DISTINCT (coalesce(to_jsonb(q) ->> 'workspace_id', ''), quote_number)) FROM quotes q")" = 0 ] || { echo "FAIL: duplicate quote numbers"; exit 1; }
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
S -d postgres -c "DROP DATABASE myllo"; S -d postgres -c "CREATE DATABASE myllo OWNER neondb_owner"
"$BIN/pg_restore" -U neondb_owner -d myllo --no-owner "$WORK/before.dump" 2>"$WORK/restore.err" || { cat "$WORK/restore.err"; exit 1; }
[ "$(SNAP)" = "$BEFORE" ] || { echo "FAIL: restored data differs"; exit 1; }
P -c "SET ROLE authenticated; SET app.uid='userA'; SELECT count(*) FROM quotes" | grep -qx "$((N-1))" || { echo "FAIL: RLS missing after restore"; exit 1; }
ok "restore from backup reproduces data byte-for-byte (jsonb text, quote_number) and RLS"
echo "ALL OK"
