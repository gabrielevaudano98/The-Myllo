-- 0005 (#52, #56, ADR 0012): numerazione per impresa, stato separato, revisioni immutabili, purge, anti-downgrade.
-- Eseguito da neondb_owner in una transazione annullata dal runner. Solo id sintetici t005-*.
-- I 50 inserimenti davvero concorrenti sono in 0005_concurrency.sh (sessioni separate).

-- Impresa A: Titolare ua, Collaboratore um, viewer uv (riservato). Impresa B: Titolare ub.
SET app.uid = 't005-ua';
INSERT INTO public.workspaces (id, name, created_by) VALUES ('t005-wa', 'Impresa A', 't005-ua'), ('t005-wb', 'Impresa B', 't005-ub');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  ('t005-wa', 't005-ua', 'owner'), ('t005-wa', 't005-um', 'member'), ('t005-wa', 't005-uv', 'viewer'), ('t005-wb', 't005-ub', 'owner');
INSERT INTO public.clients (id, user_id, workspace_id, name) VALUES ('t005-ca', 't005-ua', 't005-wa', 'Cliente A');
INSERT INTO public.quotes (id, client_id, user_id, workspace_id, quote_data, quote_number) VALUES
  ('t005-q1', 't005-ca', 't005-ua', 't005-wa', '{"id":"t005-q1","type":"GENERICO","date":"2026-12-01","discount":0,"totalCost":20,
    "workItems":[{"id":"w1","name":"Pittura","price":10,"billing":"fixed","qty":2}],
    "renderingPhotos":[{"id":"r1","dataUrl":"data:image/png;base64,AAAA","description":"Vista"}],"schemaVersion":1}', 999999),
  ('t005-q2', 't005-ca', 't005-ua', 't005-wa', '{"id":"t005-q2","type":"GENERICO","schemaVersion":2}', NULL),
  ('t005-q3', 't005-ca', 't005-ua', 't005-wa', '{"id":"t005-q3","type":"GENERICO"}', NULL);
SET app.uid = 't005-ub';
INSERT INTO public.clients (id, user_id, workspace_id, name) VALUES ('t005-cb', 't005-ub', 't005-wb', 'Cliente B');
INSERT INTO public.quotes (id, client_id, user_id, workspace_id, quote_data) VALUES ('t005-qb', 't005-cb', 't005-ub', 't005-wb', '{"id":"t005-qb"}');
RESET app.uid;

-- 1. Numerazione per impresa sulla colonna esistente.
DO $$
DECLARE n bigint;
BEGIN
  -- Il numero mandato dal client (999999) è ignorato: contatori indipendenti per impresa, da 1.
  ASSERT (SELECT array_agg(quote_number ORDER BY quote_number) FROM public.quotes WHERE workspace_id = 't005-wa') = ARRAY[1, 2, 3]::bigint[], 'numeri A';
  ASSERT (SELECT quote_number FROM public.quotes WHERE id = 't005-qb') = 1, 'contatore B indipendente';
  ASSERT (SELECT next_quote_no FROM public.workspace_counters WHERE workspace_id = 't005-wa') = 4, 'contatore A';
  -- Imprese preesistenti: contatore = max + 1, nessun numero cambiato (il runner confronta quote_number).
  ASSERT NOT EXISTS (SELECT 1 FROM (SELECT workspace_id, max(quote_number) m FROM public.quotes GROUP BY workspace_id) q
                      LEFT JOIN public.workspace_counters c USING (workspace_id) WHERE c.next_quote_no IS NULL OR c.next_quote_no <= q.m), 'contatori iniziali';
  -- Unicità: globale tolta, per impresa presente.
  ASSERT NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.quotes'::regclass AND conname = 'quotes_quote_number_key'), 'unicità globale rimasta';
  ASSERT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.quotes'::regclass AND conname = 'quotes_workspace_quote_number_key' AND contype = 'u'), 'unicità per impresa';
  ASSERT (SELECT data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'quotes' AND column_name = 'quote_number') = 'bigint', 'R-04: stessa colonna, stesso tipo per send-quote';
  -- Un inserimento annullato non consuma il numero (contiguità).
  BEGIN
    INSERT INTO public.quotes (id, client_id, user_id, workspace_id) VALUES ('t005-rb', 't005-ca', 't005-ua', 't005-wa');
    RAISE EXCEPTION 'rollback';
  EXCEPTION WHEN raise_exception THEN NULL;
  END;
  INSERT INTO public.quotes (id, client_id, user_id, workspace_id) VALUES ('t005-q4', 't005-ca', 't005-ua', 't005-wa') RETURNING quote_number INTO n;
  ASSERT n = 4, 'contiguo dopo un annullamento: ' || n;
  -- Il numero non si cambia dopo l'assegnazione.
  BEGIN
    UPDATE public.quotes SET quote_number = 77 WHERE id = 't005-q4';
    RAISE EXCEPTION 'quote_number modificato';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  -- Un replay di createQuote (stesso id) fallisce sulla chiave primaria e non consuma numeri.
  BEGIN
    INSERT INTO public.quotes (id, client_id, user_id, workspace_id) VALUES ('t005-q4', 't005-ca', 't005-ua', 't005-wa');
    RAISE EXCEPTION 'doppio inserimento';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  ASSERT (SELECT next_quote_no FROM public.workspace_counters WHERE workspace_id = 't005-wa') = 5, 'replay senza buchi';
  DELETE FROM public.quotes WHERE id = 't005-q4';
END $$;

-- 2. Permessi: nessuna scrittura diretta, lettura solo ai membri, contatori invisibili.
SET ROLE authenticated;
SET app.uid = 't005-ua';
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['quote_status', 'quote_revisions', 'quote_events'] LOOP
    BEGIN
      EXECUTE format('INSERT INTO public.%I (quote_id) VALUES (''t005-q1'')', t);
      RAISE EXCEPTION 'insert diretto su %', t;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
      EXECUTE format('UPDATE public.%I SET quote_id = quote_id', t);
      RAISE EXCEPTION 'update diretto su %', t;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
      EXECUTE format('DELETE FROM public.%I', t);
      RAISE EXCEPTION 'delete diretto su %', t;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END LOOP;
  BEGIN
    PERFORM 1 FROM public.workspace_counters;
    RAISE EXCEPTION 'contatori leggibili';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.myllo_apply_transition('t005-q1', 'accept', 'client');
    RAISE EXCEPTION 'funzione interna eseguibile';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
SET ROLE anonymous;
DO $$
BEGIN
  BEGIN
    PERFORM public.myllo_transition_quote('t005-q1', 'accept');
    RAISE EXCEPTION 'anonymous esegue le RPC';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;
SELECT set_config('t005.rev', revision::text, false) FROM public.quotes WHERE id = 't005-q1';

-- 3. Registrazione dal Collaboratore: snapshot = copia di lavoro (byte tolti) → non divergente.
SET ROLE authenticated;
SET app.uid = 't005-um';
DO $$
DECLARE r jsonb;
BEGIN
  r := public.myllo_record_revision(
    p_revision_id => '00000000-0000-4000-8000-000000000501', p_quote_id => 't005-q1', p_channel => 'whatsapp', p_printed_ref => '1',
    p_quote_snapshot => '{"id":"t005-q1","type":"GENERICO","date":"2026-12-01","discount":0,"totalCost":20,"quoteNumber":"1",
      "workItems":[{"id":"w1","name":"Pittura","price":10,"billing":"fixed","qty":2}],
      "renderingPhotos":[{"id":"r1","sha256":"abc","description":"Vista"}]}',
    p_totals => '{"subtotal":2000,"discount":0,"net":2000,"vat":null,"gross":2000}', p_renderer => 'myllo-0.0.4/pdf-1',
    p_company_snapshot => '{"name":"Ditta","logo":{"dataUrl":"data:image/png;base64,BBBB","mime":"image/png"}}',
    p_sent_at => now() - interval '1 hour', p_valid_until => '2027-01-15');
  ASSERT (r ->> 'revision_no')::int = 1 AND NOT (r ->> 'diverged')::boolean AND NOT (r ->> 'number_pending')::boolean, r::text;
  ASSERT (SELECT status FROM public.quote_status WHERE quote_id = 't005-q1') = 'sent', 'stato inviato';
  ASSERT (SELECT created_by FROM public.quote_revisions WHERE id = '00000000-0000-4000-8000-000000000501') = 't005-um', 'autore';
  ASSERT (SELECT NOT (company_snapshot -> 'logo' ? 'dataUrl') AND company_snapshot #>> '{logo,mime}' = 'image/png'
            FROM public.quote_revisions WHERE id = '00000000-0000-4000-8000-000000000501'), 'byte del logo tolti';
  ASSERT (SELECT count(*) FROM public.quote_events WHERE quote_id = 't005-q1' AND kind = 'sent') = 1, 'evento invio';
  -- Replay idempotente: stessa riga, nessun duplicato.
  r := public.myllo_record_revision('00000000-0000-4000-8000-000000000501', 't005-q1', 'whatsapp', '1', '{"id":"t005-q1"}', '{}', 'x');
  ASSERT (r ->> 'replayed')::boolean AND (r ->> 'revision_no')::int = 1, 'replay';
  ASSERT (SELECT count(*) FROM public.quote_revisions WHERE quote_id = 't005-q1') = 1, 'replay duplicato';
  -- Byte nello snapshot: tolti; snapshot troppo grande: rifiutato (R-12).
  BEGIN
    PERFORM public.myllo_record_revision('00000000-0000-4000-8000-000000000599', 't005-q1', 'pdf', '1',
      jsonb_build_object('id', 't005-q1', 'notes', repeat('x', 600000)), '{}', 'x');
    RAISE EXCEPTION 'snapshot enorme accettato';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  -- Totali non interi rifiutati.
  BEGIN
    PERFORM public.myllo_record_revision('00000000-0000-4000-8000-000000000598', 't005-q1', 'pdf', '1', '{"id":"t005-q1"}', '{"net":10.5}', 'x');
    RAISE EXCEPTION 'totali in euro accettati';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
