-- 0008 (#57, ADR 0013 §6–§8): area cliente. Eseguito da neondb_owner in una transazione annullata dal runner.
-- Solo id sintetici t008-*. In una transazione now() è fisso: «60 secondi dopo» e «scaduto» si simulano
-- spostando created_at / expires_at.
GRANT myllo_public TO neondb_owner WITH INHERIT FALSE, SET TRUE;

-- Impresa A: Titolare ua, Collaboratore um. Impresa B: Titolare ub.
SET app.uid = 't008-ua';
INSERT INTO public.workspaces (id, name, created_by) VALUES ('t008-wa', 'Impresa A', 't008-ua'), ('t008-wb', 'Impresa B', 't008-ub');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  ('t008-wa', 't008-ua', 'owner'), ('t008-wa', 't008-um', 'member'), ('t008-wb', 't008-ub', 'owner');
INSERT INTO public.clients (id, user_id, workspace_id, name) VALUES ('t008-ca', 't008-ua', 't008-wa', 'Mario Rossi');
INSERT INTO public.quotes (id, client_id, user_id, workspace_id, quote_data) VALUES
  ('t008-q1', 't008-ca', 't008-ua', 't008-wa', '{"id":"t008-q1","type":"INTERNI"}');
INSERT INTO public.company_settings (user_id, workspace_id, settings) VALUES
  ('t008-ua', 't008-wa', '{"name":"Ditta Colori","logo":{"dataUrl":"data:image/png;base64,iVBORw0KGgo=","mime":"image/png","width":10,"height":10}}')
  ON CONFLICT (user_id) DO UPDATE SET settings = EXCLUDED.settings;
RESET app.uid;

-- Il Collaboratore registra la revisione 1 (snapshot con dati che NON devono arrivare al cliente).
-- Condizione dei link dalla 0013.
INSERT INTO public.workspace_agreements (workspace_id, version, text_sha256, accepted_by, controller)
  VALUES ('t008-wa', 'test', repeat('a', 64), 't008-ua', '{"name":"Ditta"}');
SET ROLE authenticated;
SET app.uid = 't008-um';
DO $$
DECLARE r jsonb;
BEGIN
  r := public.myllo_record_revision(
    p_revision_id => '00000000-0000-4000-8000-000000000801', p_quote_id => 't008-q1', p_channel => 'link', p_printed_ref => '7',
    p_quote_snapshot => '{"id":"t008-q1","type":"INTERNI","clientKind":"consumer","date":"2026-12-01","subject":"Tinteggiatura soggiorno","discount":0,"totalCost":500,
      "notes":"Nota stampata","workSite":{"address":"Via Segreta 9","city":"Torino"},
      "rooms":[{"id":"r1","name":"Soggiorno","internalNotes":"cliente difficile, margine alto","clientNotes":"Nota non confermata",
        "referencePhotos":[{"id":"p1","name":"foto.jpg"}],"extras":[{"id":"e1","name":"Rasatura","price":100,"type":"fixed","quantity":1}],
        "roomTotalCost":500},
        {"id":"r2","name":"Bagno","clientNotes":"Nota confermata","clientNotesReviewed":true,"extras":[]}],
      "renderingPhotos":[{"id":"x","sha256":"abc","description":"Vista privata"}],"customModules":[{"id":"m","title":"Lavori","content":"<p>Testo</p>","templateId":"t"}]}',
    p_totals => '{"subtotal":50000,"discount":0,"net":50000,"vat":11000,"gross":61000}', p_renderer => 'myllo-pdf-1',
    p_client_snapshot => '{"name":"Mario Rossi","email":"mario.privato@example.com","phone":"+39 333 0000000","address":"Via Privata 1","taxId":"RSSMRA00A00A000A"}',
    p_company_snapshot => '{"name":"Ditta Colori","address":"Via Roma 1","vat":"01234567890","phone":"+39 011 111111","email":"info@ditta.example","disclaimer":"Condizioni","logo":{"mime":"image/png"},"savedModules":[]}',
    p_valid_until => (now() AT TIME ZONE 'Europe/Rome')::date + 10);
  ASSERT (r ->> 'revision_no')::int = 1, r::text;
END $$;

