-- P4-A revisione di sicurezza 0.0.4: area cliente contro un attaccante anonimo (docs/SECURITY-REVIEW-004.md).
-- Risposte uniformi per token sconosciuti, malformati, revocati, scaduti, nel cestino (nessun oracolo);
-- revisione superata senza contenuto; limite persistente uguale per token validi e inventati.
-- Eseguito da neondb_owner in una transazione annullata. Solo id sintetici t4p-*.
GRANT myllo_public TO neondb_owner WITH INHERIT FALSE, SET TRUE;
CREATE TEMP TABLE t4p_ids (k text PRIMARY KEY, v text);
GRANT ALL ON t4p_ids TO authenticated, myllo_public;

INSERT INTO public.workspaces (id, name, created_by) VALUES ('t4p-w', 'Impresa P', 't4p-A');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES ('t4p-w', 't4p-A', 'owner');
INSERT INTO public.clients (id, user_id, workspace_id, name) VALUES ('t4p-c', 't4p-A', 't4p-w', 'Cliente P');
INSERT INTO public.quotes (id, client_id, user_id, workspace_id, quote_data) VALUES
  ('t4p-q1', 't4p-c', 't4p-A', 't4p-w', '{"type":"GENERICA"}'), ('t4p-q2', 't4p-c', 't4p-A', 't4p-w', '{"type":"GENERICA"}'),
  ('t4p-q3', 't4p-c', 't4p-A', 't4p-w', '{"type":"GENERICA"}'), ('t4p-q4', 't4p-c', 't4p-A', 't4p-w', '{"type":"GENERICA"}');

INSERT INTO public.workspace_agreements (workspace_id, version, text_sha256, accepted_by, controller)
  VALUES ('t4p-w', 'test', repeat('a', 64), 't4p-A', '{"name":"Ditta"}');
SET ROLE authenticated;
SELECT set_config('app.uid', 't4p-A', false);
DO $$
DECLARE q text; i int := 0; r jsonb;
BEGIN
  -- Un link per ciascun caso: valido, revocato, scaduto, preventivo nel cestino, superato.
  FOREACH q IN ARRAY ARRAY['t4p-q1', 't4p-q2', 't4p-q3', 't4p-q4'] LOOP
    i := i + 1;
    PERFORM public.myllo_record_revision(('00000000-0000-4000-8000-00000000050' || i)::uuid, q, 'link', '1',
      ('{"type":"GENERICA","clientKind":"consumer","subject":"<img src=x onerror=alert(1)>"}')::jsonb, '{"gross":100}', 'myllo-pdf-1',
      p_company_snapshot => '{"name":"Ditta","address":"Via Roma 1","vat":"01234567890","email":"info@ditta.example"}');
    r := public.myllo_create_share(('00000000-0000-4000-8000-00000000050' || i)::uuid);
    INSERT INTO t4p_ids VALUES (q, r ->> 'token'), (q || ':share', r ->> 'id');
  END LOOP;
  PERFORM public.myllo_revoke_share((SELECT v FROM t4p_ids WHERE k = 't4p-q2:share')::uuid);
  UPDATE public.quotes SET deleted_at = now() WHERE id = 't4p-q4';
  -- Una seconda revisione rende superato il primo link di q1: lo si conserva a parte.
  INSERT INTO t4p_ids VALUES ('superseded', (SELECT v FROM t4p_ids WHERE k = 't4p-q1'));
  PERFORM public.myllo_record_revision('00000000-0000-4000-8000-000000000509', 't4p-q1', 'link', '1', '{"type":"GENERICA","clientKind":"business"}', '{"gross":100}', 'myllo-pdf-1',
    p_company_snapshot => '{"name":"Ditta","address":"Via Roma 1","vat":"01234567890","email":"info@ditta.example"}');
  r := public.myllo_create_share('00000000-0000-4000-8000-000000000509');
  UPDATE t4p_ids SET v = r ->> 'token' WHERE k = 't4p-q1';
END $$;
RESET ROLE;
UPDATE public.quote_shares SET expires_at = now() - interval '1 second' WHERE id = (SELECT v FROM t4p_ids WHERE k = 't4p-q3:share')::uuid;

