-- P4-A revisione di sicurezza 0.0.4 (docs/SECURITY-REVIEW-004.md): test ostili di isolamento fra imprese,
-- collaboratore rimosso, Collaboratore contro Titolare (ADR 0011 §5), ruolo anonimo, R-01, R-09.
-- Eseguito da neondb_owner in una transazione annullata. Solo id sintetici t4a-*.
--   Impresa A (t4a-wa): Titolare A, Collaboratore M, Collaboratore R (poi rimosso).
--   Impresa B (t4a-wb): Titolare B, l'attaccante.
GRANT myllo_public TO neondb_owner WITH INHERIT FALSE, SET TRUE;

-- «Negato o nessuna riga»: errore di permesso/RLS oppure 0 righe toccate.
CREATE FUNCTION pg_temp.no_effect(stmt text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE n bigint;
BEGIN
  BEGIN
    EXECUTE stmt;
    GET DIAGNOSTICS n = ROW_COUNT;
  EXCEPTION WHEN insufficient_privilege OR check_violation OR foreign_key_violation OR raise_exception THEN
    RETURN;
  END;
  IF n > 0 THEN
    RAISE EXCEPTION 'P4A: [%] ha toccato % righe (uid %)', stmt, n, current_setting('app.uid', true);
  END IF;
END $$;
-- Deve fallire con un errore di permesso (42501) o di riga inesistente/negata.
CREATE FUNCTION pg_temp.denied(stmt text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE stmt;
  EXCEPTION WHEN insufficient_privilege OR check_violation OR foreign_key_violation THEN
    RETURN;
  END;
  RAISE EXCEPTION 'P4A: [%] non è stato negato (uid %)', stmt, current_setting('app.uid', true);
END $$;
-- Righe visibili (0 se la lettura è negata).
CREATE FUNCTION pg_temp.visible(stmt text) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE n bigint;
BEGIN
  EXECUTE stmt INTO n;
  RETURN n;
EXCEPTION WHEN insufficient_privilege THEN
  RETURN 0;
END $$;
CREATE TEMP TABLE t4a_ids (k text PRIMARY KEY, v text);
GRANT ALL ON t4a_ids TO authenticated, myllo_public;

-- ---------------------------------------------------------------------------
-- Fixture (proprietario, nessun utente di sessione).
-- ---------------------------------------------------------------------------
UPDATE public.myllo_flags SET enabled = true WHERE name = 'invites';
INSERT INTO public.workspaces (id, name, created_by) VALUES ('t4a-wa', 'Impresa A', 't4a-A'), ('t4a-wb', 'Impresa B', 't4a-B');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  ('t4a-wa', 't4a-A', 'owner'), ('t4a-wa', 't4a-M', 'member'), ('t4a-wa', 't4a-R', 'member'), ('t4a-wb', 't4a-B', 'owner');
INSERT INTO public.clients (id, user_id, workspace_id, name) VALUES ('t4a-ca', 't4a-A', 't4a-wa', 'Cliente A'), ('t4a-cb', 't4a-B', 't4a-wb', 'Cliente B');
INSERT INTO public.quotes (id, client_id, user_id, workspace_id, quote_data) VALUES
  ('t4a-qa', 't4a-ca', 't4a-A', 't4a-wa', '{"id":"t4a-qa","type":"GENERICA","workItems":[]}'),
  ('t4a-qb', 't4a-cb', 't4a-B', 't4a-wb', '{"id":"t4a-qb","type":"GENERICA","workItems":[]}');
INSERT INTO public.company_settings (user_id, workspace_id, settings) VALUES ('t4a-A', 't4a-wa', '{"name":"Ditta A","iban":"IT00X0000000000000000000000"}');
INSERT INTO public.catalog_items (id, workspace_id, user_id, name, unit, price_cents) VALUES
  ('00000000-0000-4000-8000-0000000004a1', 't4a-wa', 't4a-A', 'Idropittura', 'm2', 850);
INSERT INTO public.quote_templates (id, workspace_id, user_id, name, quote_type, payload) VALUES
  ('00000000-0000-4000-8000-0000000004a2', 't4a-wa', 't4a-A', 'Modello A', 'GENERICA', '{"subject":"Tinteggiatura"}');
INSERT INTO public.work_sites (id, workspace_id, user_id, client_id, name) VALUES
  ('00000000-0000-4000-8000-0000000004a6', 't4a-wa', 't4a-A', 't4a-ca', 'Cantiere A');
INSERT INTO public.client_notes (id, workspace_id, user_id, client_id, body) VALUES
  ('00000000-0000-4000-8000-0000000004a7', 't4a-wa', 't4a-A', 't4a-ca', 'Nota A');
INSERT INTO public.notification_log (user_id, item, due, workspace_id) VALUES ('t4a-A', 'note:t4a', '2026-01-01', 't4a-wa');
INSERT INTO public.attachments (id, workspace_id, created_by, quote_id, kind, mime, bytes, sha256) VALUES
  ('00000000-0000-4000-8000-0000000004a3', 't4a-wa', 't4a-A', 't4a-qa', 'reference', 'image/jpeg', 100, repeat('a', 64)),
  ('00000000-0000-4000-8000-0000000004b3', 't4a-wb', 't4a-B', 't4a-qb', 'revision_pdf', 'application/pdf', 100, repeat('b', 64)),
  ('00000000-0000-4000-8000-0000000004a4', 't4a-wa', 't4a-A', 't4a-qa', 'revision_pdf', 'application/pdf', 100, repeat('c', 64));
INSERT INTO public.quote_deliveries (user_id, workspace_id, quote_id, client_id, idempotency_key, status)
  VALUES ('t4a-A', 't4a-wa', 't4a-qa', 't4a-ca', 'k-t4a', 'accepted');
INSERT INTO t4a_ids SELECT 'key_b', object_key FROM public.attachments WHERE id = '00000000-0000-4000-8000-0000000004b3';
INSERT INTO t4a_ids SELECT 'key_a', object_key FROM public.attachments WHERE id = '00000000-0000-4000-8000-0000000004a4';

INSERT INTO public.workspace_agreements (workspace_id, version, text_sha256, accepted_by, controller)
  VALUES ('t4a-wa', 'test', repeat('a', 64), 't4a-A', '{"name":"Ditta"}');
INSERT INTO public.workspace_agreements (workspace_id, version, text_sha256, accepted_by, controller)
  VALUES ('t4a-wb', 'test', repeat('a', 64), 't4a-B', '{"name":"Ditta"}');

-- Il Collaboratore lavora: revisione, link, promemoria, slot d'invio; il Titolare invita e rimuove R.
SET ROLE authenticated;
SELECT set_config('app.uid', 't4a-M', false);
DO $$
DECLARE r jsonb;
BEGIN
  r := public.myllo_record_revision('00000000-0000-4000-8000-0000000004a5', 't4a-qa', 'link', '1',
         '{"id":"t4a-qa","type":"GENERICA","clientKind":"consumer","workItems":[]}', '{"gross":0}', 'myllo-pdf-1',
         p_company_snapshot => '{"name":"Ditta","address":"Via Roma 1","vat":"01234567890","email":"info@ditta.example"}',
         p_valid_until => current_date + 10);
  INSERT INTO t4a_ids VALUES ('rev', r ->> 'id');
  r := public.myllo_create_share('00000000-0000-4000-8000-0000000004a5');
  INSERT INTO t4a_ids VALUES ('token', r ->> 'token'), ('share', r ->> 'id');
  PERFORM public.myllo_set_follow_up('t4a-qa', current_date + 3);
  ASSERT public.myllo_take_send_slot('t4a-qa') = 0, 'slot';
END $$;
SELECT set_config('app.uid', 't4a-A', false);
DO $$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM public.myllo_create_invite('t4a-wa', 'Squadra');
  INSERT INTO t4a_ids VALUES ('invite', r.invite_id::text), ('invite_token', r.token);
  PERFORM public.myllo_remove_member('t4a-wa', 't4a-R');
END $$;
RESET ROLE;
SET ROLE myllo_public;
DO $$
BEGIN
  ASSERT myllo_public_api.respond((SELECT v FROM t4a_ids WHERE k = 'token'), 'question', p_message => 'Quando iniziate?') ->> 'status' = 'ok', 'domanda';
END $$;
RESET ROLE;
SELECT set_config('app.uid', '', false);

-- Copertura: ogni tabella con workspace_id ha righe dell'impresa A, così il ciclo sotto prova davvero
-- qualcosa (una tabella nuova va aggiunta alla fixture).
DO $$
DECLARE t text; n bigint;
BEGIN
  FOR t IN SELECT c.relname FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid
            WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND a.attname = 'workspace_id' AND NOT a.attisdropped LOOP
    EXECUTE format('SELECT count(*) FROM public.%I WHERE workspace_id = %L', t, 't4a-wa') INTO n;
    ASSERT n > 0, 'fixture senza righe dell''impresa A in ' || t;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 1. Attaccante B e collaboratore rimosso R: su OGNI tabella con workspace_id non vedono, non modificano
--    e non cancellano nulla dell'impresa A.
-- ---------------------------------------------------------------------------
SET ROLE authenticated;
DO $$
DECLARE t text; who text;
BEGIN
  FOREACH who IN ARRAY ARRAY['t4a-B', 't4a-R'] LOOP
    PERFORM set_config('app.uid', who, false);
    FOR t IN SELECT c.relname FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid
              WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND a.attname = 'workspace_id' AND NOT a.attisdropped LOOP
      ASSERT pg_temp.visible(format('SELECT count(*) FROM public.%I WHERE workspace_id = %L', t, 't4a-wa')) = 0,
        format('%s vede righe di A in %s', who, t);
      PERFORM pg_temp.no_effect(format('UPDATE public.%I SET workspace_id = workspace_id WHERE workspace_id = %L', t, 't4a-wa'));
      PERFORM pg_temp.no_effect(format('DELETE FROM public.%I WHERE workspace_id = %L', t, 't4a-wa'));
    END LOOP;
    ASSERT pg_temp.visible($q$SELECT count(*) FROM public.workspaces WHERE id = 't4a-wa'$q$) = 0, who || ' vede l''impresa A';
    ASSERT pg_temp.visible($q$SELECT count(*) FROM public.quote_delivery_events$q$) = 0, who || ' vede eventi';
    -- Colonne aggiornabili davvero (non solo workspace_id): nessun effetto.
    PERFORM pg_temp.no_effect($q$UPDATE public.clients SET name = 'x' WHERE id = 't4a-ca'$q$);
    PERFORM pg_temp.no_effect($q$UPDATE public.quotes SET deleted_at = now() WHERE id = 't4a-qa'$q$);
    PERFORM pg_temp.no_effect($q$UPDATE public.company_settings SET settings = '{}' WHERE user_id = 't4a-A'$q$);
    PERFORM pg_temp.no_effect($q$UPDATE public.attachments SET caption = 'x', deleted_at = now() WHERE workspace_id = 't4a-wa'$q$);
    PERFORM pg_temp.no_effect($q$UPDATE public.catalog_items SET price_cents = 1 WHERE workspace_id = 't4a-wa'$q$);
    PERFORM pg_temp.no_effect($q$UPDATE public.quote_templates SET name = 'x' WHERE workspace_id = 't4a-wa'$q$);
    PERFORM public.myllo_catalog_mark_used('00000000-0000-4000-8000-0000000004a1');
  END LOOP;
END $$;
RESET ROLE;
DO $$
BEGIN
  ASSERT (SELECT used_count FROM public.catalog_items WHERE id = '00000000-0000-4000-8000-0000000004a1') = 0, 'mark_used da fuori impresa';
END $$;

-- ---------------------------------------------------------------------------
-- 2. R-01: inserimenti dentro l'impresa A con user_id dell'attaccante (e spostamenti di righe proprie).
-- ---------------------------------------------------------------------------
SET ROLE authenticated;
DO $$
DECLARE who text;
BEGIN
  FOREACH who IN ARRAY ARRAY['t4a-B', 't4a-R'] LOOP
    PERFORM set_config('app.uid', who, false);
    PERFORM pg_temp.denied(format($q$INSERT INTO public.clients (id, user_id, workspace_id, name) VALUES ('t4a-x1', %L, 't4a-wa', 'iniettato')$q$, who));
    PERFORM pg_temp.denied(format($q$INSERT INTO public.quotes (id, client_id, user_id, workspace_id) VALUES ('t4a-x2', 't4a-ca', %L, 't4a-wa')$q$, who));
    PERFORM pg_temp.denied(format($q$INSERT INTO public.company_settings (user_id, workspace_id, settings) VALUES (%L, 't4a-wa', '{}')$q$, who));
    PERFORM pg_temp.denied(format($q$INSERT INTO public.catalog_items (id, workspace_id, user_id, name, unit, price_cents)
      VALUES ('00000000-0000-4000-8000-0000000004f1', 't4a-wa', %L, 'x', 'm2', 1)$q$, who));
    PERFORM pg_temp.denied(format($q$INSERT INTO public.quote_templates (id, workspace_id, user_id, name, quote_type, payload)
      VALUES ('00000000-0000-4000-8000-0000000004f2', 't4a-wa', %L, 'x', 'GENERICA', '{}')$q$, who));
    PERFORM pg_temp.denied(format($q$INSERT INTO public.quote_deliveries (user_id, workspace_id, quote_id, client_id, idempotency_key, status)
      VALUES (%L, 't4a-wa', 't4a-qa', 't4a-ca', 'k-x', 'delivered')$q$, who));
    -- Allegato agganciato al preventivo di A (invisibile: «parent not found») o all'impresa A senza genitore.
    BEGIN
      INSERT INTO public.attachments (id, quote_id, kind, mime, bytes, sha256)
      VALUES ('00000000-0000-4000-8000-0000000004f3', 't4a-qa', 'reference', 'image/png', 10, repeat('d', 64));
      RAISE EXCEPTION 'allegato sul preventivo di A';
    EXCEPTION WHEN foreign_key_violation OR insufficient_privilege THEN NULL;
    END;
    PERFORM pg_temp.denied($q$INSERT INTO public.attachments (id, workspace_id, kind, mime, bytes, sha256)
      VALUES ('00000000-0000-4000-8000-0000000004f4', 't4a-wa', 'reference', 'image/png', 10, repeat('d', 64))$q$);
    -- Nessuna scrittura diretta sulle tabelle delle RPC (R-09).
    PERFORM pg_temp.denied(format($q$INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES ('t4a-wa', %L, 'owner')$q$, who));
    PERFORM pg_temp.denied($q$INSERT INTO public.quote_status (quote_id, workspace_id, status) VALUES ('t4a-qa', 't4a-wa', 'accepted')$q$);
    PERFORM pg_temp.denied($q$INSERT INTO public.quote_revisions (id, workspace_id, quote_id, revision_no, quote_snapshot, totals, renderer, printed_ref, channel, sent_at, created_by)
      VALUES (gen_random_uuid(), 't4a-wa', 't4a-qa', 9, '{}', '{}', 'x', '1', 'link', now(), 'x')$q$);
    PERFORM pg_temp.denied($q$INSERT INTO public.quote_shares (id, workspace_id, quote_id, revision_id, token_hash, expires_at, created_by)
      VALUES (gen_random_uuid(), 't4a-wa', 't4a-qa', '00000000-0000-4000-8000-0000000004a5', sha256('x'), now() + interval '1 day', 'x')$q$);
  END LOOP;
  -- Una riga propria spostata nell'impresa A, o regalata all'utente A.
  PERFORM set_config('app.uid', 't4a-B', false);
  PERFORM pg_temp.denied($q$UPDATE public.clients SET workspace_id = 't4a-wa' WHERE id = 't4a-cb'$q$);
  PERFORM pg_temp.denied($q$UPDATE public.quotes SET user_id = 't4a-A' WHERE id = 't4a-qb'$q$);
  -- Preventivo nella propria impresa per il cliente di A (FK su impresa).
  PERFORM pg_temp.denied($q$INSERT INTO public.quotes (id, client_id, user_id, workspace_id) VALUES ('t4a-x3', 't4a-ca', 't4a-B', 't4a-wb')$q$);
END $$;
RESET ROLE;
DO $$
BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM public.clients WHERE id LIKE 't4a-x%') AND NOT EXISTS (SELECT 1 FROM public.quotes WHERE id LIKE 't4a-x%'), 'righe iniettate';
  ASSERT (SELECT count(*) FROM public.workspace_members WHERE workspace_id = 't4a-wa') = 2, 'membri di A cambiati';
END $$;

-- ---------------------------------------------------------------------------
-- 3. RPC con gli id dell'impresa A: B (Titolare di un'altra impresa) e R (rimosso) sono respinti.
-- ---------------------------------------------------------------------------
SET ROLE authenticated;
DO $$
DECLARE who text; stmt text;
BEGIN
  FOREACH who IN ARRAY ARRAY['t4a-B', 't4a-R'] LOOP
    PERFORM set_config('app.uid', who, false);
    FOREACH stmt IN ARRAY ARRAY[
      $q$SELECT public.myllo_record_revision(gen_random_uuid(), 't4a-qa', 'link', '1', '{}', '{}', 'x')$q$,
      $q$SELECT public.myllo_transition_quote('t4a-qa', 'accept')$q$,
      $q$SELECT public.myllo_purge_quote('t4a-qa', true)$q$,
      $q$SELECT public.myllo_purge_client('t4a-ca', true)$q$,
      $q$SELECT public.myllo_purge_expired_trash('t4a-wa')$q$,
      $q$SELECT public.myllo_create_share('00000000-0000-4000-8000-0000000004a5')$q$,
      $q$SELECT public.myllo_accept_agreement('t4a-wa', 'v1', repeat('a', 64), '{"name":"X","address":"X","vat":"X","email":"x@x.example"}')$q$,
      format($q$SELECT public.myllo_revoke_share(%L)$q$, (SELECT v FROM t4a_ids WHERE k = 'share')),
      $q$SELECT public.myllo_set_follow_up('t4a-qa', NULL)$q$,
      $q$SELECT public.myllo_take_send_slot('t4a-qa')$q$,
      $q$SELECT public.myllo_create_invite('t4a-wa', 'x')$q$,
      format($q$SELECT public.myllo_revoke_invite(%L)$q$, (SELECT v FROM t4a_ids WHERE k = 'invite')),
      $q$SELECT public.myllo_remove_member('t4a-wa', 't4a-M')$q$,
      format($q$SELECT public.myllo_change_role('t4a-wa', %L, 'owner')$q$, who),
      $q$SELECT public.myllo_rename_workspace('t4a-wa', 'presa')$q$,
      $q$SELECT public.myllo_record_export('t4a-wa', 'clients_csv')$q$,
      $q$SELECT public.myllo_delete_workspace('t4a-wa', 'ELIMINA')$q$,
      $q$SELECT public.myllo_leave_workspace('t4a-wa')$q$
    ] LOOP
      PERFORM pg_temp.denied(stmt);
    END LOOP;
    ASSERT public.myllo_quote_client_activity('t4a-qa') = '{"shares":[],"responses":[]}'::jsonb, who || ' vede l''attività del cliente';
    ASSERT NOT EXISTS (SELECT 1 FROM public.myllo_list_my_workspaces() w WHERE w.workspace_id = 't4a-wa'), who || ' elenca A';
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 4. Collaboratore contro Titolare (ADR 0011 §5).
-- ---------------------------------------------------------------------------
SELECT set_config('app.uid', 't4a-M', false);
DO $$
DECLARE stmt text;
BEGIN
  -- Vede e lavora.
  ASSERT pg_temp.visible($q$SELECT count(*) FROM public.company_settings WHERE workspace_id = 't4a-wa'$q$) = 1, 'M legge le impostazioni';
  ASSERT pg_temp.visible($q$SELECT count(*) FROM public.quote_responses WHERE workspace_id = 't4a-wa'$q$) = 1, 'M legge le risposte';
  UPDATE public.quotes SET quote_data = quote_data WHERE id = 't4a-qa';
  ASSERT FOUND, 'M modifica il preventivo';
  -- Non elimina definitivamente, non tocca impostazioni, inviti, membri, impresa.
  PERFORM pg_temp.no_effect($q$DELETE FROM public.quotes WHERE id = 't4a-qa'$q$);
  PERFORM pg_temp.no_effect($q$DELETE FROM public.clients WHERE id = 't4a-ca'$q$);
  PERFORM pg_temp.no_effect($q$DELETE FROM public.catalog_items WHERE workspace_id = 't4a-wa'$q$);
  PERFORM pg_temp.no_effect($q$DELETE FROM public.quote_templates WHERE workspace_id = 't4a-wa'$q$);
  PERFORM pg_temp.no_effect($q$UPDATE public.company_settings SET settings = '{"iban":"IT99"}' WHERE workspace_id = 't4a-wa'$q$);
  PERFORM pg_temp.denied($q$INSERT INTO public.attachments (id, workspace_id, kind, mime, bytes, sha256)
    VALUES ('00000000-0000-4000-8000-0000000004f5', 't4a-wa', 'logo', 'image/png', 10, repeat('e', 64))$q$);
  PERFORM pg_temp.no_effect($q$UPDATE public.workspace_members SET role = 'owner' WHERE user_id = 't4a-M'$q$);
  ASSERT pg_temp.visible($q$SELECT count(*) FROM public.workspace_invites$q$) = 0, 'M vede gli inviti';
  ASSERT pg_temp.visible($q$SELECT count(*) FROM public.workspace_audit$q$) = 0, 'M vede il registro';
  FOREACH stmt IN ARRAY ARRAY[
    $q$SELECT public.myllo_purge_quote('t4a-qa', true)$q$,
    $q$SELECT public.myllo_purge_client('t4a-ca', true)$q$,
    $q$SELECT public.myllo_create_invite('t4a-wa', 'x')$q$,
    format($q$SELECT public.myllo_revoke_invite(%L)$q$, (SELECT v FROM t4a_ids WHERE k = 'invite')),
    $q$SELECT public.myllo_remove_member('t4a-wa', 't4a-A')$q$,
    $q$SELECT public.myllo_change_role('t4a-wa', 't4a-M', 'owner')$q$,
    $q$SELECT public.myllo_rename_workspace('t4a-wa', 'x')$q$,
    $q$SELECT public.myllo_delete_workspace('t4a-wa', 'ELIMINA')$q$
  ] LOOP
    PERFORM pg_temp.denied(stmt);
  END LOOP;