-- 1. Privilegi: nessun ruolo del Data API raggiunge lo schema pubblico o le sue funzioni.
RESET ROLE;
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['myllo_public_api.get_quote(text,text)', 'myllo_public_api.mark_opened(text,text)',
                           'myllo_public_api.respond(text,text,text,text,text,boolean,text,text)'] LOOP
    ASSERT NOT has_function_privilege('authenticated', f, 'EXECUTE'), 'authenticated esegue ' || f;
    ASSERT NOT has_function_privilege('anonymous', f, 'EXECUTE'), 'anonymous esegue ' || f;
    ASSERT has_function_privilege('myllo_public', f, 'EXECUTE'), 'myllo_public non esegue ' || f;
    ASSERT (SELECT prosecdef AND proconfig @> ARRAY['search_path=pg_catalog, public'] FROM pg_proc WHERE oid = f::regprocedure), 'definer + search_path ' || f;
  END LOOP;
  ASSERT NOT has_schema_privilege('authenticated', 'myllo_public_api', 'USAGE'), 'authenticated usa lo schema pubblico';
  ASSERT NOT has_schema_privilege('anonymous', 'myllo_public_api', 'USAGE'), 'anonymous usa lo schema pubblico';
  ASSERT NOT has_schema_privilege('anonymous', 'public', 'USAGE'), 'anonymous usa ancora public (SPIKE §4.2)';
  ASSERT NOT has_schema_privilege('myllo_public', 'public', 'USAGE'), 'myllo_public usa public';
  ASSERT has_schema_privilege('authenticated', 'public', 'USAGE'), 'authenticated ha perso public';
  ASSERT has_schema_privilege('myllo_maintenance', 'public', 'USAGE'), 'myllo_maintenance ha perso public';
  ASSERT NOT EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.roleid WHERE r.rolname = 'myllo_public'
                       AND m.member <> 'neondb_owner'::regrole), 'myllo_public concesso a un altro ruolo (authenticator?)';
  -- Le utilità interne non le esegue nessuno.
  ASSERT NOT has_function_privilege('myllo_public', 'myllo_public_api.hit(text,integer,integer)', 'EXECUTE'), 'hit esposta';
  ASSERT NOT has_function_privilege('authenticated', 'public.myllo_public_maintenance()', 'EXECUTE'), 'manutenzione esposta';
  ASSERT has_function_privilege('authenticated', 'public.myllo_create_share(uuid,uuid,text,timestamptz)', 'EXECUTE'), 'create_share';
END $$;

SET ROLE authenticated;
SET app.uid = 't008-um';
DO $$
BEGIN
  BEGIN
    PERFORM myllo_public_api.get_quote('x');
    RAISE EXCEPTION 'authenticated esegue get_quote';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.myllo_public_maintenance();
    RAISE EXCEPTION 'authenticated esegue la manutenzione';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

-- 2. Creazione del link: token restituito una volta, nel DB solo l'hash; l'impresa B non può.
DO $$
DECLARE r jsonb;
BEGIN
  r := public.myllo_create_share('00000000-0000-4000-8000-000000000801');
  ASSERT (r ->> 'token') ~ '^[A-Za-z0-9_-]{43}$', 'token: ' || r::text;
  ASSERT (r ->> 'expires_at')::timestamptz = ((((now() AT TIME ZONE 'Europe/Rome')::date + 11)::timestamp) AT TIME ZONE 'Europe/Rome'), 'scadenza = fine validità';
  PERFORM set_config('t008.token', r ->> 'token', false);
  PERFORM set_config('t008.share', r ->> 'id', false);
  -- Le colonne segrete non si leggono.
  BEGIN
    PERFORM token_hash FROM public.quote_shares;
    RAISE EXCEPTION 'token_hash leggibile';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  ASSERT (SELECT count(*) FROM public.quote_shares WHERE id = (r ->> 'id')::uuid) = 1, 'il membro vede il link';
  -- Token generato dal dispositivo (offline): il server riceve solo l'hash; idempotente per id.
  r := public.myllo_create_share('00000000-0000-4000-8000-000000000801', '00000000-0000-4000-8000-000000000881',
         encode(sha256(convert_to('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', 'UTF8')), 'hex'));
  ASSERT r ->> 'token' IS NULL AND NOT (r ->> 'replayed')::boolean, 'hash dal dispositivo: ' || r::text;
  r := public.myllo_create_share('00000000-0000-4000-8000-000000000801', '00000000-0000-4000-8000-000000000881',
         encode(sha256(convert_to('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', 'UTF8')), 'hex'));
  ASSERT (r ->> 'replayed')::boolean, 'replay idempotente';
  BEGIN
    PERFORM public.myllo_create_share('00000000-0000-4000-8000-000000000801', '00000000-0000-4000-8000-000000000881', repeat('0', 64));
    RAISE EXCEPTION 'stesso id, hash diverso';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
