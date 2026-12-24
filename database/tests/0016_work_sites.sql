-- 0016: cantieri. Impresa del cliente, ruoli (Collaboratore scrive e archivia, solo il Titolare elimina),
-- isolamento tra imprese, revisione dal server, backfill deterministico. Id sintetici; il runner annulla.
INSERT INTO public.workspaces (id, name, auto_created, created_by) VALUES
  ('ws_t016-A', 'A', true, 't016-A'), ('ws_t016-B', 'B', true, 't016-B')
  ON CONFLICT DO NOTHING;
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  ('ws_t016-A', 't016-A', 'owner'), ('ws_t016-B', 't016-B', 'owner'), ('ws_t016-A', 't016-M', 'member')
  ON CONFLICT DO NOTHING;
INSERT INTO public.clients (id, user_id, workspace_id, name) VALUES
  ('t016-c1', 't016-A', 'ws_t016-A', 'Cliente A'), ('t016-c2', 't016-B', 'ws_t016-B', 'Cliente B');

SET ROLE authenticated;
SET app.uid = 't016-A';
-- workspace_id omesso: lo decide il cliente.
INSERT INTO public.work_sites (id, user_id, client_id, name, address, city, province)
  VALUES ('00000000-0000-4000-8000-000000016001', 't016-A', 't016-c1', 'Casa al mare', 'Via del Porto 3', 'Rapallo', 'ge');
DO $$
DECLARE r public.work_sites;
BEGIN
  SELECT * INTO r FROM public.work_sites WHERE id = '00000000-0000-4000-8000-000000016001';
  ASSERT r.workspace_id = 'ws_t016-A' AND r.status = 'active' AND r.revision = 1 AND r.province = 'GE', 'valori iniziali';
  UPDATE public.work_sites SET status = 'archived', revision = 99 WHERE id = r.id;
  ASSERT (SELECT revision = 2 AND status = 'archived' FROM public.work_sites WHERE id = r.id), 'revisione dal server';
  BEGIN
    UPDATE public.work_sites SET status = 'chiuso' WHERE id = r.id;
    ASSERT false, 'stato non valido accettato';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO public.work_sites (id, user_id, client_id) VALUES (gen_random_uuid(), 't016-A', 't016-c1');
    ASSERT false, 'cantiere senza nome né indirizzo';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO public.work_sites (id, user_id, client_id, name) VALUES (gen_random_uuid(), 't016-A', 't016-c2', 'x');
    ASSERT false, 'cantiere sul cliente di un''altra impresa';
  EXCEPTION WHEN insufficient_privilege OR foreign_key_violation THEN NULL; END;
  BEGIN
    UPDATE public.work_sites SET client_id = 't016-c2' WHERE id = r.id;
    ASSERT false, 'cliente cambiato';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;

-- Un'altra impresa non vede né scrive nulla.
SET app.uid = 't016-B';
DO $$
DECLARE n int;
BEGIN
  ASSERT (SELECT count(*) FROM public.work_sites WHERE client_id = 't016-c1') = 0, 'B legge i cantieri di A';
  UPDATE public.work_sites SET notes = 'x' WHERE id = '00000000-0000-4000-8000-000000016001';
  GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 0, 'modifica da fuori impresa';
  DELETE FROM public.work_sites WHERE id = '00000000-0000-4000-8000-000000016001';
  GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 0, 'eliminazione da fuori impresa';
  BEGIN
    INSERT INTO public.work_sites (id, workspace_id, user_id, client_id, name) VALUES (gen_random_uuid(), 'ws_t016-A', 't016-B', 't016-c1', 'x');
    ASSERT false, 'B scrive nell''impresa di A';
  EXCEPTION WHEN insufficient_privilege OR foreign_key_violation THEN NULL; END;
END $$;

-- Il Collaboratore crea, modifica e archivia, ma non elimina.
SET app.uid = 't016-M';
DO $$
DECLARE n int;
BEGIN
  INSERT INTO public.work_sites (id, user_id, client_id, address) VALUES ('00000000-0000-4000-8000-000000016002', 't016-M', 't016-c1', 'Via Monte 1');
  UPDATE public.work_sites SET status = 'active', notes = 'chiavi dal vicino' WHERE id = '00000000-0000-4000-8000-000000016001';
  GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 1, 'il collaboratore modifica';
  DELETE FROM public.work_sites WHERE client_id = 't016-c1';
  GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 0, 'il collaboratore elimina';
END $$;

SET app.uid = 't016-A';
DO $$
DECLARE n int;
BEGIN
  DELETE FROM public.work_sites WHERE id = '00000000-0000-4000-8000-000000016002';
  GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 1, 'il titolare elimina';
END $$;
RESET ROLE;

-- Il cliente eliminato definitivamente porta via i suoi cantieri.
DELETE FROM public.clients WHERE id = 't016-c1';
DO $$ BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM public.work_sites WHERE client_id = 't016-c1'), 'cantieri orfani';
  ASSERT EXISTS (SELECT 1 FROM public.myllo_migrations WHERE version = '0016'), 'versione registrata';
END $$;