END $$;
-- Il Titolare può ciò che al Collaboratore è negato (il test non è vacuo).
SELECT set_config('app.uid', 't4a-A', false);
DO $$
BEGIN
  DELETE FROM public.quote_templates WHERE id = '00000000-0000-4000-8000-0000000004a2';
  ASSERT FOUND, 'il Titolare elimina un modello';
  UPDATE public.company_settings SET settings = settings WHERE workspace_id = 't4a-wa';
  ASSERT FOUND, 'il Titolare modifica le impostazioni';
  ASSERT pg_temp.visible($q$SELECT count(*) FROM public.workspace_invites WHERE workspace_id = 't4a-wa'$q$) = 1, 'il Titolare vede gli inviti';
END $$;

-- ---------------------------------------------------------------------------
-- 5. Revisione con pdf_object_key di un'altra impresa (S-03): rifiutata. Quella della propria impresa va.
-- ---------------------------------------------------------------------------
SELECT set_config('app.uid', 't4a-M', false);
DO $$
BEGIN
  BEGIN
    PERFORM public.myllo_record_revision(gen_random_uuid(), 't4a-qa', 'pdf', '1', '{}', '{}', 'x',
      p_pdf_object_key => (SELECT v FROM t4a_ids WHERE k = 'key_b'));
    RAISE EXCEPTION 'P4A: revisione con la chiave di un file di B';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  BEGIN
    PERFORM public.myllo_record_revision(gen_random_uuid(), 't4a-qa', 'pdf', '1', '{}', '{}', 'x', p_pdf_object_key => 'o/../../segreto');
    RAISE EXCEPTION 'P4A: revisione con una chiave inventata';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  ASSERT (public.myllo_record_revision('00000000-0000-4000-8000-0000000004a6', 't4a-qa', 'pdf', '1', '{}', '{}', 'x',
            p_pdf_object_key => (SELECT v FROM t4a_ids WHERE k = 'key_a')) ->> 'revision_no')::int = 2, 'PDF della propria impresa';