END $$;
SET app.uid = 't008-ub';
DO $$
BEGIN
  BEGIN
    PERFORM public.myllo_create_share('00000000-0000-4000-8000-000000000801');
    RAISE EXCEPTION 'B crea un link per A';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.myllo_revoke_share(current_setting('t008.share')::uuid);
    RAISE EXCEPTION 'B revoca un link di A';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  ASSERT (SELECT count(*) FROM public.quote_shares WHERE quote_id = 't008-q1') = 0, 'B vede i link di A';
  ASSERT public.myllo_quote_client_activity('t008-q1') = '{"shares":[],"responses":[]}'::jsonb, 'attività visibile a B';
END $$;
SET app.uid = '';
DO $$
BEGIN
  BEGIN
    PERFORM public.myllo_create_share('00000000-0000-4000-8000-000000000801');
    RAISE EXCEPTION 'senza utente';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

-- 3. myllo_public: esegue le funzioni, non legge nessuna tabella.
RESET ROLE;
SET ROLE myllo_public;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['quotes', 'clients', 'quote_shares', 'quote_responses', 'quote_revisions', 'public_throttle', 'company_settings'] LOOP
    BEGIN
      EXECUTE format('SELECT 1 FROM public.%I LIMIT 1', t);
      RAISE EXCEPTION 'myllo_public legge %', t;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END LOOP;
  BEGIN
    PERFORM public.myllo_record_revision('00000000-0000-4000-8000-000000000899', 't008-q1', 'link', '7', '{}', '{}', 'x');
    RAISE EXCEPTION 'myllo_public esegue le RPC di public';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

-- 4. Payload: solo ciò che il PDF stampa; del cliente solo il nome.
DO $$
DECLARE p jsonb := myllo_public_api.get_quote(current_setting('t008.token'), repeat('a', 64));
        txt text;
