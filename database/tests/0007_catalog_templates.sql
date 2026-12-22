-- 0007: listino and templates: workspace isolation, roles, revision, closed template payload.
-- Synthetic ids only; the runner rolls the transaction back.
INSERT INTO public.workspaces (id, name, auto_created, created_by) VALUES
  ('ws_t007-A', 'A', true, 't007-A'), ('ws_t007-B', 'B', true, 't007-B')
  ON CONFLICT DO NOTHING;
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  ('ws_t007-A', 't007-A', 'owner'), ('ws_t007-B', 't007-B', 'owner'),
  ('ws_t007-A', 't007-M', 'member'), ('ws_t007-A', 't007-V', 'viewer')
  ON CONFLICT DO NOTHING;

SET ROLE authenticated;
SET app.uid = 't007-A';
-- workspace_id omitted: the guard fills the personal workspace.
INSERT INTO public.catalog_items (id, user_id, name, category, unit, price_cents)
  VALUES ('00000000-0000-4000-8000-000000007001', 't007-A', 'Lavabile', 'tinteggiatura', 'm2', 700);
INSERT INTO public.quote_templates (id, user_id, name, quote_type, payload)
  VALUES ('00000000-0000-4000-8000-000000007101', 't007-A', 'Bagno', 'INTERNI', '{"rooms":[]}');
DO $$
DECLARE r public.catalog_items;
BEGIN
  SELECT * INTO r FROM public.catalog_items WHERE id = '00000000-0000-4000-8000-000000007001';
  ASSERT r.workspace_id = 'ws_t007-A' AND r.revision = 1 AND r.active AND r.used_count = 0, 'defaults';
  UPDATE public.catalog_items SET price_cents = 800, revision = 99 WHERE id = r.id;
  ASSERT (SELECT revision FROM public.catalog_items WHERE id = r.id) = 2, 'revision is server managed';
  PERFORM public.myllo_catalog_mark_used(r.id, '2030-01-01');
  ASSERT (SELECT used_count = 1 AND last_used_at <= now() AND price_cents = 800 FROM public.catalog_items WHERE id = r.id), 'mark used';
  BEGIN
    INSERT INTO public.catalog_items (id, user_id, name, unit, price_cents) VALUES (gen_random_uuid(), 't007-A', 'x', 'kg', 1);
    ASSERT false, 'bad unit accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO public.catalog_items (id, user_id, name, unit, price_cents) VALUES (gen_random_uuid(), 't007-A', ' ', 'h', 1);
    ASSERT false, 'empty name accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO public.catalog_items (id, user_id, name, unit, price_cents) VALUES (gen_random_uuid(), 't007-A', 'x', 'h', -1);
    ASSERT false, 'negative price accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO public.quote_templates (id, user_id, name, quote_type, payload)
      VALUES (gen_random_uuid(), 't007-A', 'PII', 'INTERNI', '{"rooms":[],"client":{"name":"X"}}');
    ASSERT false, 'customer stored in a template';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;

-- Another workspace: nothing visible, nothing writable.
SET app.uid = 't007-B';
DO $$
DECLARE n int;
BEGIN
  ASSERT (SELECT count(*) FROM public.catalog_items) = 0, 'B reads A prices';
  ASSERT (SELECT count(*) FROM public.quote_templates) = 0, 'B reads A templates';
  UPDATE public.catalog_items SET price_cents = 1 WHERE id = '00000000-0000-4000-8000-000000007001';
  GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 0, 'foreign update';
  DELETE FROM public.quote_templates WHERE id = '00000000-0000-4000-8000-000000007101';
  GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 0, 'foreign delete';
  PERFORM public.myllo_catalog_mark_used('00000000-0000-4000-8000-000000007001');
  BEGIN
    INSERT INTO public.catalog_items (id, workspace_id, user_id, name, unit, price_cents)
      VALUES (gen_random_uuid(), 'ws_t007-A', 't007-B', 'x', 'h', 1);
    ASSERT false, 'B wrote into A workspace';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.quote_templates (id, user_id, name, quote_type, payload)
      VALUES (gen_random_uuid(), 't007-A', 'x', 'INTERNI', '{}');
    ASSERT false, 'B authored as A';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;

-- A collaborator writes and counts usage but does not delete.
SET app.uid = 't007-M';
DO $$
DECLARE n int;
BEGIN
  UPDATE public.catalog_items SET active = false WHERE id = '00000000-0000-4000-8000-000000007001';
  GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 1, 'member edits';
  INSERT INTO public.catalog_items (id, workspace_id, user_id, name, unit, price_cents)
    VALUES ('00000000-0000-4000-8000-000000007002', 'ws_t007-A', 't007-M', 'Stucco', 'm2', 500);
  DELETE FROM public.catalog_items WHERE workspace_id = 'ws_t007-A';
  GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 0, 'member deletes';
  BEGIN
    UPDATE public.catalog_items SET workspace_id = 'ws_t007-M' WHERE id = '00000000-0000-4000-8000-000000007002';
    ASSERT false, 'moved across workspaces';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;

-- The reserved viewer role reads only.
SET app.uid = 't007-V';
DO $$
DECLARE n int;
BEGIN
  ASSERT (SELECT count(*) FROM public.catalog_items) = 2, 'viewer reads';
  UPDATE public.catalog_items SET price_cents = 1;
  GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 0, 'viewer writes';
END $$;

SET app.uid = 't007-A';
DO $$
DECLARE n int;
BEGIN
  ASSERT (SELECT used_count FROM public.catalog_items WHERE id = '00000000-0000-4000-8000-000000007001') = 1, 'B marked A item';
  DELETE FROM public.catalog_items WHERE id = '00000000-0000-4000-8000-000000007002';
  GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 1, 'owner deletes';
END $$;
RESET ROLE;
