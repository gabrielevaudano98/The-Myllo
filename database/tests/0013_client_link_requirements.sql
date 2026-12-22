-- 0013: accordo sui dati e condizioni per creare un link del cliente. Solo id sintetici t013-*.
INSERT INTO public.workspaces (id, name, created_by) VALUES ('t013-w', 'Impresa 13', 't013-o'), ('t013-x', 'Altra', 't013-x');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  ('t013-w', 't013-o', 'owner'), ('t013-w', 't013-m', 'member'), ('t013-x', 't013-x', 'owner');
INSERT INTO public.clients (id, user_id, workspace_id, name) VALUES ('t013-c', 't013-o', 't013-w', 'Cliente');
INSERT INTO public.quotes (id, client_id, user_id, workspace_id, quote_data) VALUES ('t013-q', 't013-c', 't013-o', 't013-w', '{"type":"GENERICA"}');

CREATE FUNCTION pg_temp.revision(n int, kind text, company jsonb) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE rid uuid := ('00000000-0000-4000-8000-0000000130' || lpad(n::text, 2, '0'))::uuid;
BEGIN
  PERFORM public.myllo_record_revision(rid, 't013-q', 'link', '1', jsonb_strip_nulls(jsonb_build_object('type', 'GENERICA', 'clientKind', kind)),
    '{"gross":100}', 'myllo-pdf-1', p_company_snapshot => company);
  RETURN rid;
END $$;
CREATE FUNCTION pg_temp.refused(rid uuid, expected text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    PERFORM public.myllo_create_share(rid);
  EXCEPTION WHEN SQLSTATE 'MY409' THEN
    ASSERT SQLERRM = expected, 'atteso ' || expected || ', ricevuto ' || SQLERRM;
    RETURN;
  END;
  RAISE EXCEPTION 'link creato senza %', expected;
END $$;

SET ROLE authenticated;
SET app.uid = 't013-m';
DO $$
DECLARE
  full_company jsonb := '{"name":"Ditta","address":"Via Roma 1","vat":"01234567890","email":"info@ditta.example"}';
BEGIN
  PERFORM pg_temp.refused(pg_temp.revision(1, 'consumer', full_company), 'MYLLO_AGREEMENT_REQUIRED');
  -- Il Collaboratore non può accettare, né scrivere la tabella.
  BEGIN
    PERFORM public.myllo_accept_agreement('t013-w', 'v1', repeat('a', 64), full_company);
    RAISE EXCEPTION 'accettato dal Collaboratore';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO public.workspace_agreements (workspace_id, version, text_sha256, accepted_by, controller) VALUES ('t013-w', 'v1', repeat('a', 64), 't013-m', '{}');
    RAISE EXCEPTION 'scrittura diretta';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

SET app.uid = 't013-o';
DO $$
DECLARE
  company jsonb := '{"name":" Ditta ","address":"Via Roma 1","vat":"01234567890","email":"info@ditta.example","iban":"X"}';
  a jsonb; b jsonb;
BEGIN
  BEGIN
    PERFORM public.myllo_accept_agreement('t013-w', 'v1', repeat('a', 64), company - 'vat');
    RAISE EXCEPTION 'profilo incompleto accettato';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  BEGIN
    PERFORM public.myllo_accept_agreement('t013-w', 'v1', 'x', company);
    RAISE EXCEPTION 'impronta non valida accettata';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  a := public.myllo_accept_agreement('t013-w', 'v1', repeat('a', 64), company);
  ASSERT a ->> 'accepted_by' = 't013-o' AND a ->> 'accepted_at' IS NOT NULL, a::text;
  ASSERT a -> 'controller' = '{"name":"Ditta","address":"Via Roma 1","vat":"01234567890","email":"info@ditta.example"}'::jsonb, a::text;
  b := public.myllo_accept_agreement('t013-w', 'v1', repeat('b', 64), company || '{"name":"Altro"}');
  ASSERT b = a, 'la prima accettazione resta: ' || b::text;
END $$;

SET app.uid = 't013-m';
DO $$
DECLARE
  company jsonb := '{"name":"Ditta","address":"Via Roma 1","vat":"01234567890","email":"info@ditta.example"}';
  r jsonb; k text; n int := 1;
BEGIN
  ASSERT (SELECT count(*) FROM public.workspace_agreements WHERE workspace_id = 't013-w') = 1, 'il membro legge l''accordo';
  FOREACH k IN ARRAY ARRAY['name', 'address', 'vat', 'email'] LOOP
    n := n + 1;
    PERFORM pg_temp.refused(pg_temp.revision(n, 'business', company || jsonb_build_object(k, ' ')), 'MYLLO_COMPANY_INCOMPLETE');
  END LOOP;
  PERFORM pg_temp.refused(pg_temp.revision(6, NULL, company), 'MYLLO_CLIENT_KIND_REQUIRED');
  PERFORM pg_temp.refused(pg_temp.revision(7, 'boh', company), 'MYLLO_CLIENT_KIND_REQUIRED');
  r := public.myllo_create_share(pg_temp.revision(8, 'consumer', company));
  PERFORM set_config('t013.token', r ->> 'token', false);
END $$;

SET app.uid = 't013-x';
DO $$
BEGIN
  ASSERT (SELECT count(*) FROM public.workspace_agreements) = 0, 'accordo visibile a un''altra impresa';
END $$;
RESET ROLE;

GRANT myllo_public TO neondb_owner WITH INHERIT FALSE, SET TRUE;
SET ROLE myllo_public;
DO $$
DECLARE r jsonb := myllo_public_api.get_quote(current_setting('t013.token'));
BEGIN
  ASSERT r ->> 'status' = 'ok' AND r #>> '{quote,clientKind}' = 'consumer', r::text;
END $$;
RESET ROLE;