END $$;
-- Il viewer (riservato) e un'altra impresa non registrano né vedono.
SET app.uid = 't005-uv';
DO $$
BEGIN
  BEGIN
    PERFORM public.myllo_record_revision('00000000-0000-4000-8000-000000000597', 't005-q1', 'pdf', '1', '{"id":"t005-q1"}', '{}', 'x');
    RAISE EXCEPTION 'viewer registra';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  ASSERT (SELECT count(*) FROM public.quote_revisions WHERE quote_id = 't005-q1') = 1, 'viewer legge';
END $$;
SET app.uid = 't005-ub';
DO $$
BEGIN
  ASSERT (SELECT count(*) FROM public.quote_revisions WHERE workspace_id = 't005-wa') = 0, 'revisioni visibili a B';
  ASSERT (SELECT count(*) FROM public.quote_status WHERE workspace_id = 't005-wa') = 0, 'stato visibile a B';
  BEGIN
    PERFORM public.myllo_transition_quote('t005-q1', 'accept');
    RAISE EXCEPTION 'B cambia lo stato di A';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.myllo_record_revision('00000000-0000-4000-8000-000000000596', 't005-q1', 'pdf', '1', '{"id":"t005-q1"}', '{}', 'x');
    RAISE EXCEPTION 'B registra su A';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;