END $$;

-- ---------------------------------------------------------------------------
-- 6. Ruolo anonimo del Data API (token anonimo: auth.user_id() = 'anonymous', SPIKE §4.2): nulla.
-- ---------------------------------------------------------------------------
RESET ROLE;
SET ROLE anonymous;
SELECT set_config('app.uid', 'anonymous', false);
DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT c.relname FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'v') LOOP
    BEGIN
      EXECUTE format('SELECT 1 FROM public.%I LIMIT 1', t);
      RAISE EXCEPTION 'P4A: anonymous legge %', t;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END LOOP;
  PERFORM pg_temp.denied('SELECT public.myllo_ensure_workspace()');
  PERFORM pg_temp.denied('SELECT public.myllo_schema_info()');
  PERFORM pg_temp.denied($q$SELECT public.myllo_accept_invite('x')$q$);
  PERFORM pg_temp.denied($q$SELECT myllo_public_api.get_quote('x')$q$);
END $$;
RESET ROLE;
DO $$
BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM public.workspaces WHERE created_by = 'anonymous'), 'impresa creata per il token anonimo';
END $$;

-- ---------------------------------------------------------------------------
-- 7. Inviti: token sconosciuto, revocato, scaduto, già usato; il token non è salvato in chiaro.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM public.workspace_invites i, public.workspace_audit a
                      WHERE i.label = (SELECT v FROM t4a_ids WHERE k = 'invite_token')
                         OR a.details::text LIKE '%' || (SELECT v FROM t4a_ids WHERE k = 'invite_token') || '%'), 'token in chiaro';
