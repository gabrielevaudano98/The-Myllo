-- 0011: promemoria su preventivo inviato: ruoli, isolamento, chiusura automatica.
-- Solo id sintetici t011-*; il runner annulla la transazione.
SET app.uid = 't011-ua';
INSERT INTO public.workspaces (id, name, created_by) VALUES ('t011-wa', 'Impresa A', 't011-ua'), ('t011-wb', 'Impresa B', 't011-ub');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  ('t011-wa', 't011-ua', 'owner'), ('t011-wa', 't011-um', 'member'), ('t011-wa', 't011-uv', 'viewer'), ('t011-wb', 't011-ub', 'owner');
INSERT INTO public.clients (id, user_id, workspace_id, name) VALUES ('t011-ca', 't011-ua', 't011-wa', 'Cliente A');
INSERT INTO public.quotes (id, client_id, user_id, workspace_id, quote_data) VALUES
  ('t011-q1', 't011-ca', 't011-ua', 't011-wa', '{"id":"t011-q1"}'),
  ('t011-q2', 't011-ca', 't011-ua', 't011-wa', '{"id":"t011-q2"}'),
  ('t011-q3', 't011-ca', 't011-ua', 't011-wa', '{"id":"t011-q3"}');

SET ROLE authenticated;
SET app.uid = 't011-um';
DO $$
DECLARE r jsonb;
BEGIN
  -- Bozza: niente promemoria; «Fatto» su una bozza non fa nulla.
  BEGIN
    PERFORM public.myllo_set_follow_up('t011-q3', current_date + 3);
    ASSERT false, 'follow-up on a draft';
  EXCEPTION WHEN SQLSTATE 'MY409' THEN NULL; END;
  ASSERT public.myllo_set_follow_up('t011-q3', NULL) ->> 'status' = 'draft', 'clear on draft';

  PERFORM public.myllo_record_revision('00000000-0000-4000-8000-000000001101', 't011-q1', 'link', '1', '{"id":"t011-q1"}', '{}', 'x');
  PERFORM public.myllo_record_revision('00000000-0000-4000-8000-000000001102', 't011-q2', 'link', '2', '{"id":"t011-q2"}', '{}', 'x');
  r := public.myllo_set_follow_up('t011-q1', current_date + 3);
  ASSERT r ->> 'follow_up_on' = (current_date + 3)::text AND NOT (r ->> 'follow_up_snoozed')::boolean, r::text;
  r := public.myllo_set_follow_up('t011-q1', current_date + 5, true);
  ASSERT (r ->> 'follow_up_snoozed')::boolean, r::text;
  ASSERT public.myllo_set_follow_up('t011-q1', NULL, true) ->> 'follow_up_on' IS NULL, 'done';
  ASSERT NOT (SELECT follow_up_snoozed FROM public.quote_status WHERE quote_id = 't011-q1'), 'snoozed reset';
  PERFORM public.myllo_set_follow_up('t011-q1', current_date);
  PERFORM public.myllo_set_follow_up('t011-q2', current_date + 1);
  BEGIN
    PERFORM public.myllo_set_follow_up('t011-q1', current_date + 5000);
    ASSERT false, 'absurd date';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  -- Nessuna scrittura diretta.
  BEGIN
    UPDATE public.quote_status SET follow_up_on = current_date WHERE quote_id = 't011-q1';
    ASSERT false, 'direct update';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- Accettato e Rifiutato chiudono il promemoria; una richiesta in ritardo non lo riapre.
  PERFORM public.myllo_transition_quote('t011-q1', 'accept');
  PERFORM public.myllo_transition_quote('t011-q2', 'reject', NULL, 'price');
  ASSERT (SELECT count(*) FROM public.quote_status WHERE quote_id IN ('t011-q1', 't011-q2') AND follow_up_on IS NULL) = 2, 'auto clear';
  r := public.myllo_set_follow_up('t011-q1', current_date + 3);
  ASSERT r ->> 'follow_up_on' IS NULL AND r ->> 'status' = 'accepted', r::text;
END $$;

-- Viewer, altra impresa e anonimo: rifiutati.
SET app.uid = 't011-uv';
DO $$
BEGIN
  PERFORM public.myllo_set_follow_up('t011-q1', NULL);
  ASSERT false, 'viewer wrote';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
SET app.uid = 't011-ub';
DO $$
BEGIN
  PERFORM public.myllo_set_follow_up('t011-q1', NULL);
  ASSERT false, 'other workspace wrote';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
SET app.uid = '';
DO $$
BEGIN
  PERFORM public.myllo_set_follow_up('t011-q1', NULL);
  ASSERT false, 'no identity wrote';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
RESET ROLE;
DO $$
BEGIN
  ASSERT NOT has_function_privilege('anonymous', 'public.myllo_set_follow_up(text, date, boolean)', 'EXECUTE'), 'anonymous execute';
END $$;