RESET app.uid;
-- La registrazione e lo stato non toccano la riga quotes (R-06).
DO $$
BEGIN
  ASSERT (SELECT revision FROM public.quotes WHERE id = 't005-q1') = current_setting('t005.rev')::bigint, 'revision del preventivo incrementata';
END $$;

-- 4. Revisione offline divergente (R-08): Laura modifica dal PC, Franco aveva già condiviso il PDF offline.
SET app.uid = 't005-ua';
UPDATE public.quotes SET quote_data = quote_data || '{"totalCost":35}' WHERE id = 't005-q1';
SELECT set_config('t005.rev', revision::text, false) FROM public.quotes WHERE id = 't005-q1';
SET ROLE authenticated;
DO $$
DECLARE r jsonb;
BEGIN
  r := public.myllo_record_revision('00000000-0000-4000-8000-000000000502', 't005-q1', 'pdf', 'A1B2C3',
    '{"id":"t005-q1","type":"GENERICO","totalCost":20}', '{"net":2000,"gross":2000}', 'myllo-0.0.4/pdf-1',
    p_sent_at => now() + interval '3 days');
  ASSERT (r ->> 'revision_no')::int = 2 AND (r ->> 'diverged')::boolean AND (r ->> 'number_pending')::boolean, r::text;
  ASSERT (SELECT sent_at <= now() FROM public.quote_revisions WHERE id = '00000000-0000-4000-8000-000000000502'), 'invio nel futuro';
  ASSERT (SELECT count(*) FROM public.quote_events WHERE quote_id = 't005-q1' AND kind = 'diverged') = 1, 'evento divergenza';
  ASSERT (SELECT last_sent_revision_id FROM public.quote_status WHERE quote_id = 't005-q1') = '00000000-0000-4000-8000-000000000502', 'ultima inviata';
