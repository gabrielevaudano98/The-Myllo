-- 0014: la pagina del cliente riceve l'aspetto dei documenti dalla revisione inviata. Solo id sintetici t014-*.
GRANT myllo_public TO neondb_owner WITH INHERIT FALSE, SET TRUE;
INSERT INTO public.workspaces (id, name, created_by) VALUES ('t014-w', 'Impresa 14', 't014-o');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES ('t014-w', 't014-o', 'owner');
INSERT INTO public.workspace_agreements (workspace_id, version, text_sha256, accepted_by, controller) VALUES ('t014-w', 't', repeat('a', 64), 't014-o', '{}');
INSERT INTO public.clients (id, user_id, workspace_id, name) VALUES ('t014-c', 't014-o', 't014-w', 'Cliente');
INSERT INTO public.quotes (id, client_id, user_id, workspace_id, quote_data) VALUES
  ('t014-q1', 't014-c', 't014-o', 't014-w', '{"type":"GENERICA"}'), ('t014-q2', 't014-c', 't014-o', 't014-w', '{"type":"GENERICA"}');

SET ROLE authenticated;
SET app.uid = 't014-o';
DO $$
DECLARE
  company jsonb := '{"name":"Ditta","address":"Via Roma 1","vat":"01234567890","email":"info@ditta.example"}';
BEGIN
  PERFORM public.myllo_record_revision('00000000-0000-4000-8000-000000001401', 't014-q1', 'link', '1', '{"type":"GENERICA","clientKind":"business"}', '{"gross":100}', 'myllo-pdf-1',
    p_company_snapshot => company || '{"pdfStyle":{"template":"fascia","color":"#1f4e8c","font":"moderno","logoSize":"l","interno":"no"}}');
  PERFORM public.myllo_record_revision('00000000-0000-4000-8000-000000001402', 't014-q2', 'link', '2', '{"type":"GENERICA","clientKind":"business"}', '{"gross":100}', 'myllo-pdf-1',
    p_company_snapshot => company);
  PERFORM set_config('t014.styled', public.myllo_create_share('00000000-0000-4000-8000-000000001401') ->> 'token', false);
  PERFORM set_config('t014.plain', public.myllo_create_share('00000000-0000-4000-8000-000000001402') ->> 'token', false);
END $$;

RESET ROLE;
SET ROLE myllo_public;
DO $$
DECLARE
  styled jsonb := myllo_public_api.get_quote(current_setting('t014.styled'));
  plain jsonb := myllo_public_api.get_quote(current_setting('t014.plain'));
BEGIN
  ASSERT styled #> '{company,pdfStyle}' = '{"template":"fascia","color":"#1f4e8c","font":"moderno","logoSize":"l"}'::jsonb, 'aspetto, solo chiavi note: ' || styled::text;
  ASSERT plain ->> 'status' = 'ok' AND NOT (plain -> 'company') ? 'pdfStyle', 'senza aspetto: ' || plain::text;
END $$;
RESET ROLE;
