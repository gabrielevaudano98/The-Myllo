-- 0004: the membership policies stay index-friendly (R-26). 10 000 synthetic quotes in
-- 200 workspaces; as one member, the list queries must use the workspace indexes and
-- evaluate the membership once (InitPlan), never a sequential scan of every company.
-- Runs as neondb_owner in a transaction that the runner rolls back.

INSERT INTO public.clients (id, user_id, name)
SELECT 't004e-c' || u || '-' || c, 't004e-u' || u, 'Cliente ' || c
  FROM generate_series(1, 200) u, generate_series(1, 10) c;
INSERT INTO public.quotes (id, client_id, user_id, quote_data, created_at)
SELECT 't004e-q' || u || '-' || q, 't004e-c' || u || '-' || (q % 10 + 1), 't004e-u' || u, '{}'::jsonb,
       now() - make_interval(mins => q)
  FROM generate_series(1, 200) u, generate_series(1, 50) q;
ANALYZE public.clients;
ANALYZE public.quotes;
ANALYZE public.workspace_members;

CREATE FUNCTION pg_temp.plan(stmt text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  line text;
  result text := '';
BEGIN
  FOR line IN EXECUTE 'EXPLAIN ' || stmt LOOP
    result := result || line || E'\n';
  END LOOP;
  RETURN result;
END $$;

SET ROLE authenticated;
SELECT set_config('app.uid', 't004e-u7', false);
DO $$
DECLARE
  p text;
  stmt text;
BEGIN
  ASSERT (SELECT count(*) FROM public.quotes) = 50, 'member sees only its 50 quotes';
  FOREACH stmt IN ARRAY ARRAY[
    'SELECT id, quote_number FROM public.quotes WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 50',
    'SELECT * FROM public.clients ORDER BY created_at DESC',
    'SELECT id FROM public.quotes WHERE client_id = ''t004e-c7-3''',
    'SELECT id FROM public.quotes WHERE deleted_at IS NOT NULL',
    'UPDATE public.quotes SET quote_data = quote_data WHERE id = ''t004e-q7-1'''
  ] LOOP
    p := pg_temp.plan(stmt);
    ASSERT p LIKE '%InitPlan%', format('membership not evaluated once for [%s]:%s%s', stmt, E'\n', p);
    ASSERT p LIKE '%Index%', format('no index used for [%s]:%s%s', stmt, E'\n', p);
    ASSERT p NOT LIKE '%Seq Scan on quotes%' AND p NOT LIKE '%Seq Scan on clients%',
      format('sequential scan for [%s]:%s%s', stmt, E'\n', p);
  END LOOP;
END $$;
RESET ROLE;
SELECT set_config('app.uid', '', false);