END $$;

-- 5. Transizioni (tabella ADR 0012 §3).
DO $$
DECLARE r jsonb;
BEGIN
  -- Accettare la rev. 1 quando il cliente ha la rev. 2: rifiutato.
  BEGIN
    PERFORM public.myllo_transition_quote('t005-q1', 'accept', '00000000-0000-4000-8000-000000000501');
    RAISE EXCEPTION 'accettata una revisione superata';
  EXCEPTION WHEN SQLSTATE 'MY409' THEN NULL;
  END;
  r := public.myllo_transition_quote('t005-q1', 'accept', '00000000-0000-4000-8000-000000000502', NULL, '00000000-0000-4000-8000-0000000005e1');
  ASSERT r ->> 'status' = 'accepted' AND NOT (r ->> 'replayed')::boolean, r::text;
  -- Replay dello stesso evento e doppio tocco: nessun errore, nessun evento in più.
  r := public.myllo_transition_quote('t005-q1', 'accept', NULL, NULL, '00000000-0000-4000-8000-0000000005e1');
  ASSERT (r ->> 'replayed')::boolean, 'replay evento';
  r := public.myllo_transition_quote('t005-q1', 'accept');
  ASSERT (r ->> 'replayed')::boolean, 'doppio tocco';
  ASSERT (SELECT count(*) FROM public.quote_events WHERE quote_id = 't005-q1' AND kind = 'accepted') = 1, 'un solo evento';
  -- accepted → rejected non ammesso; bozza → accettato non ammesso.
  BEGIN
    PERFORM public.myllo_transition_quote('t005-q1', 'reject');
    RAISE EXCEPTION 'accepted -> rejected';
  EXCEPTION WHEN SQLSTATE 'MY409' THEN NULL;
  END;
  BEGIN
    PERFORM public.myllo_transition_quote('t005-q3', 'accept');
    RAISE EXCEPTION 'draft -> accepted';
  EXCEPTION WHEN SQLSTATE 'MY409' THEN NULL;
  END;
  -- Motivo solo per il rifiuto e solo fra le scelte rapide.
  BEGIN
    PERFORM public.myllo_transition_quote('t005-q1', 'accept', NULL, 'price');
    RAISE EXCEPTION 'motivo su accettazione';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  -- Nuova revisione dopo l'accettazione: riapertura implicita in «Inviato».
  r := public.myllo_record_revision('00000000-0000-4000-8000-000000000503', 't005-q1', 'email', '1', '{"id":"t005-q1"}', '{}', 'x');
  ASSERT r ->> 'status' = 'sent' AND (r ->> 'revision_no')::int = 3, r::text;
  r := public.myllo_transition_quote('t005-q1', 'reject', NULL, 'timing');
  ASSERT r ->> 'status' = 'rejected' AND r ->> 'reject_reason' = 'timing', r::text;
  -- Archiviazione: attributo, non stato.
  r := public.myllo_transition_quote('t005-q1', 'archive');
  ASSERT r ->> 'status' = 'rejected' AND r ->> 'archived_at' IS NOT NULL, r::text;
  r := public.myllo_transition_quote('t005-q1', 'unarchive');
  ASSERT r ->> 'archived_at' IS NULL, r::text;
  -- Matrice completa contro la funzione (la stessa tabella è confrontata con quoteLifecycle.ts).
  ASSERT (SELECT count(*) FROM unnest(ARRAY['draft','sent','accepted','rejected']) f, unnest(ARRAY['draft','sent','accepted','rejected']) t
           WHERE public.myllo_quote_transition_allowed(f, t)) = 6, 'matrice';
