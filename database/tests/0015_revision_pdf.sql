-- 0015: il PDF inviato si collega alla revisione una volta sola, solo se è un PDF pronto della stessa
-- impresa e dello stesso preventivo; le revisioni restano immutabili. Solo id sintetici t015-*.
INSERT INTO public.workspaces (id, name, created_by) VALUES ('t015-w', 'Impresa 15', 't015-o'), ('t015-x', 'Altra', 't015-x');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  ('t015-w', 't015-o', 'owner'), ('t015-w', 't015-m', 'member'), ('t015-w', 't015-v', 'viewer'), ('t015-x', 't015-x', 'owner');
INSERT INTO public.clients (id, user_id, workspace_id, name) VALUES ('t015-c', 't015-o', 't015-w', 'Cliente'), ('t015-cx', 't015-x', 't015-x', 'Altro');
INSERT INTO public.quotes (id, client_id, user_id, workspace_id, quote_data) VALUES
  ('t015-q', 't015-c', 't015-o', 't015-w', '{"type":"GENERICA"}'), ('t015-q2', 't015-c', 't015-o', 't015-w', '{"type":"GENERICA"}'),
  ('t015-qx', 't015-cx', 't015-x', 't015-x', '{"type":"GENERICA"}');
GRANT myllo_maintenance TO neondb_owner WITH INHERIT FALSE, SET TRUE;

SET ROLE authenticated;
SET app.uid = 't015-m';
SELECT public.myllo_record_revision('00000000-0000-4000-8000-000000015001', 't015-q', 'whatsapp', '1', '{"type":"GENERICA"}', '{"gross":100}', 'myllo-pdf-1');
SELECT public.myllo_record_revision('00000000-0000-4000-8000-000000015002', 't015-q2', 'pdf', '1', '{"type":"GENERICA"}', '{"gross":100}', 'myllo-pdf-1');
-- PDF della revisione 1 (stesso id), un PDF della revisione 2 caricato sul preventivo sbagliato, una foto.
INSERT INTO public.attachments (id, quote_id, kind, mime, bytes, sha256) VALUES
  ('00000000-0000-4000-8000-000000015001', 't015-q', 'revision_pdf', 'application/pdf', 100, repeat('a', 64)),
  ('00000000-0000-4000-8000-000000015002', 't015-q', 'revision_pdf', 'application/pdf', 100, repeat('b', 64));

DO $$
BEGIN
  BEGIN
    PERFORM public.myllo_attach_revision_pdf('00000000-0000-4000-8000-000000015001');
    RAISE EXCEPTION 'collegato un PDF non ancora pronto';
  EXCEPTION WHEN SQLSTATE 'P0002' THEN ASSERT SQLERRM = 'MYLLO_PDF_NOT_READY', SQLERRM;
  END;
  BEGIN
    PERFORM public.myllo_attach_revision_pdf('00000000-0000-4000-8000-0000000150ff');
    RAISE EXCEPTION 'revisione inesistente';
  EXCEPTION WHEN SQLSTATE 'P0002' THEN ASSERT SQLERRM = 'MYLLO_REVISION_NOT_FOUND', SQLERRM;
  END;
  -- Nessun UPDATE diretto, nemmeno della chiave.
  BEGIN
    UPDATE public.quote_revisions SET pdf_object_key = 'o/x' WHERE id = '00000000-0000-4000-8000-000000015001';
    RAISE EXCEPTION 'UPDATE diretto';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

RESET ROLE;
SET ROLE myllo_maintenance;
SELECT public.myllo_attachment_ready('00000000-0000-4000-8000-000000015001', 100, repeat('a', 64));
SELECT public.myllo_attachment_ready('00000000-0000-4000-8000-000000015002', 100, repeat('b', 64));
RESET ROLE;

-- Nemmeno il proprietario della tabella aggira l'immutabilità senza la RPC.
DO $$
BEGIN
  UPDATE public.quote_revisions SET pdf_object_key = 'o/x' WHERE id = '00000000-0000-4000-8000-000000015001';
  RAISE EXCEPTION 'UPDATE fuori dalla RPC';
EXCEPTION WHEN insufficient_privilege THEN ASSERT SQLERRM = 'MYLLO_REVISION_IMMUTABLE', SQLERRM;
END $$;

SET ROLE authenticated;
-- Altra impresa e sola lettura: rifiutati.
SET app.uid = 't015-x';
DO $$
BEGIN
  PERFORM public.myllo_attach_revision_pdf('00000000-0000-4000-8000-000000015001');
  RAISE EXCEPTION 'collegato da un''altra impresa';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
SET app.uid = 't015-v';
DO $$
BEGIN
  PERFORM public.myllo_attach_revision_pdf('00000000-0000-4000-8000-000000015001');
  RAISE EXCEPTION 'collegato in sola lettura';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;

SET app.uid = 't015-m';
DO $$
DECLARE a jsonb; b jsonb; r public.quote_revisions;
BEGIN
  -- Il PDF della revisione 2 è sul preventivo sbagliato: non si collega.
  BEGIN
    PERFORM public.myllo_attach_revision_pdf('00000000-0000-4000-8000-000000015002');
    RAISE EXCEPTION 'collegato un PDF di un altro preventivo';
  EXCEPTION WHEN SQLSTATE 'P0002' THEN NULL;
  END;
  a := public.myllo_attach_revision_pdf('00000000-0000-4000-8000-000000015001');
  ASSERT NOT (a ->> 'replayed')::boolean AND a ->> 'pdf_object_key' LIKE 'o/%', a::text;
  b := public.myllo_attach_revision_pdf('00000000-0000-4000-8000-000000015001');
  ASSERT (b ->> 'replayed')::boolean AND b ->> 'pdf_object_key' = a ->> 'pdf_object_key', b::text;
  SELECT * INTO r FROM public.quote_revisions WHERE id = '00000000-0000-4000-8000-000000015001';
  ASSERT r.pdf_object_key = a ->> 'pdf_object_key' AND r.pdf_sha256 = repeat('a', 64), 'chiave e impronta';
  ASSERT r.revision_no = 1 AND r.channel = 'whatsapp' AND r.created_by = 't015-m', 'il resto non cambia';
  ASSERT current_setting('myllo.attach_pdf', true) = 'off', 'variabile spenta dopo la RPC';
  -- Il file collegato è fissato: non si cestina.
  BEGIN
    UPDATE public.attachments SET deleted_at = now() WHERE id = '00000000-0000-4000-8000-000000015001';
    RAISE EXCEPTION 'PDF inviato cestinato';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM = 'myllo_attachment_pinned', SQLERRM;
  END;
END $$;
RESET ROLE;
