#!/usr/bin/env bash
# 0005 (#56, ADR 0012 §5): 50 inserimenti davvero concorrenti (sessioni psql separate) → numeri unici e
# contigui per impresa, contatori indipendenti, inserimenti annullati senza buchi. Lanciato da
# scripts/verify-migrations.sh con PSQL e la connessione già impostati; righe sintetiche t005c-*, rimosse alla fine.
set -euo pipefail
Q() { "$PSQL" -v ON_ERROR_STOP=1 -qAt -U neondb_owner "$@"; }
cleanup() {
  Q -c "DELETE FROM public.quotes WHERE id LIKE 't005c-%'; DELETE FROM public.clients WHERE id LIKE 't005c-%';
        DELETE FROM public.workspace_members WHERE workspace_id LIKE 't005c-%'; DELETE FROM public.workspaces WHERE id LIKE 't005c-%'" >/dev/null
}
trap cleanup EXIT
Q >/dev/null <<'SQL'
SET app.uid = 't005c-ua';
INSERT INTO public.workspaces (id, name, created_by) VALUES ('t005c-wa', 'A', 't005c-ua'), ('t005c-wb', 'B', 't005c-ub');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES ('t005c-wa', 't005c-ua', 'owner'), ('t005c-wb', 't005c-ub', 'owner');
INSERT INTO public.clients (id, user_id, workspace_id, name) VALUES ('t005c-ca', 't005c-ua', 't005c-wa', 'A');
SET app.uid = 't005c-ub';
INSERT INTO public.clients (id, user_id, workspace_id, name) VALUES ('t005c-cb', 't005c-ub', 't005c-wb', 'B');
SQL

# 35 in A (5 annullati), 15 in B; ogni sessione tiene il lock un attimo per forzare la contesa.
pids=()
for i in $(seq 1 50); do
  if [ "$i" -le 35 ]; then u=ua; w=wa; c=ca; else u=ub; w=wb; c=cb; fi
  end=COMMIT; [ $((i % 7)) = 0 ] && [ "$i" -le 35 ] && end=ROLLBACK
  Q -c "SET ROLE authenticated; SET app.uid = 't005c-$u'; BEGIN;
        INSERT INTO public.quotes (id, client_id, user_id, workspace_id) VALUES ('t005c-q$i', 't005c-$c', 't005c-$u', 't005c-$w');
        SELECT pg_sleep(random() * 0.03); $end;" >/dev/null &
  pids+=("$!")
done
for p in "${pids[@]}"; do wait "$p"; done

check() { [ "$(Q -c "$1")" = "$2" ] || { echo "FAIL 0005 concorrenza: $3 (atteso $2, ottenuto $(Q -c "$1"))"; exit 1; }; }
check "SELECT count(*) FROM public.quotes WHERE workspace_id = 't005c-wa'" 30 "righe A"
check "SELECT count(*) FROM public.quotes WHERE workspace_id = 't005c-wb'" 15 "righe B"
check "SELECT count(DISTINCT quote_number) = count(*) AND min(quote_number::bigint) = 1 AND max(quote_number::bigint) = 30 FROM public.quotes WHERE workspace_id = 't005c-wa'" t "A unici e contigui 1..30"
check "SELECT count(DISTINCT quote_number) = count(*) AND min(quote_number::bigint) = 1 AND max(quote_number::bigint) = 15 FROM public.quotes WHERE workspace_id = 't005c-wb'" t "B unici e contigui 1..15"
check "SELECT next_quote_no FROM public.workspace_counters WHERE workspace_id = 't005c-wa'" 31 "contatore A"
check "SELECT next_quote_no FROM public.workspace_counters WHERE workspace_id = 't005c-wb'" 16 "contatore B"
