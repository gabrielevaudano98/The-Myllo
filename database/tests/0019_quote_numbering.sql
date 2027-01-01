-- 0019: codice scelto dall'impresa, ripartenza per anno e mese, codici usati saltati, permessi.
-- Eseguito da neondb_owner in una transazione annullata dal runner. Solo id sintetici t019-*.
SET app.uid = 't019-ua';
INSERT INTO public.workspaces (id, name, created_by) VALUES ('t019-wa', 'Impresa A', 't019-ua'), ('t019-wb', 'Impresa B', 't019-ub');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  ('t019-wa', 't019-ua', 'owner'), ('t019-wa', 't019-um', 'member'), ('t019-wb', 't019-ub', 'owner');
INSERT INTO public.clients (id, user_id, workspace_id, name) VALUES ('t019-ca', 't019-ua', 't019-wa', 'Cliente A');

CREATE FUNCTION pg_temp.add(p_id text) RETURNS text LANGUAGE sql AS $$
  INSERT INTO public.quotes (id, client_id, user_id, workspace_id, quote_data) VALUES (p_id, 't019-ca', 't019-ua', 't019-wa', '{}') RETURNING quote_number
$$;

DO $$
DECLARE
  day date := (now() AT TIME ZONE 'Europe/Rome')::date;
  y text := to_char(day, 'YYYY');
  m text := to_char(day, 'MM');
  r jsonb;
  detail text;
BEGIN
  ASSERT (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name IN ('quotes', 'quote_revisions')
           AND column_name = 'quote_number' AND data_type = 'text') = 2, 'R-04: una sola colonna, testo';
  -- Senza una scelta: 1, 2, 3 come prima.
  ASSERT public.myllo_quote_numbering('t019-wa') = '{"prefix":"","layout":"number","separator":"/","digits":1,"restart":"never","next":1}', 'predefinito';
  ASSERT pg_temp.add('t019-q1') = '1' AND pg_temp.add('t019-q2') = '2', 'numeri semplici';

  -- Anno e numero: continua da 3, i vecchi non cambiano.
  r := public.myllo_set_quote_numbering('t019-wa', '', 'year_number', '/', 3, 'year');
  ASSERT (r ->> 'next')::int = 3, 'continua il conto';
  ASSERT pg_temp.add('t019-q3') = y || '/003', 'anno e numero';
  ASSERT (SELECT string_agg(quote_number, ',' ORDER BY id) FROM public.quotes WHERE id IN ('t019-q1', 't019-q2')) = '1,2', 'codici già dati invariati';

  -- Anno nuovo: si riparte da 1 (il periodo salvato è quello vecchio).
  UPDATE public.workspace_counters SET period = '2001', next_quote_no = 80 WHERE workspace_id = 't019-wa';
  ASSERT (public.myllo_quote_numbering('t019-wa') ->> 'next')::int = 1, 'anteprima dopo capodanno';
  ASSERT pg_temp.add('t019-q4') = y || '/001' AND pg_temp.add('t019-q5') = y || '/002', 'riparte da 1';
  -- 003 esiste già: si salta.
  ASSERT pg_temp.add('t019-q6') = y || '/004', 'codice usato saltato';

  -- Un numero di partenza già usato è rifiutato con il primo libero; niente cambia.
  BEGIN
    PERFORM public.myllo_set_quote_numbering('t019-wa', '', 'year_number', '/', 3, 'year', 2);
    RAISE EXCEPTION 'numero usato accettato';
  EXCEPTION WHEN SQLSTATE 'MY409' THEN
    GET STACKED DIAGNOSTICS detail = PG_EXCEPTION_DETAIL;
    ASSERT detail = '5', 'primo libero: ' || detail;
  END;
  ASSERT (public.myllo_quote_numbering('t019-wa') ->> 'next')::int = 5, 'rifiuto senza effetti';

  -- Prefisso, mese, numero scelto; cambiare solo il formato non tocca il conto.
  PERFORM public.myllo_set_quote_numbering('t019-wa', 'PREV-', 'year_month_number', '/', 1, 'month', 84);
  ASSERT pg_temp.add('t019-q7') = 'PREV-' || y || '/' || m || '-84', 'mese';
  UPDATE public.workspace_counters SET period = '2001-01' WHERE workspace_id = 't019-wa';
  ASSERT pg_temp.add('t019-q8') = 'PREV-' || y || '/' || m || '-1', 'mese nuovo';
  PERFORM public.myllo_set_quote_numbering('t019-wa', '', 'number_year', '-', 1, 'never');
  ASSERT pg_temp.add('t019-q9') = '2-' || y, 'numero e anno';

  -- Il numero stampato è il codice: la revisione non risulta «in attesa di numero».
  r := public.myllo_record_revision('01900000-0000-4000-8000-000000000001', 't019-q9', 'pdf', '2-' || y, '{}'::jsonb, '{}'::jsonb, 'myllo-pdf-1');
  ASSERT r ->> 'quote_number' = '2-' || y AND NOT (r ->> 'number_pending')::boolean, 'revisione con il codice';
