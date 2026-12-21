-- Integration of 0004 + 0005 + 0006 (wave 1): trigger order, per-workspace numbering through
-- the default workspace, a collaborator numbering in the owner's company, cross-company refusal
-- of revisions, transitions and attachments. Synthetic ids only; the runner rolls back.

-- BEFORE triggers fire in name order: the workspace default (0004) must run before numbering (0005).
DO $$
DECLARE names text[];
BEGIN
  SELECT array_agg(t.tgname ORDER BY t.tgname) INTO names FROM pg_trigger t
   WHERE t.tgrelid = 'public.quotes'::regclass AND NOT t.tgisinternal
     AND t.tgname IN ('myllo_quotes_workspace', 'myllo_zz_quotes_number');
  ASSERT names = ARRAY['myllo_quotes_workspace', 'myllo_zz_quotes_number'], 'trigger order: ' || names::text;
END $$;

-- A brand-new account (old build: no workspace_id sent) gets its own workspace and number 1, 2.
SELECT set_config('app.uid', 't099-M', false);
SET ROLE authenticated;
INSERT INTO public.clients (id, user_id, name) VALUES ('t099-c1', 't099-M', 'Cliente');
INSERT INTO public.quotes (id, client_id, user_id) VALUES ('t099-q1', 't099-c1', 't099-M'), ('t099-q2', 't099-c1', 't099-M');
RESET ROLE;
DO $$
BEGIN
  ASSERT (SELECT array_agg(quote_number ORDER BY id) FROM public.quotes WHERE id IN ('t099-q1', 't099-q2')) = ARRAY[1, 2]::bigint[],
    'per-workspace numbering through the default trigger';
  ASSERT (SELECT bool_and(workspace_id = 'ws_t099-M') FROM public.quotes WHERE id IN ('t099-q1', 't099-q2')), 'default workspace';
END $$;

-- A collaborator writes in the owner's company: same counter, author = collaborator.
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES ('ws_t099-M', 't099-L', 'member');
SELECT set_config('app.uid', 't099-L', false);
SET ROLE authenticated;
INSERT INTO public.quotes (id, client_id, user_id, workspace_id) VALUES ('t099-q3', 't099-c1', 't099-L', 'ws_t099-M');
-- Members cannot hard delete (0 rows), only the owner can.
DO $$
DECLARE n bigint;
BEGIN
  ASSERT (SELECT quote_number FROM public.quotes WHERE id = 't099-q3') = 3, 'collaborator uses the company counter';
  DELETE FROM public.quotes WHERE id = 't099-q3';
  GET DIAGNOSTICS n = ROW_COUNT;
  ASSERT n = 0, 'member hard delete touches nothing';
END $$;
RESET ROLE;

-- Another company: no revision, transition, purge or attachment on Marco's quote.
SELECT set_config('app.uid', 't099-B', false);
SET ROLE authenticated;
DO $$
BEGIN
  BEGIN
    PERFORM public.myllo_record_revision(gen_random_uuid(), 't099-q1', 'pdf', '1', '{}'::jsonb, '{}'::jsonb, 'r1');
    ASSERT false, 'foreign revision recorded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.myllo_transition_quote('t099-q1', 'archive');
    ASSERT false, 'foreign transition applied';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.myllo_purge_quote('t099-q1', true);
    ASSERT false, 'foreign purge';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO public.attachments (id, quote_id, kind, mime, bytes, sha256)
      VALUES (gen_random_uuid(), 't099-q1', 'reference', 'image/jpeg', 10, repeat('c', 64));
    ASSERT false, 'attachment on a foreign quote';
  EXCEPTION WHEN foreign_key_violation OR insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO public.attachments (id, kind, mime, bytes, sha256, workspace_id)
      VALUES (gen_random_uuid(), 'logo', 'image/png', 10, repeat('c', 64), 'ws_t099-M');
    ASSERT false, 'logo in a foreign workspace';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  ASSERT (SELECT count(*) FROM public.quote_revisions WHERE quote_id = 't099-q1') = 0, 'no foreign revision rows visible';
END $$;
RESET ROLE;

-- A normal edit of a v2 document that keeps v2 passes the downgrade guard; v2 -> v1 is refused.
SELECT set_config('app.uid', 't099-M', false);
SET ROLE authenticated;
UPDATE public.quotes SET quote_data = '{"schemaVersion": 2, "rooms": []}' WHERE id = 't099-q1';
UPDATE public.quotes SET quote_data = '{"schemaVersion": 2, "rooms": [], "notes": "x"}' WHERE id = 't099-q1';
DO $$
BEGIN
  UPDATE public.quotes SET quote_data = '{"schemaVersion": 1}' WHERE id = 't099-q1';
  ASSERT false, 'downgrade accepted';
EXCEPTION WHEN SQLSTATE 'MY426' THEN NULL;
END $$;
RESET ROLE;
SELECT set_config('app.uid', '', false);
