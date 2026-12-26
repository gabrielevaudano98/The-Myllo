-- 0017: note sul cliente. Impresa del cliente, ruoli, isolamento tra imprese, limiti, eliminazione a cascata.
-- Id sintetici; il runner annulla.
INSERT INTO public.workspaces (id, name, auto_created, created_by) VALUES
  ('ws_t017-A', 'A', true, 't017-A'), ('ws_t017-B', 'B', true, 't017-B') ON CONFLICT DO NOTHING;
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  ('ws_t017-A', 't017-A', 'owner'), ('ws_t017-B', 't017-B', 'owner'), ('ws_t017-A', 't017-M', 'member'), ('ws_t017-A', 't017-V', 'viewer') ON CONFLICT DO NOTHING;
INSERT INTO public.clients (id, user_id, workspace_id, name) VALUES
  ('t017-c1', 't017-A', 'ws_t017-A', 'Cliente A'), ('t017-c2', 't017-B', 'ws_t017-B', 'Cliente B'), ('t017-c3', 't017-A', 'ws_t017-A', 'Altro cliente');
INSERT INTO public.quotes (id, user_id, workspace_id, client_id, quote_data) VALUES ('t017-q1', 't017-A', 'ws_t017-A', 't017-c1', '{}');

SET ROLE authenticated;
SET app.uid = 't017-A';
-- workspace_id omesso: lo decide il cliente.
INSERT INTO public.client_notes (id, user_id, client_id, kind, body, due_on)
  VALUES ('00000000-0000-4000-8000-000000017001', 't017-A', 't017-c1', 'task', 'Chiavi dal portiere', '2026-12-30');
DO $$
DECLARE r public.client_notes;
BEGIN
  SELECT * INTO r FROM public.client_notes WHERE id = '00000000-0000-4000-8000-000000017001';
  ASSERT r.workspace_id = 'ws_t017-A' AND r.revision = 1 AND r.done_at IS NULL AND r.due_on = '2026-12-30', 'valori iniziali';
  UPDATE public.client_notes SET done_at = now(), revision = 99 WHERE id = r.id;
  ASSERT (SELECT revision = 2 AND done_at IS NOT NULL FROM public.client_notes WHERE id = r.id), 'revisione dal server';
  BEGIN
    UPDATE public.client_notes SET body = repeat('a', 2001) WHERE id = r.id;
    ASSERT false, 'riga troppo lunga accettata';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE public.client_notes SET kind = 'altro' WHERE id = r.id;
    ASSERT false, 'tipo di riga sconosciuto accettato';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE public.client_notes SET kind = 'text' WHERE id = r.id;
    ASSERT false, 'scadenza su una riga di testo';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE public.client_notes SET due_time = '15:30', assignee = 't017-M', runs = '[{"text":"Chiavi","marks":["bold"]}]' WHERE id = r.id;
  ASSERT (SELECT due_time = '15:30' AND assignee = 't017-M' FROM public.client_notes WHERE id = r.id), 'ora e persona';
  UPDATE public.client_notes SET assignee = 't017-B' WHERE id = r.id;
  ASSERT (SELECT assignee IS NULL FROM public.client_notes WHERE id = r.id), 'assegnata a chi non è nell''impresa';
  BEGIN
    UPDATE public.client_notes SET due_on = NULL WHERE id = r.id;
    ASSERT false, 'ora senza giorno';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE public.client_notes SET runs = '{}' WHERE id = r.id;
    ASSERT false, 'formattazione non valida';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO public.client_notes (id, user_id, client_id) VALUES ('00000000-0000-4000-8000-000000017003', 't017-A', 't017-c1');
  ASSERT (SELECT kind = 'text' AND body = '' FROM public.client_notes WHERE id = '00000000-0000-4000-8000-000000017003'), 'riga bianca';
  DELETE FROM public.client_notes WHERE id = '00000000-0000-4000-8000-000000017003';
  BEGIN
    INSERT INTO public.client_notes (id, user_id, client_id, body) VALUES (gen_random_uuid(), 't017-A', 't017-c2', 'x');
    ASSERT false, 'nota sul cliente di un''altra impresa';
  EXCEPTION WHEN insufficient_privilege OR foreign_key_violation THEN NULL; END;
  BEGIN
    UPDATE public.client_notes SET client_id = 't017-c2' WHERE id = r.id;
    ASSERT false, 'cliente cambiato';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;