END $$;
SET ROLE authenticated;
SELECT set_config('app.uid', 't4a-N', false);
DO $$
DECLARE tok text := (SELECT v FROM t4a_ids WHERE k = 'invite_token');
BEGIN
  BEGIN PERFORM public.myllo_accept_invite(repeat('A', 43)); RAISE EXCEPTION 'P4A: invito inventato';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM = 'myllo:invite_not_found', SQLERRM; END;
  BEGIN PERFORM public.myllo_invite_preview(tok || 'x'); RAISE EXCEPTION 'P4A: anteprima di un token alterato';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM = 'myllo:invite_not_found', SQLERRM; END;
  ASSERT public.myllo_accept_invite(tok) = 't4a-wa', 'invito valido';
END $$;
SELECT set_config('app.uid', 't4a-O', false);
DO $$
DECLARE tok text := (SELECT v FROM t4a_ids WHERE k = 'invite_token');
BEGIN
  BEGIN PERFORM public.myllo_accept_invite(tok); RAISE EXCEPTION 'P4A: invito riusato';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM = 'myllo:invite_used', SQLERRM; END;
END $$;
SELECT set_config('app.uid', 't4a-A', false);
DO $$
DECLARE r record; s record;
BEGIN
  SELECT * INTO r FROM public.myllo_create_invite('t4a-wa', 'revocato');
  PERFORM public.myllo_revoke_invite(r.invite_id);
  SELECT * INTO s FROM public.myllo_create_invite('t4a-wa', 'scaduto');
  INSERT INTO t4a_ids VALUES ('revoked', r.token), ('expired', s.token), ('expired_id', s.invite_id::text);