BEGIN
  txt := p::text;
  ASSERT p ->> 'status' = 'ok', txt;
  ASSERT p #>> '{client,name}' = 'Mario Rossi' AND (SELECT count(*) FROM jsonb_object_keys(p -> 'client')) = 1, 'cliente: solo il nome';
  ASSERT txt NOT LIKE '%mario.privato%' AND txt NOT LIKE '%333 0000000%' AND txt NOT LIKE '%Via Privata%' AND txt NOT LIKE '%RSSMRA%', 'PII del cliente';
  ASSERT txt NOT LIKE '%Via Segreta%' AND txt NOT LIKE '%margine alto%' AND txt NOT LIKE '%Nota non confermata%'
     AND txt NOT LIKE '%foto.jpg%' AND txt NOT LIKE '%Vista privata%' AND txt NOT LIKE '%t008-q1%' AND txt NOT LIKE '%t008-wa%'
     AND txt NOT LIKE '%templateId%' AND txt NOT LIKE '%savedModules%' AND txt NOT LIKE '%t008-um%', 'campi interni nel payload: ' || txt;
  ASSERT txt LIKE '%Nota confermata%' AND p #>> '{quote,notes}' = 'Nota stampata' AND p #>> '{quote,subject}' = 'Tinteggiatura soggiorno', 'contenuto stampato';
  ASSERT p #>> '{quote,rooms,0,extras,0,name}' = 'Rasatura', 'voci';
  ASSERT p #>> '{company,name}' = 'Ditta Colori' AND p #>> '{company,logo}' LIKE 'data:image/png;base64,%', 'impresa e logo';
  ASSERT (p #>> '{totals,gross}')::int = 61000 AND (p #>> '{revision,no}')::int = 1 AND p #>> '{revision,printedRef}' = '7', 'totali e revisione';
  ASSERT p #>> '{state,status}' = 'sent' AND p -> 'response' = 'null'::jsonb, 'stato';
  -- Il GET non segna l'apertura.
  ASSERT myllo_public_api.get_quote('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA') ->> 'status' = 'ok', 'token del dispositivo';
END $$;
RESET ROLE;
DO $$
BEGIN
  ASSERT (SELECT first_opened_at IS NULL AND open_count = 0 FROM public.quote_shares WHERE id = current_setting('t008.share')::uuid), 'GET conta come apertura';
END $$;

-- 5. «Aperto il»: entro 60 secondi dalla creazione non conta; dopo sì.
SET ROLE myllo_public;
DO $$
BEGIN
  ASSERT (myllo_public_api.mark_opened(current_setting('t008.token')) ->> 'counted')::boolean = false, 'apertura entro 60 s contata';
END $$;
RESET ROLE;
UPDATE public.quote_shares SET created_at = now() - interval '2 minutes' WHERE id = current_setting('t008.share')::uuid;
SET ROLE myllo_public;
DO $$
BEGIN
  ASSERT (myllo_public_api.mark_opened(current_setting('t008.token')) ->> 'counted')::boolean, 'apertura dopo 60 s non contata';
  ASSERT myllo_public_api.mark_opened('nonvalido') ->> 'status' = 'not_found', 'token malformato';
END $$;
RESET ROLE;
DO $$
BEGIN
  ASSERT (SELECT first_opened_at IS NOT NULL AND open_count = 1 FROM public.quote_shares WHERE id = current_setting('t008.share')::uuid), 'aperto il';
END $$;

-- 6. Risposte: validazione, accettazione idempotente, rifiuto dopo l'accettazione.
SET ROLE myllo_public;
DO $$
DECLARE r jsonb;
        tok text := current_setting('t008.token');
BEGIN
  ASSERT myllo_public_api.respond(tok, 'accept', NULL, NULL, NULL, true, 'acc-1') ->> 'status' = 'invalid', 'accetta senza nome';
  ASSERT myllo_public_api.respond(tok, 'accept', 'Mario Rossi', NULL, NULL, false, 'acc-1') ->> 'status' = 'invalid', 'accetta senza condizioni';
  ASSERT myllo_public_api.respond(tok, 'accept', 'Mario Rossi', NULL, NULL, true, NULL) ->> 'status' = 'invalid', 'accetta senza versione';
  ASSERT myllo_public_api.respond(tok, 'reject', NULL, NULL, 'boh') ->> 'status' = 'invalid', 'motivo non ammesso';
  ASSERT myllo_public_api.respond(tok, 'other') ->> 'status' = 'invalid', 'tipo non ammesso';
  ASSERT myllo_public_api.respond(tok, 'question', NULL, repeat('x', 2001)) ->> 'status' = 'invalid', 'messaggio troppo lungo';
  r := myllo_public_api.respond(tok, 'question', NULL, 'Si può iniziare a febbraio?');
  ASSERT r ->> 'status' = 'ok' AND r ->> 'kind' = 'question', r::text;
  r := myllo_public_api.respond(tok, 'accept', E'  Mario\nRossi ', NULL, NULL, true, 'acc-1', repeat('b', 64));
  ASSERT r ->> 'status' = 'ok' AND NOT (r ->> 'replayed')::boolean, r::text;
  r := myllo_public_api.respond(tok, 'accept', 'Mario Rossi', NULL, NULL, true, 'acc-1');
  ASSERT r ->> 'status' = 'ok' AND (r ->> 'replayed')::boolean, 'doppia accettazione: ' || r::text;
  r := myllo_public_api.respond(tok, 'reject', NULL, NULL, 'price');
  ASSERT r ->> 'status' = 'already_decided' AND r ->> 'kind' = 'accept', 'rifiuto dopo accettazione: ' || r::text;
  r := myllo_public_api.get_quote(tok);
  ASSERT r #>> '{state,status}' = 'accepted' AND r #>> '{response,kind}' = 'accept', 'stato dopo accettazione: ' || r::text;
  ASSERT r::text NOT LIKE '%Mario Rossi%' OR r #>> '{client,name}' = 'Mario Rossi', 'nome firmato rimandato';
END $$;
RESET ROLE;
DO $$
BEGIN
  ASSERT (SELECT status = 'accepted' AND status_by = 'client' FROM public.quote_status WHERE quote_id = 't008-q1'), 'quote_status accettato dal cliente';
  ASSERT (SELECT count(*) FROM public.quote_responses WHERE quote_id = 't008-q1' AND kind = 'accept') = 1, 'una sola accettazione';
  ASSERT (SELECT signer_name = 'Mario Rossi' AND terms_accepted AND consent_version = 'acc-1' AND ip_hmac = repeat('b', 64)
            FROM public.quote_responses WHERE quote_id = 't008-q1' AND kind = 'accept'), 'dati dell''accettazione';
  ASSERT (SELECT count(*) FROM public.quote_events WHERE quote_id = 't008-q1' AND kind = 'accepted' AND actor = 'client') = 1, 'evento';
  ASSERT (SELECT revision FROM public.quotes WHERE id = 't008-q1') = 1, 'la riga quotes non è toccata';
END $$;
SET ROLE authenticated;
SET app.uid = 't008-ua';
DO $$
DECLARE a jsonb := public.myllo_quote_client_activity('t008-q1');
BEGIN
  ASSERT jsonb_array_length(a -> 'responses') = 2 AND jsonb_array_length(a -> 'shares') = 2, a::text;
  ASSERT a::text NOT LIKE '%ip_hmac%' AND a::text NOT LIKE '%token%', 'segreti nell''attività';
  ASSERT (SELECT bool_or(x ->> 'first_opened_at' IS NOT NULL) FROM jsonb_array_elements(a -> 'shares') x), 'aperto il visibile';
END $$;

-- 7. Revisione superata: il vecchio link non mostra contenuto né accetta. Nuova revisione = rev. 2.
DO $$
BEGIN
  PERFORM public.myllo_record_revision('00000000-0000-4000-8000-000000000802', 't008-q1', 'link', '7', '{"id":"t008-q1","subject":"Nuovo","clientKind":"business"}',
    '{"net":40000}', 'myllo-pdf-1', p_company_snapshot => '{"name":"Ditta","address":"Via Roma 1","vat":"01234567890","email":"info@ditta.example"}');
END $$;
RESET ROLE;
SET ROLE myllo_public;
DO $$
DECLARE r jsonb;
BEGIN
  r := myllo_public_api.get_quote(current_setting('t008.token'));
  ASSERT r = '{"status":"superseded"}'::jsonb, 'superata: ' || r::text;
  ASSERT myllo_public_api.respond(current_setting('t008.token'), 'accept', 'Mario Rossi', NULL, NULL, true, 'acc-1') ->> 'status' = 'superseded', 'accetta la vecchia';
  ASSERT (myllo_public_api.mark_opened(current_setting('t008.token')) ->> 'counted')::boolean = false, 'apertura della vecchia contata';
END $$;
RESET ROLE;
SET ROLE authenticated;
SET app.uid = 't008-um';
DO $$
DECLARE r jsonb;
BEGIN
  BEGIN
    PERFORM public.myllo_create_share('00000000-0000-4000-8000-000000000801');
    RAISE EXCEPTION 'link per una revisione superata';
  EXCEPTION WHEN SQLSTATE 'MY409' THEN NULL;
  END;
  -- Revisione senza validità: 30 giorni; scadenza richiesta oltre 90 giorni → 90.
  r := public.myllo_create_share('00000000-0000-4000-8000-000000000802', NULL, NULL, now() + interval '2 years');
  ASSERT (r ->> 'expires_at')::timestamptz = now() + interval '90 days', 'massimo 90 giorni';
  PERFORM set_config('t008.token2', r ->> 'token', false);
  PERFORM set_config('t008.share2', r ->> 'id', false);
END $$;

-- 8. Revocato, scaduto, sconosciuto, nel cestino: stessa risposta.
RESET ROLE;
SET ROLE myllo_public;
DO $$
BEGIN
  ASSERT myllo_public_api.get_quote(current_setting('t008.token2')) ->> 'status' = 'ok', 'link nuovo';
  ASSERT myllo_public_api.get_quote(repeat('Z', 43)) = '{"status":"not_found"}'::jsonb, 'sconosciuto';
  ASSERT myllo_public_api.get_quote('') = '{"status":"not_found"}'::jsonb, 'vuoto';
  ASSERT myllo_public_api.get_quote(NULL) = '{"status":"not_found"}'::jsonb, 'null';
END $$;
RESET ROLE;
SET ROLE authenticated;
SET app.uid = 't008-um';
DO $$
DECLARE r jsonb;
BEGIN
  r := public.myllo_revoke_share(current_setting('t008.share2')::uuid);
  ASSERT r ->> 'revoked_at' IS NOT NULL, 'revoca';
  ASSERT public.myllo_revoke_share(current_setting('t008.share2')::uuid) ->> 'revoked_at' = r ->> 'revoked_at', 'revoca idempotente';
  r := public.myllo_create_share('00000000-0000-4000-8000-000000000802');
  PERFORM set_config('t008.token3', r ->> 'token', false);
  PERFORM set_config('t008.share3', r ->> 'id', false);
  r := public.myllo_create_share('00000000-0000-4000-8000-000000000802');
  PERFORM set_config('t008.token4', r ->> 'token', false);
END $$;
RESET ROLE;
UPDATE public.quote_shares SET expires_at = now() - interval '1 second' WHERE id = current_setting('t008.share3')::uuid;
SET ROLE myllo_public;
DO $$
BEGIN
  ASSERT myllo_public_api.get_quote(current_setting('t008.token2')) = '{"status":"not_found"}'::jsonb, 'revocato';
  ASSERT myllo_public_api.get_quote(current_setting('t008.token3')) = '{"status":"not_found"}'::jsonb, 'scaduto';
  ASSERT myllo_public_api.respond(current_setting('t008.token3'), 'question') = '{"status":"not_found"}'::jsonb, 'risposta su scaduto';
  ASSERT myllo_public_api.get_quote(current_setting('t008.token4')) ->> 'status' = 'ok', 'link valido';
END $$;
RESET ROLE;
UPDATE public.quotes SET deleted_at = now() WHERE id = 't008-q1';
SET ROLE myllo_public;
DO $$
BEGIN
  ASSERT myllo_public_api.get_quote(current_setting('t008.token4')) = '{"status":"not_found"}'::jsonb, 'nel cestino';
END $$;
RESET ROLE;
UPDATE public.quotes SET deleted_at = NULL WHERE id = 't008-q1';

-- 9. Limite di frequenza persistente: per IP e per token.
SET ROLE myllo_public;
DO $$
DECLARE i int;
        last jsonb;
BEGIN
  FOR i IN 1..121 LOOP
    last := myllo_public_api.get_quote(repeat('Y', 43), repeat('c', 64));
  END LOOP;
  ASSERT last = '{"status":"rate_limited"}'::jsonb, 'limite per IP: ' || last::text;
  FOR i IN 1..61 LOOP
    last := myllo_public_api.get_quote(current_setting('t008.token4'));
  END LOOP;
  ASSERT last = '{"status":"rate_limited"}'::jsonb, 'limite per token: ' || last::text;
  -- Un altro IP e un altro token non sono toccati.
  ASSERT myllo_public_api.get_quote(repeat('W', 43), repeat('d', 64)) ->> 'status' = 'not_found', 'altro IP e altro token';
END $$;
RESET ROLE;
DO $$
BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.public_throttle WHERE key LIKE 'i:view:%' AND hits >= 121), 'contatore persistente';
  ASSERT NOT EXISTS (SELECT 1 FROM public.public_throttle WHERE key LIKE '%' || repeat('c', 64) || '%'), 'HMAC intero nella chiave';
