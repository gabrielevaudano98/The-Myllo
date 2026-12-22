-- 0004 imprese (#55, ADR 0011): isolation between workspaces, old builds, members, trash
-- cascade, settings, send records, invites, roles. Runs as neondb_owner in a transaction
-- that the runner rolls back. Synthetic ids only: t004-M (Marco, Titolare), t004-L
-- (Laura, Collaboratore), t004-B (Bea, another company), t004-N (new account).

-- Helpers (temporary, gone with the session).
CREATE FUNCTION pg_temp.expect_error(stmt text, pattern text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE stmt;
  EXCEPTION WHEN others THEN
    IF (SQLSTATE || ' ' || SQLERRM) NOT LIKE pattern THEN
      RAISE EXCEPTION 'expected "%" for [%], got % %', pattern, stmt, SQLSTATE, SQLERRM;
    END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'statement should have failed: %', stmt;
END $$;
CREATE FUNCTION pg_temp.affected(stmt text) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE n bigint;
BEGIN
  EXECUTE stmt;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
CREATE FUNCTION pg_temp.as_user(uid text) RETURNS void LANGUAGE sql AS $$ SELECT set_config('app.uid', uid, false) $$;
CREATE TEMP TABLE t004_tokens (name text PRIMARY KEY, token text, invite_id uuid);
GRANT ALL ON t004_tokens TO authenticated;

-- ---------------------------------------------------------------------------
-- Structure: backfill done, owner policies replaced (R-01), metadata.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
                      AND policyname IN ('clients_owner_all', 'quotes_owner_all', 'settings_owner_all',
                                         'quote_deliveries_owner_select', 'quote_deliveries_owner_insert')),
    'old owner policies must be gone (R-01)';
  ASSERT NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
                      AND tablename IN ('clients', 'quotes', 'company_settings', 'quote_deliveries')
                      AND 'authenticated' = ANY (roles) AND cmd = 'ALL'), 'no FOR ALL policy left for authenticated';
  ASSERT NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
                      AND tablename IN ('clients', 'quotes', 'company_settings', 'quote_deliveries')
                      AND 'authenticated' = ANY (roles)
                      AND coalesce(qual, '') || coalesce(with_check, '') NOT LIKE '%myllo_my_workspaces%'),
    'every authenticated policy is membership based';
  ASSERT (SELECT count(*) FROM public.clients WHERE workspace_id IS DISTINCT FROM 'ws_' || user_id) = 0, 'clients backfill';
  ASSERT (SELECT count(*) FROM public.quotes WHERE workspace_id IS DISTINCT FROM 'ws_' || user_id) = 0, 'quotes backfill';
  ASSERT (SELECT count(*) FROM public.clients c
           WHERE NOT EXISTS (SELECT 1 FROM public.workspace_members m
                              WHERE m.workspace_id = c.workspace_id AND m.user_id = c.user_id AND m.role = 'owner')) = 0,
    'every existing account owns its auto-created workspace';
  ASSERT (SELECT bool_and(auto_created AND id = 'ws_' || created_by) FROM public.workspaces), 'auto-created ids';
  ASSERT NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'quotes_client_owner_fk'), 'old composite FK dropped';
  ASSERT (SELECT convalidated FROM pg_constraint WHERE conname = 'quotes_client_workspace_fk'), 'workspace FK validated';
  ASSERT (SELECT (public.myllo_schema_info() -> 'migrations') ? '0004'), 'schema info lists 0004';
  ASSERT (SELECT public.myllo_schema_info() #>> '{flags,invites,enabled}') = 'false', 'invites disabled by default';
  -- Function privileges: internal helpers are not callable from the Data API.
  ASSERT NOT has_function_privilege('authenticated', 'public.myllo_personal_workspace(text)', 'EXECUTE'), 'personal_workspace';
  ASSERT NOT has_function_privilege('authenticated', 'public.myllo_require_role(text,text)', 'EXECUTE'), 'require_role';
  ASSERT NOT has_function_privilege('anonymous', 'public.myllo_accept_invite(text,text)', 'EXECUTE'), 'anonymous accept';
  ASSERT has_function_privilege('authenticated', 'public.myllo_accept_invite(text,text)', 'EXECUTE'), 'authenticated accept';
  ASSERT NOT has_table_privilege('authenticated', 'public.workspace_members', 'INSERT,UPDATE,DELETE'), 'members read only';
  ASSERT NOT has_column_privilege('authenticated', 'public.workspace_invites', 'token_sha256', 'SELECT'), 'token hash hidden';
END $$;

-- Fixture as the database owner (no session user): workspace derived from user_id.
INSERT INTO public.clients (id, user_id, name) VALUES ('t004-cm', 't004-M', 'Cliente di Marco'), ('t004-cb', 't004-B', 'Cliente di Bea');
INSERT INTO public.quotes (id, client_id, user_id) VALUES ('t004-qm', 't004-cm', 't004-M'), ('t004-qb', 't004-cb', 't004-B');
INSERT INTO public.company_settings (user_id, settings) VALUES ('t004-M', '{"name":"Edil Marco"}');
INSERT INTO public.clients (id, user_id, name) VALUES ('t004-cl', 't004-L', 'Cliente personale di Laura');
DO $$
BEGIN
  ASSERT (SELECT workspace_id FROM public.clients WHERE id = 't004-cm') = 'ws_t004-M', 'owner insert derives workspace';
  ASSERT (SELECT workspace_id FROM public.company_settings WHERE user_id = 't004-M') = 'ws_t004-M', 'settings workspace';
  ASSERT (SELECT role FROM public.workspace_members WHERE workspace_id = 'ws_t004-M' AND user_id = 't004-M') = 'owner', 'owner member';
END $$;

-- ---------------------------------------------------------------------------
-- Invites are off: nobody can create or accept one.
-- ---------------------------------------------------------------------------
SET ROLE authenticated;
DO $$
BEGIN
  PERFORM pg_temp.as_user('t004-M');
  PERFORM pg_temp.expect_error($q$SELECT * FROM public.myllo_create_invite('ws_t004-M', 'Laura')$q$, '% myllo:invites_disabled');
  PERFORM pg_temp.expect_error($q$SELECT public.myllo_accept_invite('x')$q$, '% myllo:invites_disabled');
END $$;
RESET ROLE;
UPDATE public.myllo_flags SET enabled = true WHERE name = 'invites';

-- ---------------------------------------------------------------------------
-- Invite flow: Marco invites Laura.
-- ---------------------------------------------------------------------------
SET ROLE authenticated;
DO $$
DECLARE
  r record;
  p record;
BEGIN
  PERFORM pg_temp.as_user('t004-M');
  PERFORM pg_temp.expect_error($q$SELECT * FROM public.myllo_create_invite('ws_t004-M', 'x', 168, 'viewer')$q$, '% myllo:role_not_allowed');
  PERFORM pg_temp.expect_error($q$SELECT * FROM public.myllo_create_invite('ws_t004-M', 'x', 169)$q$, '% myllo:invalid_ttl');
  PERFORM pg_temp.expect_error($q$SELECT * FROM public.myllo_create_invite('ws_t004-B', 'x')$q$, '42501 myllo:forbidden');
  SELECT * INTO r FROM public.myllo_create_invite('ws_t004-M', 'Laura ufficio');
  ASSERT length(r.token) = 43 AND r.token ~ '^[A-Za-z0-9_-]+$', 'token is 32 bytes base64url';
  ASSERT r.expires_at BETWEEN now() + interval '167 hours' AND now() + interval '169 hours', 'default 7 days';
  INSERT INTO t004_tokens VALUES ('laura', r.token, r.invite_id);
  ASSERT (SELECT count(*) FROM public.workspace_invites WHERE id = r.invite_id) = 1, 'owner sees its invites';

  -- Laura previews, then accepts.
  PERFORM pg_temp.as_user('t004-L');
  ASSERT (SELECT count(*) FROM public.workspace_invites) = 0, 'invites hidden from non owners';
  SELECT * INTO p FROM public.myllo_invite_preview(r.token);
  ASSERT p.workspace_name = 'Edil Marco' AND p.label = 'Laura ufficio' AND p.status = 'valid', 'preview';
  PERFORM pg_temp.expect_error($q$SELECT * FROM public.myllo_invite_preview('wrong')$q$, '% myllo:invite_not_found');
  ASSERT public.myllo_accept_invite(r.token, 'Laura') = 'ws_t004-M', 'accept returns the workspace';
  ASSERT (SELECT role FROM public.workspace_members WHERE workspace_id = 'ws_t004-M' AND user_id = 't004-L') = 'member', 'Laura is member';
  ASSERT (SELECT count(*) FROM public.myllo_list_my_workspaces()) = 2, 'Laura has her own and Marco''s workspace';
  ASSERT (SELECT member_count FROM public.myllo_list_my_workspaces() WHERE workspace_id = 'ws_t004-M') = 2, 'member count';

  -- Single use, even for someone else.
  PERFORM pg_temp.as_user('t004-B');
  ASSERT (SELECT status FROM public.myllo_invite_preview(r.token)) = 'used', 'preview used';
  PERFORM pg_temp.expect_error(format('SELECT public.myllo_accept_invite(%L)', r.token), '% myllo:invite_used');

  -- Collaborators do not manage invites.
  PERFORM pg_temp.as_user('t004-L');
  PERFORM pg_temp.expect_error($q$SELECT * FROM public.myllo_create_invite('ws_t004-M', 'x')$q$, '42501 myllo:forbidden');

  -- Revoked and expired invites.
  PERFORM pg_temp.as_user('t004-M');
  SELECT * INTO r FROM public.myllo_create_invite('ws_t004-M', 'revocato', 24);
  INSERT INTO t004_tokens VALUES ('revoked', r.token, r.invite_id);
  PERFORM pg_temp.as_user('t004-B');
  PERFORM pg_temp.expect_error(format('SELECT public.myllo_revoke_invite(%L)', r.invite_id), '42501 myllo:forbidden');
  PERFORM pg_temp.as_user('t004-M');
  ASSERT public.myllo_revoke_invite(r.invite_id), 'revoke';
  ASSERT NOT public.myllo_revoke_invite(r.invite_id), 'second revoke is a no-op';
  PERFORM pg_temp.as_user('t004-B');
  PERFORM pg_temp.expect_error(format('SELECT public.myllo_accept_invite(%L)', r.token), '% myllo:invite_revoked');
  PERFORM pg_temp.as_user('t004-M');
  SELECT * INTO r FROM public.myllo_create_invite('ws_t004-M', 'scaduto', 1);
  INSERT INTO t004_tokens VALUES ('expired', r.token, r.invite_id);
END $$;
RESET ROLE;
UPDATE public.workspace_invites SET expires_at = now() - interval '1 second'
 WHERE id = (SELECT invite_id FROM t004_tokens WHERE name = 'expired');
SET ROLE authenticated;
DO $$
BEGIN
  PERFORM pg_temp.as_user('t004-B');
  PERFORM pg_temp.expect_error(format('SELECT public.myllo_accept_invite(%L)',
    (SELECT token FROM t004_tokens WHERE name = 'expired')), '% myllo:invite_expired');
  ASSERT NOT EXISTS (SELECT 1 FROM public.workspace_members WHERE workspace_id = 'ws_t004-M' AND user_id = 't004-B'),
    'Bea never joined';
  PERFORM pg_temp.as_user('t004-M');
  ASSERT (SELECT count(*) FROM public.workspace_audit WHERE workspace_id = 'ws_t004-M'
           AND action IN ('invite_created', 'invite_accepted', 'invite_revoked')) = 5, 'audit trail';
END $$;

-- ---------------------------------------------------------------------------
-- Isolation: Bea cannot insert, update or delete with Marco's workspace_id (R-01).
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM pg_temp.as_user('t004-B');
  ASSERT (SELECT count(*) FROM public.clients WHERE id LIKE 't004-%') = 1, 'Bea sees only her client';
  ASSERT (SELECT count(*) FROM public.company_settings WHERE user_id = 't004-M') = 0, 'settings leak';
  PERFORM pg_temp.expect_error($q$INSERT INTO public.clients (id, user_id, workspace_id) VALUES ('t004-x1', 't004-B', 'ws_t004-M')$q$, '42501 %');
  PERFORM pg_temp.expect_error($q$INSERT INTO public.quotes (id, client_id, user_id, workspace_id) VALUES ('t004-x2', 't004-cm', 't004-B', 'ws_t004-M')$q$, '42501 %');
  PERFORM pg_temp.expect_error($q$INSERT INTO public.company_settings (user_id, workspace_id) VALUES ('t004-B', 'ws_t004-M')$q$, '42501 %');
  PERFORM pg_temp.expect_error($q$INSERT INTO public.quote_deliveries (user_id, quote_id, client_id, idempotency_key, status)
                                  VALUES ('t004-B', 't004-qm', 't004-cm', 'k', 'accepted')$q$, '42501 %');
  -- Quote in her own workspace pointing at Marco's customer: FK on the workspace.
  PERFORM pg_temp.expect_error($q$INSERT INTO public.quotes (id, client_id, user_id) VALUES ('t004-x3', 't004-cm', 't004-B')$q$, '23503 %');
  ASSERT pg_temp.affected($q$UPDATE public.clients SET name = 'x' WHERE id = 't004-cm'$q$) = 0, 'foreign update';
  ASSERT pg_temp.affected($q$UPDATE public.quotes SET deleted_at = now() WHERE id = 't004-qm'$q$) = 0, 'foreign trash';
  ASSERT pg_temp.affected($q$DELETE FROM public.clients WHERE id = 't004-cm'$q$) = 0, 'foreign delete';
  ASSERT pg_temp.affected($q$DELETE FROM public.quotes WHERE workspace_id = 'ws_t004-M'$q$) = 0, 'foreign delete by workspace';
  -- Moving her own rows into Marco's workspace, or handing them to Marco.
  PERFORM pg_temp.expect_error($q$UPDATE public.clients SET workspace_id = 'ws_t004-M' WHERE id = 't004-cb'$q$, '42501 %immutable%');
  PERFORM pg_temp.expect_error($q$UPDATE public.quotes SET user_id = 't004-M' WHERE id = 't004-qb'$q$, '42501 %immutable%');
  ASSERT (SELECT count(*) FROM public.workspace_members WHERE workspace_id = 'ws_t004-M') = 0, 'members of others hidden';
  ASSERT (SELECT count(*) FROM public.workspaces WHERE id = 'ws_t004-M') = 0, 'workspaces of others hidden';
END $$;

-- ---------------------------------------------------------------------------
-- Old builds and queued operations: no workspace_id sent.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM pg_temp.as_user('t004-B');
  INSERT INTO public.clients (id, user_id, name) VALUES ('t004-old', 't004-B', 'build vecchia');
  INSERT INTO public.quotes (id, client_id, user_id) VALUES ('t004-oldq', 't004-old', 't004-B');
  ASSERT (SELECT workspace_id FROM public.clients WHERE id = 't004-old') = 'ws_t004-B', 'old build client in own workspace';
  ASSERT (SELECT workspace_id FROM public.quotes WHERE id = 't004-oldq') = 'ws_t004-B', 'old build quote in own workspace';
  -- Old builds' settings upsert (onConflict user_id) keeps working.
  INSERT INTO public.company_settings (user_id, settings) VALUES ('t004-B', '{"name":"Bea"}')
    ON CONFLICT (user_id) DO UPDATE SET settings = excluded.settings;
  INSERT INTO public.company_settings (user_id, settings) VALUES ('t004-B', '{"name":"Bea srl"}')
    ON CONFLICT (user_id) DO UPDATE SET settings = excluded.settings;
  ASSERT (SELECT settings ->> 'name' FROM public.company_settings WHERE user_id = 't004-B') = 'Bea srl', 'upsert';
  -- Old builds' update payloads carry their own user_id: unchanged value is fine.
  ASSERT pg_temp.affected($q$UPDATE public.clients SET name = 'y', user_id = 't004-B' WHERE id = 't004-old'$q$) = 1, 'same user_id ok';

  -- A brand new account: its first write creates its workspace.
  PERFORM pg_temp.as_user('t004-N');
  ASSERT (SELECT count(*) FROM public.myllo_list_my_workspaces()) = 0, 'new account has no workspace yet';
  INSERT INTO public.clients (id, user_id, name) VALUES ('t004-new', 't004-N', 'primo cliente');
  ASSERT (SELECT workspace_id FROM public.clients WHERE id = 't004-new') = 'ws_t004-N', 'first write lands in a new workspace';
  ASSERT (SELECT role FROM public.myllo_list_my_workspaces()) = 'owner', 'new account owns it';
  ASSERT public.myllo_ensure_workspace() = 'ws_t004-N', 'ensure is idempotent';
  -- Writing for someone else is still refused.
  PERFORM pg_temp.expect_error($q$INSERT INTO public.clients (id, user_id) VALUES ('t004-x4', 't004-M')$q$, '42501 %');
END $$;

-- ---------------------------------------------------------------------------
-- Collaborator: works on the owner's customers, reads (not writes) company settings.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM pg_temp.as_user('t004-L');
  ASSERT (SELECT count(*) FROM public.clients WHERE workspace_id = 'ws_t004-M') = 1, 'Laura sees Marco''s customer';
  INSERT INTO public.quotes (id, client_id, user_id, workspace_id) VALUES ('t004-ql', 't004-cm', 't004-L', 'ws_t004-M');
  INSERT INTO public.clients (id, user_id, workspace_id, name) VALUES ('t004-cl2', 't004-L', 'ws_t004-M', 'Nuovo cliente');
  ASSERT pg_temp.affected($q$UPDATE public.quotes SET quote_data = '{"note":"Laura"}' WHERE id = 't004-qm'$q$) = 1, 'Laura edits Marco''s quote';
  PERFORM pg_temp.expect_error($q$INSERT INTO public.quotes (id, client_id, user_id, workspace_id) VALUES ('t004-x5', 't004-cm', 't004-M', 'ws_t004-M')$q$, '42501 %');
  -- Settings: readable, not writable.
  ASSERT (SELECT settings ->> 'name' FROM public.company_settings WHERE workspace_id = 'ws_t004-M') = 'Edil Marco', 'Laura reads settings';
  ASSERT pg_temp.affected($q$UPDATE public.company_settings SET settings = '{}' WHERE workspace_id = 'ws_t004-M'$q$) = 0, 'Laura cannot edit settings';
  -- Permanent deletion is for the Titolare only.
  ASSERT pg_temp.affected($q$DELETE FROM public.quotes WHERE id = 't004-ql'$q$) = 0, 'member cannot delete permanently';
  ASSERT pg_temp.affected($q$DELETE FROM public.clients WHERE id = 't004-cl2'$q$) = 0, 'member cannot delete a client';
  -- Send record for Marco's quote, as an old send-quote would write it (no workspace_id).
  INSERT INTO public.quote_deliveries (user_id, quote_id, client_id, idempotency_key, status)
    VALUES ('t004-L', 't004-qm', 't004-cm', 't004-k1', 'accepted');
  ASSERT (SELECT workspace_id FROM public.quote_deliveries WHERE idempotency_key = 't004-k1') = 'ws_t004-M', 'delivery in quote workspace';
  PERFORM pg_temp.expect_error($q$INSERT INTO public.quote_deliveries (user_id, quote_id, client_id, idempotency_key, status)
                                  VALUES ('t004-M', 't004-qm', 't004-cm', 'k2', 'accepted')$q$, '42501 %');
  -- Trash cascade on the workspace: Laura trashes Marco's customer, both quotes follow.
  UPDATE public.clients SET deleted_at = now() WHERE id = 't004-cm';
  ASSERT (SELECT count(*) FROM public.quotes WHERE client_id = 't004-cm' AND deleted_at IS NOT NULL AND deleted_with_client) = 2,
    'trash cascades to every quote of the workspace';
  PERFORM pg_temp.expect_error($q$UPDATE public.quotes SET deleted_at = NULL WHERE id = 't004-ql'$q$, '23503 %');
  UPDATE public.clients SET deleted_at = NULL WHERE id = 't004-cm';
  ASSERT (SELECT count(*) FROM public.quotes WHERE client_id = 't004-cm' AND deleted_at IS NULL AND NOT deleted_with_client) = 2,
    'restore cascades back';

  -- Marco sees Laura's work and the send record.
  PERFORM pg_temp.as_user('t004-M');
  ASSERT (SELECT user_id FROM public.quotes WHERE id = 't004-ql') = 't004-L', 'author kept';
  ASSERT (SELECT count(*) FROM public.quote_deliveries WHERE idempotency_key = 't004-k1') = 1, 'Marco sees Laura''s send';
  ASSERT (SELECT count(*) FROM public.clients WHERE id = 't004-cl') = 0, 'Laura''s own workspace stays private';
END $$;

-- ---------------------------------------------------------------------------
-- Roles: last owner, creator, viewer never offered.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM pg_temp.as_user('t004-M');
  PERFORM pg_temp.expect_error($q$SELECT public.myllo_leave_workspace('ws_t004-M')$q$, '% myllo:workspace_creator');
  PERFORM pg_temp.expect_error($q$SELECT public.myllo_change_role('ws_t004-M', 't004-L', 'viewer')$q$, '% myllo:role_not_allowed');
  PERFORM pg_temp.expect_error($q$SELECT public.myllo_remove_member('ws_t004-M', 't004-M')$q$, '% myllo:use_leave');
  PERFORM public.myllo_change_role('ws_t004-M', 't004-L', 'owner');
  PERFORM pg_temp.as_user('t004-L');
  PERFORM pg_temp.expect_error($q$SELECT public.myllo_remove_member('ws_t004-M', 't004-M')$q$, '% myllo:workspace_creator');
  PERFORM pg_temp.expect_error($q$SELECT public.myllo_change_role('ws_t004-M', 't004-M', 'member')$q$, '% myllo:workspace_creator');
  PERFORM public.myllo_rename_workspace('ws_t004-M', 'Edil Marco & C.');
  PERFORM pg_temp.as_user('t004-M');
  PERFORM public.myllo_change_role('ws_t004-M', 't004-L', 'member');
  ASSERT (SELECT name FROM public.workspaces WHERE id = 'ws_t004-M') = 'Edil Marco & C.', 'rename';
  -- Nobody can be the last owner of a workspace that is not theirs: Laura alone in hers.
  PERFORM pg_temp.as_user('t004-L');
  PERFORM pg_temp.expect_error($q$SELECT public.myllo_remove_member('ws_t004-M', 't004-B')$q$, '42501 myllo:forbidden');
  PERFORM public.myllo_record_export('ws_t004-M', 'csv');
END $$;

-- ---------------------------------------------------------------------------
-- «Togli accesso»: the removed member sees nothing, not even the rows they wrote.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM pg_temp.as_user('t004-M');
  PERFORM public.myllo_remove_member('ws_t004-M', 't004-L');
  PERFORM pg_temp.as_user('t004-L');
  ASSERT (SELECT count(*) FROM public.quotes WHERE workspace_id = 'ws_t004-M') = 0, 'removed: no quotes';
  ASSERT (SELECT count(*) FROM public.quotes WHERE id = 't004-ql') = 0, 'removed: not even her own quote';
  ASSERT (SELECT count(*) FROM public.clients WHERE workspace_id = 'ws_t004-M') = 0, 'removed: no customers';
  ASSERT (SELECT count(*) FROM public.company_settings WHERE workspace_id = 'ws_t004-M') = 0, 'removed: no settings';
  ASSERT (SELECT count(*) FROM public.quote_deliveries WHERE workspace_id = 'ws_t004-M') = 0, 'removed: no sends';
  ASSERT (SELECT count(*) FROM public.workspaces WHERE id = 'ws_t004-M') = 0, 'removed: no workspace';
  ASSERT pg_temp.affected($q$UPDATE public.quotes SET quote_data = '{}' WHERE id = 't004-ql'$q$) = 0, 'removed: no update';
  PERFORM pg_temp.expect_error($q$INSERT INTO public.quotes (id, client_id, user_id, workspace_id) VALUES ('t004-x6', 't004-cm', 't004-L', 'ws_t004-M')$q$, '42501 %');
  ASSERT (SELECT count(*) FROM public.clients WHERE id = 't004-cl') = 1, 'her own workspace still works';
  PERFORM pg_temp.as_user('t004-M');
  ASSERT (SELECT count(*) FROM public.quotes WHERE id = 't004-ql') = 1, 'her quotes stay with the company';
  ASSERT (SELECT count(*) FROM public.workspace_audit WHERE workspace_id = 'ws_t004-M' AND action = 'member_removed') = 1, 'audit';
  -- Permanent deletion by the Titolare cascades to every quote of the customer.
  ASSERT pg_temp.affected($q$DELETE FROM public.clients WHERE id = 't004-cm'$q$) = 1, 'owner deletes';
  ASSERT (SELECT count(*) FROM public.quotes WHERE client_id = 't004-cm') = 0, 'delete cascade';
END $$;

-- Anonymous: no RPC at all.
SET ROLE anonymous;
DO $$
BEGIN
  PERFORM pg_temp.expect_error($q$SELECT public.myllo_schema_info()$q$, '42501 %');
  PERFORM pg_temp.expect_error($q$SELECT public.myllo_accept_invite('x')$q$, '42501 %');
  PERFORM pg_temp.expect_error($q$SELECT * FROM public.workspaces$q$, '42501 %');
END $$;
RESET ROLE;
SELECT set_config('app.uid', '', false);