END $$;
RESET ROLE;
DO $$
BEGIN
  ASSERT (SELECT revision FROM public.quotes WHERE id = 't005-q1') = current_setting('t005.rev')::bigint, 'transizioni hanno toccato quotes';
END $$;

-- 6. Accettazione dal link mentre il dispositivo ha modifiche in coda (R-06): nessun conflitto.
--    Il dispositivo ha letto revision N; il cliente accetta (attore 'client'); la scrittura condizionata passa.
SELECT public.myllo_record_revision('00000000-0000-4000-8000-000000000504', 't005-q3', 'link', '3', '{"id":"t005-q3","type":"GENERICO"}', '{}', 'x');
SELECT set_config('t005.rev', revision::text, false) FROM public.quotes WHERE id = 't005-q3';
SELECT public.myllo_apply_transition('t005-q3', 'accept', 'client', '00000000-0000-4000-8000-000000000504');
SET ROLE authenticated;
DO $$
DECLARE n int;
BEGIN
  UPDATE public.quotes SET quote_data = quote_data || '{"subject":"Modifica in coda"}'
   WHERE id = 't005-q3' AND revision = current_setting('t005.rev')::bigint;
  GET DIAGNOSTICS n = ROW_COUNT;
  ASSERT n = 1, 'la modifica in coda è andata in conflitto';
  ASSERT (SELECT status_by FROM public.quote_status WHERE quote_id = 't005-q3') = 'client', 'attore cliente';
END $$;
RESET ROLE;

-- 7. Immutabilità anche per il proprietario delle tabelle.
DO $$
BEGIN
  BEGIN
    UPDATE public.quote_revisions SET printed_ref = 'x' WHERE quote_id = 't005-q1';
    RAISE EXCEPTION 'revisione modificata';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    DELETE FROM public.quote_revisions WHERE quote_id = 't005-q1';
    RAISE EXCEPTION 'revisione cancellata da sola';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    DELETE FROM public.quote_events WHERE quote_id = 't005-q1';
    RAISE EXCEPTION 'evento cancellato da solo';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

-- 8. Purge compatibile (R-03): RPC, DELETE diretto delle build attuali/vecchie, cascata cliente, cestino scaduto.
SET ROLE authenticated;
SET app.uid = 't005-um';
DO $$
BEGIN
  BEGIN
    PERFORM public.myllo_purge_quote('t005-q1', true);
    RAISE EXCEPTION 'il Collaboratore elimina definitivamente';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