SET ROLE myllo_public;
DO $$
DECLARE
  nf jsonb := '{"status":"not_found"}'::jsonb;
  tok text;
  ok_payload jsonb;
BEGIN
  ok_payload := myllo_public_api.get_quote((SELECT v FROM t4p_ids WHERE k = 't4p-q1'));
  ASSERT ok_payload ->> 'status' = 'ok', ok_payload::text;
  -- Il testo dell'utente arriva com'è (lo rende innocuo la pagina con textContent: tests/security-004).
  -- Revocato, scaduto, cestino, sconosciuto ben formato, malformati, iniezioni: risposta IDENTICA.
  FOREACH tok IN ARRAY ARRAY[
    (SELECT v FROM t4p_ids WHERE k = 't4p-q2'), (SELECT v FROM t4p_ids WHERE k = 't4p-q3'), (SELECT v FROM t4p_ids WHERE k = 't4p-q4'),
    repeat('A', 43), repeat('A', 42), repeat('A', 44), '', NULL, $x$' OR 1=1 --$x$, repeat('%', 43),
    upper((SELECT v FROM t4p_ids WHERE k = 't4p-q1')), (SELECT v FROM t4p_ids WHERE k = 't4p-q1') || ' '
  ] LOOP
    ASSERT myllo_public_api.get_quote(tok) = nf, 'get_quote non uniforme per ' || coalesce(tok, 'NULL');
    ASSERT myllo_public_api.mark_opened(tok) = nf, 'mark_opened non uniforme per ' || coalesce(tok, 'NULL');
    ASSERT myllo_public_api.respond(tok, 'accept', 'Mario Rossi', NULL, NULL, true, 'v1') = nf, 'respond non uniforme per ' || coalesce(tok, 'NULL');
  END LOOP;
  -- Superato: solo lo stato, nessun contenuto della vecchia revisione e nessuna accettazione.
  ASSERT myllo_public_api.get_quote((SELECT v FROM t4p_ids WHERE k = 'superseded')) = '{"status":"superseded"}'::jsonb, 'superato';
  ASSERT myllo_public_api.respond((SELECT v FROM t4p_ids WHERE k = 'superseded'), 'accept', 'Mario Rossi', NULL, NULL, true, 'v1')
         = '{"status":"superseded"}'::jsonb, 'accettazione del superato';
END $$;
RESET ROLE;
DO $$
BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM public.quote_responses WHERE workspace_id = 't4p-w'), 'risposte registrate da token non validi';
  ASSERT NOT EXISTS (SELECT 1 FROM public.quote_shares WHERE workspace_id = 't4p-w' AND open_count > 0), 'aperture contate da token non validi';
  ASSERT NOT EXISTS (SELECT 1 FROM public.quote_status WHERE workspace_id = 't4p-w' AND status <> 'sent'), 'stato cambiato';
END $$;

-- Limite persistente per IP: superato, il token valido e quello inventato ricevono la stessa risposta
-- (nessun modo di distinguere un link vero mentre si è limitati).
SET ROLE myllo_public;
DO $$
DECLARE ip text := repeat('f', 64); i int;
BEGIN
  FOR i IN 1..120 LOOP PERFORM myllo_public_api.get_quote(repeat('B', 43), ip); END LOOP;
  ASSERT myllo_public_api.get_quote((SELECT v FROM t4p_ids WHERE k = 't4p-q1'), ip) = '{"status":"rate_limited"}'::jsonb, 'limite: token valido';
  ASSERT myllo_public_api.get_quote(repeat('C', 43), ip) = '{"status":"rate_limited"}'::jsonb, 'limite: token inventato';
  -- Un altro IP non è toccato.
  ASSERT myllo_public_api.get_quote((SELECT v FROM t4p_ids WHERE k = 't4p-q1'), repeat('e', 64)) ->> 'status' = 'ok', 'altro IP';
END $$;
RESET ROLE;
DO $$
BEGIN
  -- Le chiavi del limite non contengono né il token né l'IP in chiaro.
  ASSERT NOT EXISTS (SELECT 1 FROM public.public_throttle t, t4p_ids x WHERE x.v IS NOT NULL AND length(x.v) = 43 AND t.key LIKE '%' || x.v || '%'),
    'token in chiaro nel limite';
END $$;