END $$;

-- Valori rifiutati.
DO $$
DECLARE bad text;
BEGIN
  FOREACH bad IN ARRAY ARRAY[
    $q$'=1+1', 'number', '/', 1, 'never'$q$, $q$'', 'altro', '/', 1, 'never'$q$, $q$'', 'number', '_', 1, 'never'$q$, $q$'', 'number', '/', 6, 'never'$q$,
    $q$'', 'number', '/', 1, 'year'$q$, $q$'', 'year_number', '/', 1, 'month'$q$, $q$'', 'number', '/', 1, 'never', 0$q$, $q$NULL, 'number', '/', 1, 'never'$q$,
    $q$'ABCDEFGHIJKLM', 'number', '/', 1, 'never'$q$, $q$'', 'number', '/', 99999, 'never'$q$] LOOP
    BEGIN
      EXECUTE 'SELECT public.myllo_set_quote_numbering(''t019-wa'', ' || bad || ')';
      RAISE EXCEPTION 'accettato: %', bad;
    EXCEPTION WHEN invalid_parameter_value THEN NULL;
    END;
  END LOOP;
END $$;

-- Permessi: il Collaboratore legge e non scrive, l'altra impresa non vede nulla.
SET ROLE authenticated;
SET app.uid = 't019-ua';
DO $$
BEGIN
  ASSERT public.myllo_set_quote_numbering('t019-wa', '', 'number_year', '-', 1, 'never') ->> 'layout' = 'number_year', 'scrittura del Titolare';
END $$;
SET app.uid = 't019-um';
DO $$
BEGIN
  ASSERT public.myllo_quote_numbering('t019-wa') ->> 'layout' = 'number_year', 'lettura del Collaboratore';
  BEGIN PERFORM public.myllo_set_quote_numbering('t019-wa', '', 'number', '/', 1, 'never'); RAISE EXCEPTION 'il Collaboratore ha scritto';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM 1 FROM public.workspace_counters; RAISE EXCEPTION 'contatori visibili';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET app.uid = 't019-ub';
DO $$
BEGIN
  BEGIN PERFORM public.myllo_quote_numbering('t019-wa'); RAISE EXCEPTION 'lettura da un''altra impresa';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.myllo_set_quote_numbering('t019-wa', '', 'number', '/', 1, 'never'); RAISE EXCEPTION 'scrittura da un''altra impresa';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$
BEGIN
  ASSERT NOT has_function_privilege('anonymous', 'public.myllo_quote_numbering(text)', 'EXECUTE')
    AND NOT has_function_privilege('anonymous', 'public.myllo_set_quote_numbering(text, text, text, text, integer, text, bigint)', 'EXECUTE'), 'anonymous execute';
END $$;