SET app.uid = 't005-ua';
DO $$
BEGIN
  BEGIN
    PERFORM public.myllo_purge_quote('t005-q1');
    RAISE EXCEPTION 'purge di un preventivo non nel cestino';
  EXCEPTION WHEN SQLSTATE 'MY409' THEN NULL;
  END;
  UPDATE public.quotes SET deleted_at = now() WHERE id = 't005-q1';
  ASSERT public.myllo_purge_quote('t005-q1'), 'purge';
  ASSERT NOT public.myllo_purge_quote('t005-q1'), 'purge idempotente';
  ASSERT NOT EXISTS (SELECT 1 FROM public.quotes WHERE id = 't005-q1'), 'preventivo rimasto';
END $$;
RESET ROLE;
DO $$
BEGIN
  ASSERT (SELECT count(*) FROM public.quote_revisions WHERE quote_id = 't005-q1') = 0, 'revisioni orfane';
  ASSERT (SELECT count(*) FROM public.quote_events WHERE quote_id = 't005-q1') = 0, 'eventi orfani';
  ASSERT (SELECT count(*) FROM public.quote_status WHERE quote_id = 't005-q1') = 0, 'stato orfano';
END $$;
-- DELETE diretto (db.ts purgeRow, build 0.0.3) su un preventivo con revisioni.
SELECT public.myllo_record_revision('00000000-0000-4000-8000-000000000505', 't005-q2', 'manual', '2', '{"id":"t005-q2","schemaVersion":2}', '{}', 'x')
  WHERE set_config('app.uid', 't005-ua', false) IS NOT NULL;
SET ROLE authenticated;
DO $$
DECLARE n int;
BEGIN
  UPDATE public.quotes SET deleted_at = now() WHERE id = 't005-q2';
  DELETE FROM public.quotes WHERE id = 't005-q2' AND deleted_at IS NOT NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  ASSERT n = 1, 'DELETE diretto bloccato dalle revisioni';
END $$;
RESET ROLE;
-- Cascata cliente → preventivi → revisioni (DELETE diretto del cliente).
INSERT INTO public.quotes (id, client_id, user_id, workspace_id, quote_data) VALUES ('t005-q5', 't005-ca', 't005-ua', 't005-wa', '{"id":"t005-q5"}');
SELECT public.myllo_record_revision('00000000-0000-4000-8000-000000000506', 't005-q5', 'pdf', '5', '{"id":"t005-q5"}', '{}', 'x');
SET ROLE authenticated;
DO $$
DECLARE n int;
BEGIN
  DELETE FROM public.clients WHERE id = 't005-ca';
  GET DIAGNOSTICS n = ROW_COUNT;
  ASSERT n = 1, 'cascata cliente bloccata';
END $$;
RESET ROLE;
DO $$
BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM public.quote_revisions WHERE workspace_id = 't005-wa'), 'revisioni dopo la cascata';
  ASSERT NOT EXISTS (SELECT 1 FROM public.quote_status WHERE workspace_id = 't005-wa'), 'stato dopo la cascata';
END $$;
-- Cestino scaduto (oltre 30 giorni) con revisioni, tramite RPC; la data del cestino la mette il server,
-- quindi qui la si retrodata a trigger spenti (solo in questa transazione annullata).
SET app.uid = 't005-ub';
INSERT INTO public.quotes (id, client_id, user_id, workspace_id, quote_data) VALUES ('t005-qb2', 't005-cb', 't005-ub', 't005-wb', '{"id":"t005-qb2"}');
SELECT public.myllo_record_revision('00000000-0000-4000-8000-000000000507', 't005-qb', 'pdf', '1', '{"id":"t005-qb"}', '{}', 'x');
ALTER TABLE public.quotes DISABLE TRIGGER myllo_quotes_trash_stamp;
UPDATE public.quotes SET deleted_at = now() - interval '31 days' WHERE id = 't005-qb';
UPDATE public.quotes SET deleted_at = now() - interval '29 days' WHERE id = 't005-qb2';
ALTER TABLE public.quotes ENABLE TRIGGER myllo_quotes_trash_stamp;
SET ROLE authenticated;
DO $$
BEGIN
  ASSERT public.myllo_purge_expired_trash() = 1, 'cestino scaduto';
  ASSERT NOT EXISTS (SELECT 1 FROM public.quotes WHERE id = 't005-qb'), 'scaduto rimasto';
  ASSERT EXISTS (SELECT 1 FROM public.quotes WHERE id = 't005-qb2'), 'eliminato prima dei 30 giorni';