-- Un'altra impresa non vede né scrive nulla.
SET app.uid = 't017-B';
DO $$
DECLARE n int;
BEGIN
  ASSERT (SELECT count(*) FROM public.client_notes WHERE client_id = 't017-c1') = 0, 'B legge le note di A';
  UPDATE public.client_notes SET body = 'x' WHERE id = '00000000-0000-4000-8000-000000017001';
  GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 0, 'modifica da fuori impresa';
  DELETE FROM public.client_notes WHERE id = '00000000-0000-4000-8000-000000017001';
  GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 0, 'eliminazione da fuori impresa';
  BEGIN
    INSERT INTO public.client_notes (id, workspace_id, user_id, client_id, body) VALUES (gen_random_uuid(), 'ws_t017-A', 't017-B', 't017-c1', 'x');
    ASSERT false, 'B scrive nell''impresa di A';
  EXCEPTION WHEN insufficient_privilege OR foreign_key_violation THEN NULL; END;
END $$;

-- Chi può solo leggere legge e basta.
SET app.uid = 't017-V';
DO $$
DECLARE n int;
BEGIN
  ASSERT (SELECT count(*) FROM public.client_notes WHERE client_id = 't017-c1') = 1, 'il lettore legge';
  DELETE FROM public.client_notes WHERE client_id = 't017-c1';
  GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 0, 'il lettore elimina';
END $$;

-- Il Collaboratore scrive, modifica ed elimina.
SET app.uid = 't017-M';
DO $$
DECLARE n int;
BEGIN
  INSERT INTO public.client_notes (id, user_id, client_id, body) VALUES ('00000000-0000-4000-8000-000000017002', 't017-M', 't017-c1', 'Campioni colore');
  UPDATE public.client_notes SET body = 'Chiavi dal vicino', done_at = NULL WHERE id = '00000000-0000-4000-8000-000000017001';
  GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 1, 'il collaboratore modifica';
  DELETE FROM public.client_notes WHERE id = '00000000-0000-4000-8000-000000017002';
  GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 1, 'il collaboratore elimina';
END $$;

-- Una pagina anche per il cantiere e il preventivo, solo dello stesso cliente; la riga non cambia pagina.
INSERT INTO public.work_sites (id, user_id, client_id, address) VALUES
  ('00000000-0000-4000-8000-0000000170a1', 't017-M', 't017-c1', 'Via Prova 1'), ('00000000-0000-4000-8000-0000000170a2', 't017-M', 't017-c3', 'Via Prova 2');
INSERT INTO public.client_notes (id, user_id, client_id, site_id, body) VALUES ('00000000-0000-4000-8000-000000017004', 't017-M', 't017-c1', '00000000-0000-4000-8000-0000000170a1', 'Terzo piano');
INSERT INTO public.client_notes (id, user_id, client_id, quote_id, body) VALUES ('00000000-0000-4000-8000-000000017005', 't017-M', 't017-c1', 't017-q1', 'Chiede lo sconto');
DO $$ BEGIN
  BEGIN
    INSERT INTO public.client_notes (id, user_id, client_id, site_id) VALUES (gen_random_uuid(), 't017-M', 't017-c1', '00000000-0000-4000-8000-0000000170a2');
    ASSERT false, 'cantiere di un altro cliente';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
    INSERT INTO public.client_notes (id, user_id, client_id, quote_id) VALUES (gen_random_uuid(), 't017-M', 't017-c3', 't017-q1');
    ASSERT false, 'preventivo di un altro cliente';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
    INSERT INTO public.client_notes (id, user_id, client_id, site_id, quote_id) VALUES (gen_random_uuid(), 't017-M', 't017-c1', '00000000-0000-4000-8000-0000000170a1', 't017-q1');
    ASSERT false, 'due pagine insieme';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE public.client_notes SET site_id = NULL WHERE id = '00000000-0000-4000-8000-000000017004';
    ASSERT false, 'riga spostata di pagina';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET app.uid = 't017-A';
DELETE FROM public.work_sites WHERE id = '00000000-0000-4000-8000-0000000170a1';
DO $$ BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM public.client_notes WHERE id = '00000000-0000-4000-8000-000000017004'), 'note del cantiere eliminato';
  ASSERT EXISTS (SELECT 1 FROM public.client_notes WHERE id = '00000000-0000-4000-8000-000000017005'), 'le altre restano';
END $$;
RESET ROLE;

-- Il cliente eliminato definitivamente porta via le sue note.
DELETE FROM public.clients WHERE id = 't017-c1';
DO $$ BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM public.client_notes WHERE client_id = 't017-c1'), 'note orfane';
  ASSERT EXISTS (SELECT 1 FROM public.myllo_migrations WHERE version = '0017'), 'versione registrata';
END $$;