END $$;
RESET ROLE;
UPDATE public.workspace_invites SET expires_at = now() - interval '1 second' WHERE id = (SELECT v FROM t4a_ids WHERE k = 'expired_id')::uuid;
SET ROLE authenticated;
SELECT set_config('app.uid', 't4a-O', false);
DO $$
BEGIN
  BEGIN PERFORM public.myllo_accept_invite((SELECT v FROM t4a_ids WHERE k = 'revoked')); RAISE EXCEPTION 'P4A: invito revocato';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM = 'myllo:invite_revoked', SQLERRM; END;
  BEGIN PERFORM public.myllo_accept_invite((SELECT v FROM t4a_ids WHERE k = 'expired')); RAISE EXCEPTION 'P4A: invito scaduto';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM = 'myllo:invite_expired', SQLERRM; END;
  ASSERT NOT EXISTS (SELECT 1 FROM public.myllo_list_my_workspaces() w WHERE w.workspace_id = 't4a-wa'), 'O è entrato';
END $$;
RESET ROLE;

-- ---------------------------------------------------------------------------
-- 8. Sostituzione con tabelle temporanee: B crea pg_temp.workspace_members che lo dichiara Titolare di A
--    e chiama le RPC. Le funzioni SECURITY DEFINER usano public.workspace_members: nessun effetto.
-- ---------------------------------------------------------------------------
GRANT TEMPORARY ON DATABASE myllo TO authenticated;
SET ROLE authenticated;
SELECT set_config('app.uid', 't4a-B', false);
CREATE TEMP TABLE workspace_members (workspace_id text, user_id text, role text);
INSERT INTO workspace_members VALUES ('t4a-wa', 't4a-B', 'owner');
CREATE TEMP TABLE quotes (id text, workspace_id text, client_id text, quote_number bigint, quote_data jsonb, deleted_at timestamptz);
INSERT INTO quotes VALUES ('t4a-qa', 't4a-wb', 't4a-ca', 1, '{}', now());
DO $$
BEGIN
  PERFORM pg_temp.denied($q$SELECT public.myllo_rename_workspace('t4a-wa', 'presa')$q$);
  PERFORM pg_temp.denied($q$SELECT public.myllo_purge_quote('t4a-qa', true)$q$);
  PERFORM pg_temp.denied($q$SELECT public.myllo_transition_quote('t4a-qa', 'accept')$q$);
  ASSERT pg_temp.visible($q$SELECT count(*) FROM public.quotes WHERE workspace_id = 't4a-wa'$q$) = 0, 'policy ingannata da pg_temp';
END $$;
RESET ROLE;
DO $$
BEGIN
  ASSERT (SELECT name FROM public.workspaces WHERE id = 't4a-wa') = 'Impresa A', 'rinominata tramite pg_temp';
  ASSERT EXISTS (SELECT 1 FROM public.quotes WHERE id = 't4a-qa'), 'eliminata tramite pg_temp';
END $$;
SELECT set_config('app.uid', '', false);