END $$;

-- 10. Manutenzione: contatori vecchi e HMAC oltre 90 giorni.
INSERT INTO public.public_throttle (key, window_start, hits) VALUES ('i:view:old', now() - interval '3 days', 5);
UPDATE public.quote_responses SET created_at = now() - interval '91 days' WHERE quote_id = 't008-q1' AND kind = 'accept';
GRANT myllo_maintenance TO neondb_owner WITH INHERIT FALSE, SET TRUE;
SET ROLE myllo_maintenance;
DO $$
DECLARE r jsonb := public.myllo_public_maintenance();
BEGIN
  ASSERT (r ->> 'throttle_deleted')::int >= 1 AND (r ->> 'ip_cleared')::int = 1, r::text;
END $$;
RESET ROLE;
DO $$
BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM public.public_throttle WHERE key = 'i:view:old'), 'contatore vecchio';
  ASSERT (SELECT ip_hmac IS NULL FROM public.quote_responses WHERE quote_id = 't008-q1' AND kind = 'accept'), 'HMAC dopo 90 giorni';
END $$;

-- 11. Anonimo del Data API: nessuna tabella né RPC.
SET ROLE anonymous;
DO $$
BEGIN
  BEGIN
    PERFORM 1 FROM public.quote_shares;
    RAISE EXCEPTION 'anonymous legge quote_shares';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM myllo_public_api.get_quote('x');
    RAISE EXCEPTION 'anonymous esegue get_quote';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;
SELECT set_config('app.uid', '', false);
