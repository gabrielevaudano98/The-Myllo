-- 0012: «Chiudi account» e audit degli export. Dati sintetici con id t012-.
\set ON_ERROR_STOP on
SET ROLE authenticated;
SET app.uid = 't012-a';
INSERT INTO public.clients (id, user_id, name) VALUES ('t012-c1', 't012-a', 'Cliente A');
INSERT INTO public.quotes (id, client_id, user_id, quote_data) VALUES ('t012-q1', 't012-c1', 't012-a', '{"subject":"A"}');
INSERT INTO public.company_settings (user_id, settings) VALUES ('t012-a', '{"name":"Impresa A"}');
INSERT INTO public.catalog_items (id, workspace_id, user_id, name, unit, price_cents)
  VALUES ('00000000-0000-4000-8000-000000000121', 'ws_t012-a', 't012-a', 'Voce', 'm2', 100);
INSERT INTO public.quote_templates (id, workspace_id, user_id, name, quote_type, payload)
  VALUES ('00000000-0000-4000-8000-000000000122', 'ws_t012-a', 't012-a', 'Modello', 'INTERNI', '{}');
INSERT INTO public.attachments (id, workspace_id, quote_id, kind, mime, bytes, sha256)
  VALUES ('00000000-0000-4000-8000-000000000123', 'ws_t012-a', 't012-q1', 'site', 'image/jpeg', 10, repeat('a', 64));
SELECT public.myllo_record_revision('00000000-0000-4000-8000-000000000124', 't012-q1', 'pdf', '1',
  '{"subject":"A"}'::jsonb, '{}'::jsonb, 'myllo-pdf-1');
SELECT public.myllo_record_export('ws_t012-a', 'full_json');
SET app.uid = 't012-b';
INSERT INTO public.clients (id, user_id, name) VALUES ('t012-c2', 't012-b', 'Cliente B');
INSERT INTO public.quotes (id, client_id, user_id, quote_data) VALUES ('t012-q2', 't012-c2', 't012-b', '{}');
RESET ROLE;

-- A collaborator and a promoted co-owner of A's impresa.
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  ('ws_t012-a', 't012-m', 'member'), ('ws_t012-a', 't012-o', 'owner');

CREATE TEMP TABLE t012_probe (who text, confirm text, expected text);
INSERT INTO t012_probe VALUES ('t012-m', 'ELIMINA', 'myllo:forbidden'), ('t012-b', 'ELIMINA', 'myllo:forbidden'),
  ('t012-o', 'ELIMINA', 'myllo:not_creator'), ('', 'ELIMINA', 'myllo:not_authenticated'),
  ('t012-a', '', 'myllo:confirmation_required'), ('t012-a', 'elimina', 'myllo:confirmation_required'),
  ('t012-a', NULL, 'myllo:confirmation_required');
GRANT SELECT ON t012_probe TO authenticated;
SET ROLE authenticated;
DO $$
DECLARE p record; got text;
BEGIN
  FOR p IN SELECT * FROM t012_probe LOOP
    PERFORM set_config('app.uid', p.who, true);
    got := NULL;
    BEGIN
      PERFORM public.myllo_delete_workspace('ws_t012-a', p.confirm);
    EXCEPTION WHEN OTHERS THEN got := SQLERRM;
    END;
    ASSERT got = p.expected, format('%s/%s: %s', p.who, p.confirm, coalesce(got, 'allowed'));
  END LOOP;
  ASSERT NOT has_function_privilege('anonymous', 'public.myllo_delete_workspace(text, text)', 'EXECUTE'), 'anonymous';
END $$;

SET app.uid = 't012-a';
DO $$
DECLARE r jsonb;
BEGIN
  r := public.myllo_delete_workspace('ws_t012-a', 'ELIMINA');
  ASSERT r = '{"clients":1,"quotes":1,"files":1}'::jsonb, r::text;
  BEGIN
    PERFORM 1 FROM public.attachment_purge_queue;
    ASSERT false, 'purge queue readable by authenticated';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;

DO $$
DECLARE t record; n bigint;
BEGIN
  -- Every table with a workspace_id (also the ones added later) holds nothing of the deleted impresa.
  FOR t IN SELECT c.table_name FROM information_schema.columns c
            WHERE c.table_schema = 'public' AND c.column_name = 'workspace_id' AND c.table_name <> 'workspace_audit' LOOP
    EXECUTE format('SELECT count(*) FROM public.%I WHERE workspace_id = $1', t.table_name) INTO n USING 'ws_t012-a';
    ASSERT n = 0, format('%s: %s rows left', t.table_name, n);
  END LOOP;
  ASSERT NOT EXISTS (SELECT 1 FROM public.workspaces WHERE id = 'ws_t012-a'), 'workspace row';
  ASSERT NOT EXISTS (SELECT 1 FROM public.quotes WHERE id = 't012-q1'), 'quote';
  ASSERT (SELECT count(*) FROM public.attachment_purge_queue WHERE object_key LIKE 'o/%') >= 1, 'object key not queued';
  ASSERT (SELECT count(*) FROM public.workspace_audit WHERE workspace_id = 'ws_t012-a' AND action = 'export') = 1, 'export audit kept';
  ASSERT (SELECT count(*) FROM public.workspace_audit WHERE workspace_id = 'ws_t012-a' AND action = 'workspace_deleted') = 1, 'deletion audit';
  ASSERT NOT EXISTS (SELECT 1 FROM public.workspace_audit WHERE workspace_id = 'ws_t012-a' AND action <> 'workspace_deleted' AND details <> '{}'), 'details scrubbed';
  ASSERT (SELECT count(*) FROM public.quotes WHERE id = 't012-q2') = 1, 'other impresa touched';
  ASSERT (SELECT count(*) FROM public.clients WHERE id = 't012-c2') = 1, 'other impresa touched';
END $$;
