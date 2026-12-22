-- 0006: attachments isolation, server-owned columns, ready RPC, pinned and quota.
-- Synthetic ids only; the runner rolls the transaction back.
INSERT INTO public.workspaces (id, name, auto_created, created_by) VALUES
  ('ws_t006-A', 'A', true, 't006-A'), ('ws_t006-B', 'B', true, 't006-B')
  ON CONFLICT DO NOTHING;
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  ('ws_t006-A', 't006-A', 'owner'), ('ws_t006-B', 't006-B', 'owner'), ('ws_t006-A', 't006-M', 'member')
  ON CONFLICT DO NOTHING;
SET app.uid = 't006-A';
INSERT INTO public.clients (id, user_id, workspace_id, name) VALUES ('t006-ca', 't006-A', 'ws_t006-A', 'A');
INSERT INTO public.quotes (id, client_id, user_id, workspace_id) VALUES ('t006-qa', 't006-ca', 't006-A', 'ws_t006-A');
GRANT myllo_maintenance TO neondb_owner WITH INHERIT FALSE, SET TRUE;

SET ROLE authenticated;
INSERT INTO public.attachments (id, quote_id, kind, mime, bytes, sha256) VALUES
  ('00000000-0000-4000-8000-000000006001', 't006-qa', 'reference', 'image/jpeg', 100, repeat('a', 64)),
  ('00000000-0000-4000-8000-000000006002', 't006-qa', 'revision_pdf', 'application/pdf', 100, repeat('b', 64));
DO $$
DECLARE r public.attachments;
BEGIN
  SELECT * INTO r FROM public.attachments WHERE id = '00000000-0000-4000-8000-000000006001';
  ASSERT r.workspace_id = 'ws_t006-A' AND r.client_id = 't006-ca' AND r.created_by = 't006-A', 'derived from parent';
  ASSERT r.object_key LIKE 'o/%' AND position('t006' in r.object_key) = 0, 'opaque key';
  ASSERT r.status = 'pending' AND r.visibility = 'internal' AND NOT r.pinned, 'defaults';

  -- Server-owned columns, hard delete and the ready RPC are not available.
  BEGIN
    INSERT INTO public.attachments (id, quote_id, kind, mime, bytes, sha256, object_key)
      VALUES (gen_random_uuid(), 't006-qa', 'reference', 'image/jpeg', 1, repeat('a', 64), r.object_key);
    ASSERT false, 'forged object key accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE public.attachments SET object_key = 'o/00000000-0000-4000-8000-000000000000' WHERE id = r.id;
    ASSERT false, 'object key rewritten';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE public.attachments SET status = 'ready' WHERE id = r.id;
    ASSERT false, 'client marked ready';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    DELETE FROM public.attachments WHERE id = r.id;
    ASSERT false, 'hard delete';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.myllo_attachment_ready(r.id, 100, repeat('a', 64));
    ASSERT false, 'authenticated ran the ready RPC';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.attachments (id, quote_id, kind, mime, bytes, sha256)
      VALUES (gen_random_uuid(), 't006-qa', 'reference', 'image/gif', 1, repeat('a', 64));
    ASSERT false, 'gif accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO public.attachments (id, quote_id, kind, mime, bytes, sha256)
      VALUES (gen_random_uuid(), 't006-qa', 'reference', 'image/jpeg', 10485761, repeat('a', 64));
    ASSERT false, 'oversize accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;

SET app.uid = 't006-B';
DO $$
DECLARE n int;
BEGIN
  ASSERT (SELECT count(*) FROM public.attachments) = 0, 'B reads A attachments';
  UPDATE public.attachments SET caption = 'x' WHERE id = '00000000-0000-4000-8000-000000006001';
  GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 0, 'foreign update';
  BEGIN
    INSERT INTO public.attachments (id, quote_id, kind, mime, bytes, sha256)
      VALUES (gen_random_uuid(), 't006-qa', 'reference', 'image/jpeg', 1, repeat('a', 64));
    ASSERT false, 'B attached to A quote';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
    INSERT INTO public.attachments (id, workspace_id, kind, mime, bytes, sha256)
      VALUES (gen_random_uuid(), 'ws_t006-A', 'logo', 'image/png', 1, repeat('a', 64));
    ASSERT false, 'B wrote into A workspace';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;

-- A collaborator adds photos, not the company logo.
SET app.uid = 't006-M';
INSERT INTO public.attachments (id, quote_id, kind, mime, bytes, sha256) VALUES
  ('00000000-0000-4000-8000-000000006003', 't006-qa', 'site', 'image/webp', 5, repeat('c', 64));
DO $$
BEGIN
  BEGIN
    INSERT INTO public.attachments (id, workspace_id, kind, mime, bytes, sha256)
      VALUES (gen_random_uuid(), 'ws_t006-A', 'logo', 'image/png', 1, repeat('a', 64));
    ASSERT false, 'member uploaded a logo';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;

SET ROLE myllo_maintenance;
DO $$
BEGIN
  ASSERT NOT public.myllo_attachment_ready('00000000-0000-4000-8000-000000006001', 99, repeat('a', 64)), 'wrong size marked ready';
  ASSERT public.myllo_attachment_ready('00000000-0000-4000-8000-000000006001', 100, repeat('a', 64)), 'ready';
  ASSERT public.myllo_attachment_ready('00000000-0000-4000-8000-000000006002', 100, repeat('b', 64)), 'ready pdf';
  BEGIN
    PERFORM 1 FROM public.attachments;
    ASSERT false, 'maintenance reads the table';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;

SET ROLE authenticated;
SET app.uid = 't006-A';
DO $$
BEGIN
  ASSERT (SELECT pinned FROM public.attachments WHERE id = '00000000-0000-4000-8000-000000006002'), 'revision PDF pinned';
  BEGIN
    UPDATE public.attachments SET deleted_at = now() WHERE id = '00000000-0000-4000-8000-000000006002';
    ASSERT false, 'pinned file removed';
  EXCEPTION WHEN raise_exception THEN NULL; END;
  UPDATE public.attachments SET deleted_at = '2000-01-01' WHERE id = '00000000-0000-4000-8000-000000006001';
  ASSERT (SELECT deleted_at > now() - interval '1 hour' FROM public.attachments WHERE id = '00000000-0000-4000-8000-000000006001'), 'server stamp';
END $$;

-- Persistent per-workspace limits: 1 GiB, then 300 uploads per hour.
DO $$
DECLARE i int := 0;
BEGIN
  BEGIN
    FOR i IN 1..200 LOOP
      INSERT INTO public.attachments (id, quote_id, kind, mime, bytes, sha256)
        VALUES (gen_random_uuid(), 't006-qa', 'reference', 'image/jpeg', 10485760, repeat('d', 64));
    END LOOP;
    ASSERT false, 'quota not enforced';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM = 'myllo_quota_exceeded', SQLERRM; END;
  BEGIN
    FOR i IN 1..400 LOOP
      INSERT INTO public.attachments (id, quote_id, kind, mime, bytes, sha256)
        VALUES (gen_random_uuid(), 't006-qa', 'reference', 'image/jpeg', 1, repeat('e', 64));
    END LOOP;
    ASSERT false, 'rate limit not enforced';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM = 'myllo_rate_limited', SQLERRM; END;
END $$;
RESET ROLE;