END $$;
RESET ROLE;

-- 9. Guardia anti-downgrade (R-10).
SET app.uid = 't005-ub';
UPDATE public.quotes SET quote_data = '{"id":"t005-qb2","schemaVersion":2}', deleted_at = NULL WHERE id = 't005-qb2';
SET ROLE authenticated;
DO $$
BEGIN
  BEGIN
    UPDATE public.quotes SET quote_data = '{"id":"t005-qb2","schemaVersion":1}' WHERE id = 't005-qb2';
    RAISE EXCEPTION 'downgrade v2 -> v1 accettato';
  EXCEPTION WHEN SQLSTATE 'MY426' THEN
    ASSERT SQLERRM = 'MYLLO_SCHEMA_DOWNGRADE', SQLERRM;
  END;
  BEGIN
    UPDATE public.quotes SET quote_data = '{"id":"t005-qb2"}' WHERE id = 't005-qb2';
    RAISE EXCEPTION 'downgrade v2 -> senza versione accettato';
  EXCEPTION WHEN SQLSTATE 'MY426' THEN NULL;
  END;
  UPDATE public.quotes SET quote_data = '{"id":"t005-qb2","schemaVersion":2,"subject":"ok"}' WHERE id = 't005-qb2';
  UPDATE public.quotes SET quote_data = '{"id":"t005-qb2","schemaVersion":3}' WHERE id = 't005-qb2';
  ASSERT (SELECT quote_data ->> 'schemaVersion' FROM public.quotes WHERE id = 't005-qb2') = '3', 'upgrade';
  -- Gli aggiornamenti senza quote_data (cestino) non sono toccati.
  UPDATE public.quotes SET deleted_at = now() WHERE id = 't005-qb2';
END $$;
RESET ROLE;

-- 10. «Scaduto» in ora italiana, ai cambi d'ora del 2026 (29 marzo e 25 ottobre).
DO $$
BEGIN
  ASSERT NOT public.myllo_quote_is_expired('sent', '2026-03-28', '2026-03-28 22:59:59+00'), 'marzo, ultimo secondo (CET)';
  ASSERT public.myllo_quote_is_expired('sent', '2026-03-28', '2026-03-28 23:00:00+00'), 'marzo, mezzanotte italiana';
  ASSERT NOT public.myllo_quote_is_expired('sent', '2026-03-29', '2026-03-29 21:59:59+00'), 'giorno del cambio, ultimo secondo (CEST)';
  ASSERT public.myllo_quote_is_expired('sent', '2026-03-29', '2026-03-29 22:00:00+00'), 'giorno del cambio, mezzanotte';
  ASSERT NOT public.myllo_quote_is_expired('sent', '2026-10-25', '2026-10-25 22:59:59+00'), 'ottobre, ultimo secondo (CET)';
  ASSERT public.myllo_quote_is_expired('sent', '2026-10-25', '2026-10-25 23:00:00+00'), 'ottobre, mezzanotte';
  ASSERT NOT public.myllo_quote_is_expired('sent', '2026-10-24', '2026-10-24 21:59:59+00'), 'vigilia, ultimo secondo (CEST)';
  ASSERT public.myllo_quote_is_expired('sent', '2026-10-24', '2026-10-24 22:00:00+00'), 'vigilia, mezzanotte';
  ASSERT NOT public.myllo_quote_is_expired('accepted', '2020-01-01', now()), 'solo inviato scade';
  ASSERT NOT public.myllo_quote_is_expired('sent', NULL, now()), 'senza validità';
END $$;
RESET app.uid;
