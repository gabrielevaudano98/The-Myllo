-- 0020: l'impresa cambia lo stato da qualunque a qualunque altro; il cliente dal link resta vincolato.
-- Solo id sintetici t020-*; il runner annulla la transazione.
SET app.uid = 't020-ua';
INSERT INTO public.workspaces (id, name, created_by) VALUES ('t020-wa', 'Impresa A', 't020-ua');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES ('t020-wa', 't020-ua', 'owner'), ('t020-wa', 't020-um', 'member'), ('t020-wa', 't020-uv', 'viewer');
INSERT INTO public.clients (id, user_id, workspace_id, name) VALUES ('t020-ca', 't020-ua', 't020-wa', 'Cliente A');
INSERT INTO public.quotes (id, client_id, user_id, workspace_id, quote_data) VALUES
  ('t020-q1', 't020-ca', 't020-ua', 't020-wa', '{"id":"t020-q1"}'), ('t020-q2', 't020-ca', 't020-ua', 't020-wa', '{"id":"t020-q2"}');

SET ROLE authenticated;
SET app.uid = 't020-um';
DO $$
DECLARE
  r jsonb;
  a text;
  b text;
  names jsonb := '{"draft":"draft","send":"sent","accept":"accepted","reject":"rejected"}';
BEGIN
  -- Tutti i passaggi, su un preventivo mai inviato.
  FOREACH a IN ARRAY ARRAY['draft', 'send', 'accept', 'reject'] LOOP
    FOREACH b IN ARRAY ARRAY['draft', 'send', 'accept', 'reject'] LOOP
      PERFORM public.myllo_transition_quote('t020-q1', a);
      r := public.myllo_transition_quote('t020-q1', b);
      ASSERT r ->> 'status' = names ->> b AND (r ->> 'replayed')::boolean = (a = b), a || ' -> ' || b || ': ' || r::text;
    END LOOP;
  END LOOP;
  -- Inviato a mano: conta da adesso, nessuna versione. Tornando a Bozza la data sparisce.
  r := public.myllo_transition_quote('t020-q1', 'send');
  ASSERT r ->> 'last_sent_at' IS NOT NULL AND r ->> 'last_sent_revision_id' IS NULL, r::text;
  r := public.myllo_transition_quote('t020-q1', 'draft');
  ASSERT r ->> 'last_sent_at' IS NULL, r::text;
  ASSERT EXISTS (SELECT 1 FROM public.quote_events WHERE quote_id = 't020-q1' AND kind = 'status_changed' AND from_status = 'sent' AND to_status = 'draft' AND actor = 't020-um'), 'evento';

  -- Il motivo sparisce uscendo da Rifiutato; il richiamo sparisce tornando a Bozza.
  PERFORM public.myllo_record_revision('00000000-0000-4000-8000-000000002001', 't020-q2', 'link', '2', '{"id":"t020-q2"}', '{}', 'x');
  PERFORM public.myllo_transition_quote('t020-q2', 'reject', NULL, 'price');
  r := public.myllo_transition_quote('t020-q2', 'send');
  ASSERT r ->> 'reject_reason' IS NULL AND r ->> 'last_sent_revision_id' = '00000000-0000-4000-8000-000000002001', r::text;
  PERFORM public.myllo_set_follow_up('t020-q2', current_date + 3);
  r := public.myllo_transition_quote('t020-q2', 'draft');
  ASSERT r ->> 'last_sent_at' IS NOT NULL, 'la versione inviata resta';
  ASSERT (SELECT follow_up_on IS NULL FROM public.quote_status WHERE quote_id = 't020-q2'), 'richiamo';
  BEGIN
    PERFORM public.myllo_transition_quote('t020-q2', 'send', NULL, 'price');
    ASSERT false, 'motivo fuori dal rifiuto';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
END $$;
SET app.uid = 't020-uv';
DO $$
BEGIN
  PERFORM public.myllo_transition_quote('t020-q2', 'send');
  ASSERT false, 'viewer cambia lo stato';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
RESET ROLE;

-- Il cliente: mai contro una decisione già segnata, mai su una bozza mai inviata; sì se l'offerta è ancora in mano sua.
DO $$
DECLARE r jsonb;
BEGIN
  BEGIN
    PERFORM public.myllo_apply_transition('t020-q1', 'accept', 'client');
    ASSERT false, 'cliente su bozza mai inviata';
  EXCEPTION WHEN SQLSTATE 'MY409' THEN NULL; END;
  r := public.myllo_apply_transition('t020-q2', 'accept', 'client', '00000000-0000-4000-8000-000000002001');
  ASSERT r ->> 'status' = 'accepted' AND r ->> 'status_by' = 'client', r::text;
  BEGIN
    PERFORM public.myllo_apply_transition('t020-q2', 'reject', 'client', '00000000-0000-4000-8000-000000002001');
    ASSERT false, 'cliente ribalta una decisione';
  EXCEPTION WHEN SQLSTATE 'MY409' THEN NULL; END;
  BEGIN
    PERFORM public.myllo_apply_transition('t020-q2', 'send', 'client');
    ASSERT false, 'cliente riapre';
  EXCEPTION WHEN SQLSTATE 'MY409' THEN NULL; END;
END $$;
