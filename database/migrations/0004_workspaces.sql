-- 0004: imprese (workspaces), membri, inviti e audit (#55, ADR 0011, R-01/R-02).
--
-- One transaction. In order:
--   1. new tables: workspaces, workspace_members, workspace_invites, workspace_audit,
--      myllo_flags (invites_enabled = false), myllo_migrations; helper functions;
--   2. workspace_id on clients / quotes / company_settings / quote_deliveries, one
--      auto-created workspace 'ws_' || user_id with an 'owner' member per distinct user,
--      backfill (revision triggers disabled: no revision or document value changes);
--   3. the *_owner_all policies are REPLACED (not kept alongside, R-01) by per-command
--      membership policies: workspace_id = ANY ((SELECT myllo_my_workspaces('<min role>')))
--      (an initplan evaluated once per statement, indexable, R-26);
--   4. BEFORE INSERT/UPDATE guard trigger: fills a missing workspace_id (old builds and
--      operations already queued in IndexedDB), refuses a workspace the caller cannot
--      write to, keeps workspace_id and user_id (author) immutable;
--   5. FK quotes(client_id, workspace_id) -> clients(id, workspace_id) replaces the
--      composite FK on user_id; 0003 trash triggers rewritten on workspace_id;
--   6. company_settings.workspace_id UNIQUE (PK user_id unchanged: the old builds'
--      upsert onConflict 'user_id' keeps working for the Titolare);
--   7. quote_deliveries policies on membership;
--   8. RPCs for invites and members (SECURITY DEFINER, fixed search_path, explicit role
--      checks, EXECUTE revoked from PUBLIC); myllo_schema_info().
-- Roles: owner = Titolare, member = Collaboratore, viewer = reserved (read only, never
-- offered: myllo_create_invite and myllo_change_role refuse it).
-- Idempotent: safe to run more than once. Document data (quote_data, quote_number,
-- revision) is never changed. Apply only after a protection branch:
-- docs/MIGRATION-RUNBOOK-004.md.
BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.workspaces (
  id text PRIMARY KEY,
  name text NOT NULL DEFAULT '' CHECK (char_length(name) <= 120),
  auto_created boolean NOT NULL DEFAULT false,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- One auto-created workspace per account; its id is deterministic ('ws_' || user_id)
-- because the client and the default trigger compute it offline. Security does not
-- depend on the id being secret (membership is checked on every row).
CREATE UNIQUE INDEX IF NOT EXISTS workspaces_auto_created_by_key
  ON public.workspaces (created_by) WHERE auto_created;

CREATE TABLE IF NOT EXISTS public.workspace_members (
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  user_id text NOT NULL,
  role text NOT NULL CHECK (role IN ('owner', 'member', 'viewer')),
  display_name text CHECK (display_name IS NULL OR char_length(display_name) <= 80),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, user_id)
);
CREATE INDEX IF NOT EXISTS workspace_members_user_idx ON public.workspace_members (user_id, workspace_id, role);

CREATE TABLE IF NOT EXISTS public.workspace_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member', 'viewer')),
  -- sha256 of the UTF-8 token text; the token itself is returned once and never stored.
  token_sha256 bytea NOT NULL UNIQUE CHECK (octet_length(token_sha256) = 32),
  label text NOT NULL DEFAULT '' CHECK (char_length(label) <= 80),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  accepted_by text,
  accepted_at timestamptz,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS workspace_invites_workspace_idx ON public.workspace_invites (workspace_id, created_at DESC);

-- Written only by the SECURITY DEFINER functions of this file (no write grant).
-- No FK to workspaces: the trail survives the deletion of a workspace (0010).
CREATE TABLE IF NOT EXISTS public.workspace_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id text NOT NULL,
  actor_id text,
  action text NOT NULL CHECK (action IN ('workspace_created', 'workspace_renamed', 'invite_created',
    'invite_revoked', 'invite_accepted', 'member_removed', 'member_left', 'role_changed', 'export')),
  target_user_id text,
  invite_id uuid,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS workspace_audit_workspace_idx ON public.workspace_audit (workspace_id, created_at DESC);

-- Server flags. Invites are switched on by the owner of the database with
--   UPDATE public.myllo_flags SET enabled = true, min_client_version = '0.0.4' WHERE name = 'invites';
-- together with a minimum client version (enforced by the client), never by a migration.
CREATE TABLE IF NOT EXISTS public.myllo_flags (
  name text PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT false,
  min_client_version text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.myllo_flags (name, enabled) VALUES ('invites', false) ON CONFLICT (name) DO NOTHING;

-- Applied migrations, read by the client through myllo_schema_info() (R-35).
-- Every later migration inserts its own row and its .down.sql deletes it.
CREATE TABLE IF NOT EXISTS public.myllo_migrations (
  version text PRIMARY KEY,
  name text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.myllo_migrations (version, name)
  SELECT '0002', 'quote_deliveries' WHERE to_regclass('public.quote_deliveries') IS NOT NULL
  ON CONFLICT (version) DO NOTHING;
INSERT INTO public.myllo_migrations (version, name)
  SELECT '0003', 'trash_and_revisions'
   WHERE EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'clients' AND column_name = 'revision')
  ON CONFLICT (version) DO NOTHING;
INSERT INTO public.myllo_migrations (version, name) VALUES ('0004', 'workspaces') ON CONFLICT (version) DO NOTHING;

ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.myllo_flags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.myllo_migrations ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 2. Helper functions
-- ---------------------------------------------------------------------------

-- Workspaces where the caller has at least p_min_role (viewer < member < owner).
-- Used by every policy as (SELECT ...)::text[]: an initplan, evaluated once per statement,
-- and workspace_id = ANY(<array>) uses the (workspace_id, ...) indexes. SECURITY DEFINER
-- so that reading workspace_members does not recurse into its own policy. VOLATILE on
-- purpose: it takes a fresh snapshot, so the WITH CHECK of the very first INSERT of a
-- new account sees the workspace that the guard trigger has just created for it (a
-- STABLE function would use the statement's snapshot and refuse that row).
CREATE OR REPLACE FUNCTION public.myllo_my_workspaces(p_min_role text DEFAULT 'viewer') RETURNS text[]
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT coalesce(array_agg(m.workspace_id), '{}'::text[])
    FROM public.workspace_members m
   WHERE m.user_id = auth.user_id()
     AND (CASE m.role WHEN 'owner' THEN 3 WHEN 'member' THEN 2 WHEN 'viewer' THEN 1 ELSE 0 END)
      >= (CASE p_min_role WHEN 'owner' THEN 3 WHEN 'member' THEN 2 WHEN 'viewer' THEN 1 ELSE 4 END)
$$;

-- Internal: the auto-created workspace of p_user_id, created (with its owner) if missing.
-- Not executable by authenticated (it would create a workspace for someone else).
CREATE OR REPLACE FUNCTION public.myllo_personal_workspace(p_user_id text) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  ws text;
BEGIN
  IF p_user_id IS NULL OR p_user_id = '' THEN
    RETURN NULL;
  END IF;
  ws := 'ws_' || p_user_id;
  INSERT INTO public.workspaces (id, name, auto_created, created_by)
  VALUES (ws, coalesce((SELECT left(s.settings ->> 'name', 120) FROM public.company_settings s
                         WHERE s.user_id = p_user_id), ''), true, p_user_id)
  ON CONFLICT DO NOTHING;
  IF FOUND THEN
    INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES (ws, p_user_id, 'owner')
    ON CONFLICT DO NOTHING;
    INSERT INTO public.workspace_audit (workspace_id, actor_id, action) VALUES (ws, p_user_id, 'workspace_created');
  END IF;
  RETURN ws;
END
$$;

-- ---------------------------------------------------------------------------
-- 3. workspace_id columns, auto-created workspaces, backfill
-- ---------------------------------------------------------------------------

ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS workspace_id text REFERENCES public.workspaces (id);
ALTER TABLE public.quotes ADD COLUMN IF NOT EXISTS workspace_id text REFERENCES public.workspaces (id);
ALTER TABLE public.company_settings ADD COLUMN IF NOT EXISTS workspace_id text REFERENCES public.workspaces (id);
ALTER TABLE public.quote_deliveries ADD COLUMN IF NOT EXISTS workspace_id text REFERENCES public.workspaces (id);

-- One auto-created workspace + owner per distinct account found in any table.
INSERT INTO public.workspaces (id, name, auto_created, created_by)
SELECT 'ws_' || u.user_id,
       coalesce((SELECT left(s.settings ->> 'name', 120) FROM public.company_settings s WHERE s.user_id = u.user_id), ''),
       true, u.user_id
  FROM (SELECT user_id FROM public.clients UNION SELECT user_id FROM public.quotes
        UNION SELECT user_id FROM public.company_settings UNION SELECT user_id FROM public.quote_deliveries) u
 WHERE u.user_id IS NOT NULL AND u.user_id <> ''
ON CONFLICT DO NOTHING;
INSERT INTO public.workspace_members (workspace_id, user_id, role)
SELECT w.id, w.created_by, 'owner' FROM public.workspaces w WHERE w.auto_created
ON CONFLICT DO NOTHING;
INSERT INTO public.workspace_audit (workspace_id, actor_id, action, details)
SELECT w.id, w.created_by, 'workspace_created', '{"by":"0004_backfill"}'::jsonb
  FROM public.workspaces w
 WHERE w.auto_created
   AND NOT EXISTS (SELECT 1 FROM public.workspace_audit a WHERE a.workspace_id = w.id AND a.action = 'workspace_created');

-- The 0003 revision triggers would bump every backfilled row (and make every write
-- queued by a client against revision N fail): disable them for the backfill only.
ALTER TABLE public.clients DISABLE TRIGGER USER;
ALTER TABLE public.quotes DISABLE TRIGGER USER;
ALTER TABLE public.company_settings DISABLE TRIGGER USER;
ALTER TABLE public.quote_deliveries DISABLE TRIGGER USER;
UPDATE public.clients SET workspace_id = 'ws_' || user_id WHERE workspace_id IS NULL;
UPDATE public.quotes SET workspace_id = 'ws_' || user_id WHERE workspace_id IS NULL;
UPDATE public.company_settings SET workspace_id = 'ws_' || user_id WHERE workspace_id IS NULL;
UPDATE public.quote_deliveries d SET workspace_id = q.workspace_id
  FROM public.quotes q WHERE q.id = d.quote_id AND d.workspace_id IS NULL;
ALTER TABLE public.clients ENABLE TRIGGER USER;
ALTER TABLE public.quotes ENABLE TRIGGER USER;
ALTER TABLE public.company_settings ENABLE TRIGGER USER;
ALTER TABLE public.quote_deliveries ENABLE TRIGGER USER;

ALTER TABLE public.clients ALTER COLUMN workspace_id SET NOT NULL;
ALTER TABLE public.quotes ALTER COLUMN workspace_id SET NOT NULL;
ALTER TABLE public.company_settings ALTER COLUMN workspace_id SET NOT NULL;
ALTER TABLE public.quote_deliveries ALTER COLUMN workspace_id SET NOT NULL;

-- Indexes for the membership policies (workspace_id first). The user_id indexes stay:
-- old builds still filter on user_id.
CREATE INDEX IF NOT EXISTS clients_workspace_created_idx ON public.clients (workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS quotes_workspace_created_idx ON public.quotes (workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS quotes_client_workspace_idx ON public.quotes (client_id, workspace_id);
CREATE INDEX IF NOT EXISTS clients_workspace_trash_idx ON public.clients (workspace_id, deleted_at) WHERE deleted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS quotes_workspace_trash_idx ON public.quotes (workspace_id, deleted_at) WHERE deleted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS quote_deliveries_workspace_quote_idx
  ON public.quote_deliveries (workspace_id, quote_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- 4. Keys: quotes -> clients on the workspace; settings one per workspace
-- ---------------------------------------------------------------------------

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'clients_id_workspace_key'
                    AND conrelid = 'public.clients'::regclass) THEN
    ALTER TABLE public.clients ADD CONSTRAINT clients_id_workspace_key UNIQUE (id, workspace_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'quotes_client_workspace_fk'
                    AND conrelid = 'public.quotes'::regclass) THEN
    ALTER TABLE public.quotes ADD CONSTRAINT quotes_client_workspace_fk
      FOREIGN KEY (client_id, workspace_id) REFERENCES public.clients (id, workspace_id)
      ON DELETE CASCADE NOT VALID;
    ALTER TABLE public.quotes VALIDATE CONSTRAINT quotes_client_workspace_fk;
  END IF;
  -- A collaborator's quote for the owner's customer has a different user_id: the old
  -- FK on (client_id, user_id) must go.
  ALTER TABLE public.quotes DROP CONSTRAINT IF EXISTS quotes_client_owner_fk;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'company_settings_workspace_key'
                    AND conrelid = 'public.company_settings'::regclass) THEN
    ALTER TABLE public.company_settings ADD CONSTRAINT company_settings_workspace_key UNIQUE (workspace_id);
  END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- 5. Guard trigger: default workspace, membership check, immutability
-- ---------------------------------------------------------------------------

-- TG_ARGV[0] = minimum role to write the table ('member', or 'owner' for settings).
-- BEFORE ROW triggers run before RLS WITH CHECK, so an INSERT without workspace_id
-- (old build, queued operation) gets the caller's auto-created workspace and passes.
-- Without a session user (database owner, webhook role, maintenance) the workspace is
-- derived from NEW.user_id and no membership check applies; for the Data API roles the
-- policies still refuse every row (they all require membership of auth.user_id()).
CREATE OR REPLACE FUNCTION public.myllo_workspace_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  uid text := auth.user_id();
  min_role text := coalesce(TG_ARGV[0], 'member');
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.workspace_id IS NULL THEN
      IF TG_TABLE_NAME = 'quote_deliveries' THEN
        -- A send record belongs to the quote's workspace, whoever sends it.
        SELECT q.workspace_id INTO NEW.workspace_id FROM public.quotes q WHERE q.id = NEW.quote_id;
      ELSE
        NEW.workspace_id := public.myllo_personal_workspace(coalesce(uid, nullif(NEW.user_id, '')));
      END IF;
    END IF;
  ELSE
    IF NEW.workspace_id IS DISTINCT FROM OLD.workspace_id THEN
      RAISE EXCEPTION 'myllo: workspace_id is immutable' USING ERRCODE = '42501';
    END IF;
    IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
      RAISE EXCEPTION 'myllo: user_id is immutable' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF uid IS NOT NULL AND NEW.workspace_id IS NOT NULL
     AND NOT NEW.workspace_id = ANY (public.myllo_my_workspaces(min_role)) THEN
    RAISE EXCEPTION 'myllo: not allowed to write in this workspace' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS myllo_clients_workspace ON public.clients;
CREATE TRIGGER myllo_clients_workspace BEFORE INSERT OR UPDATE ON public.clients
  FOR EACH ROW EXECUTE FUNCTION public.myllo_workspace_guard('member');
DROP TRIGGER IF EXISTS myllo_quotes_workspace ON public.quotes;
CREATE TRIGGER myllo_quotes_workspace BEFORE INSERT OR UPDATE ON public.quotes
  FOR EACH ROW EXECUTE FUNCTION public.myllo_workspace_guard('member');
DROP TRIGGER IF EXISTS myllo_settings_workspace ON public.company_settings;
CREATE TRIGGER myllo_settings_workspace BEFORE INSERT OR UPDATE ON public.company_settings
  FOR EACH ROW EXECUTE FUNCTION public.myllo_workspace_guard('owner');
DROP TRIGGER IF EXISTS myllo_deliveries_workspace ON public.quote_deliveries;
CREATE TRIGGER myllo_deliveries_workspace BEFORE INSERT OR UPDATE ON public.quote_deliveries
  FOR EACH ROW EXECUTE FUNCTION public.myllo_workspace_guard('member');

-- ---------------------------------------------------------------------------
-- 6. 0003 trash triggers on the workspace (bodies replaced, triggers unchanged)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.myllo_quotes_trash_stamp() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
    NEW.deleted_at := now();
  ELSIF NEW.deleted_at IS NOT NULL THEN
    NEW.deleted_at := OLD.deleted_at;
  ELSIF OLD.deleted_at IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.clients c
               WHERE c.id = NEW.client_id AND c.workspace_id = NEW.workspace_id AND c.deleted_at IS NOT NULL) THEN
      RAISE EXCEPTION 'myllo: restore the customer before its quote' USING ERRCODE = '23503';
    END IF;
    NEW.deleted_with_client := false;
  END IF;
  RETURN NEW;
END
$$;

-- Trashing a customer trashes every quote of that customer in the workspace, including
-- the ones written by other members. Runs as the caller, so RLS applies.
CREATE OR REPLACE FUNCTION public.myllo_clients_trash_cascade() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
    UPDATE public.quotes SET deleted_at = NEW.deleted_at, deleted_with_client = true
      WHERE client_id = NEW.id AND workspace_id = NEW.workspace_id AND deleted_at IS NULL;
  ELSIF NEW.deleted_at IS NULL AND OLD.deleted_at IS NOT NULL THEN
    UPDATE public.quotes SET deleted_at = NULL
      WHERE client_id = NEW.id AND workspace_id = NEW.workspace_id AND deleted_at IS NOT NULL AND deleted_with_client;
  END IF;
  RETURN NULL;
END
$$;

-- ---------------------------------------------------------------------------
-- 7. Policies: the owner policies are REPLACED in this same transaction (R-01)
-- ---------------------------------------------------------------------------

DROP POLICY IF EXISTS clients_owner_all ON public.clients;
DROP POLICY IF EXISTS quotes_owner_all ON public.quotes;
DROP POLICY IF EXISTS settings_owner_all ON public.company_settings;
DROP POLICY IF EXISTS quote_deliveries_owner_select ON public.quote_deliveries;
DROP POLICY IF EXISTS quote_deliveries_owner_insert ON public.quote_deliveries;

-- clients / quotes: every member reads; owner and member write; only the owner deletes
-- permanently (trash = UPDATE deleted_at, allowed to members). A new row is authored
-- by the caller (user_id); removing a member hides even the rows they created.
DROP POLICY IF EXISTS clients_member_select ON public.clients;
CREATE POLICY clients_member_select ON public.clients FOR SELECT TO authenticated
  USING (workspace_id = ANY ((SELECT public.myllo_my_workspaces('viewer'))::text[]));
DROP POLICY IF EXISTS clients_member_insert ON public.clients;
CREATE POLICY clients_member_insert ON public.clients FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.user_id()) AND workspace_id = ANY ((SELECT public.myllo_my_workspaces('member'))::text[]));
DROP POLICY IF EXISTS clients_member_update ON public.clients;
CREATE POLICY clients_member_update ON public.clients FOR UPDATE TO authenticated
  USING (workspace_id = ANY ((SELECT public.myllo_my_workspaces('member'))::text[]))
  WITH CHECK (workspace_id = ANY ((SELECT public.myllo_my_workspaces('member'))::text[]));
DROP POLICY IF EXISTS clients_owner_delete ON public.clients;
CREATE POLICY clients_owner_delete ON public.clients FOR DELETE TO authenticated
  USING (workspace_id = ANY ((SELECT public.myllo_my_workspaces('owner'))::text[]));

DROP POLICY IF EXISTS quotes_member_select ON public.quotes;
CREATE POLICY quotes_member_select ON public.quotes FOR SELECT TO authenticated
  USING (workspace_id = ANY ((SELECT public.myllo_my_workspaces('viewer'))::text[]));
DROP POLICY IF EXISTS quotes_member_insert ON public.quotes;
CREATE POLICY quotes_member_insert ON public.quotes FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.user_id()) AND workspace_id = ANY ((SELECT public.myllo_my_workspaces('member'))::text[]));
DROP POLICY IF EXISTS quotes_member_update ON public.quotes;
CREATE POLICY quotes_member_update ON public.quotes FOR UPDATE TO authenticated
  USING (workspace_id = ANY ((SELECT public.myllo_my_workspaces('member'))::text[]))
  WITH CHECK (workspace_id = ANY ((SELECT public.myllo_my_workspaces('member'))::text[]));
DROP POLICY IF EXISTS quotes_owner_delete ON public.quotes;
CREATE POLICY quotes_owner_delete ON public.quotes FOR DELETE TO authenticated
  USING (workspace_id = ANY ((SELECT public.myllo_my_workspaces('owner'))::text[]));

-- company_settings: members read the company data (PDF of a collaborator carries the
-- company's settings); only the owner writes.
DROP POLICY IF EXISTS settings_member_select ON public.company_settings;
CREATE POLICY settings_member_select ON public.company_settings FOR SELECT TO authenticated
  USING (workspace_id = ANY ((SELECT public.myllo_my_workspaces('viewer'))::text[]));
DROP POLICY IF EXISTS settings_owner_insert ON public.company_settings;
CREATE POLICY settings_owner_insert ON public.company_settings FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.user_id()) AND workspace_id = ANY ((SELECT public.myllo_my_workspaces('owner'))::text[]));
DROP POLICY IF EXISTS settings_owner_update ON public.company_settings;
CREATE POLICY settings_owner_update ON public.company_settings FOR UPDATE TO authenticated
  USING (workspace_id = ANY ((SELECT public.myllo_my_workspaces('owner'))::text[]))
  WITH CHECK (workspace_id = ANY ((SELECT public.myllo_my_workspaces('owner'))::text[]));
DROP POLICY IF EXISTS settings_owner_delete ON public.company_settings;
CREATE POLICY settings_owner_delete ON public.company_settings FOR DELETE TO authenticated
  USING (workspace_id = ANY ((SELECT public.myllo_my_workspaces('owner'))::text[]));

-- quote_deliveries: members read the workspace's send records; the sender (user_id =
-- caller) records a send for a quote of the same workspace. Webhook policies unchanged.
DROP POLICY IF EXISTS quote_deliveries_member_select ON public.quote_deliveries;
CREATE POLICY quote_deliveries_member_select ON public.quote_deliveries FOR SELECT TO authenticated
  USING (workspace_id = ANY ((SELECT public.myllo_my_workspaces('viewer'))::text[]));
DROP POLICY IF EXISTS quote_deliveries_member_insert ON public.quote_deliveries;
CREATE POLICY quote_deliveries_member_insert ON public.quote_deliveries FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.user_id())
    AND workspace_id = ANY ((SELECT public.myllo_my_workspaces('member'))::text[])
    AND EXISTS (SELECT 1 FROM public.quotes q
                 WHERE q.id = quote_deliveries.quote_id AND q.client_id = quote_deliveries.client_id
                   AND q.workspace_id = quote_deliveries.workspace_id)
  );

-- New tables: read-only through the Data API, writes only through the RPCs below.
DROP POLICY IF EXISTS workspaces_member_select ON public.workspaces;
CREATE POLICY workspaces_member_select ON public.workspaces FOR SELECT TO authenticated
  USING (id = ANY ((SELECT public.myllo_my_workspaces('viewer'))::text[]));
DROP POLICY IF EXISTS workspace_members_member_select ON public.workspace_members;
CREATE POLICY workspace_members_member_select ON public.workspace_members FOR SELECT TO authenticated
  USING (workspace_id = ANY ((SELECT public.myllo_my_workspaces('viewer'))::text[]));
DROP POLICY IF EXISTS workspace_invites_owner_select ON public.workspace_invites;
CREATE POLICY workspace_invites_owner_select ON public.workspace_invites FOR SELECT TO authenticated
  USING (workspace_id = ANY ((SELECT public.myllo_my_workspaces('owner'))::text[]));
DROP POLICY IF EXISTS workspace_audit_owner_select ON public.workspace_audit;
CREATE POLICY workspace_audit_owner_select ON public.workspace_audit FOR SELECT TO authenticated
  USING (workspace_id = ANY ((SELECT public.myllo_my_workspaces('owner'))::text[]));
DROP POLICY IF EXISTS myllo_flags_read ON public.myllo_flags;
CREATE POLICY myllo_flags_read ON public.myllo_flags FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS myllo_migrations_read ON public.myllo_migrations;
CREATE POLICY myllo_migrations_read ON public.myllo_migrations FOR SELECT TO authenticated USING (true);

-- Explicit grants (Neon may add default privileges on new tables: take them back).
REVOKE ALL ON public.workspaces, public.workspace_members, public.workspace_invites, public.workspace_audit,
  public.myllo_flags, public.myllo_migrations FROM PUBLIC, authenticated, anonymous;
GRANT SELECT ON public.workspaces, public.workspace_members, public.workspace_audit,
  public.myllo_flags, public.myllo_migrations TO authenticated;
GRANT SELECT (id, workspace_id, role, label, expires_at, revoked_at, accepted_by, accepted_at, created_by, created_at)
  ON public.workspace_invites TO authenticated;
-- SECURITY-REVIEW-004 S-02: the baseline tables were granted before this review and never had the
-- provider's default privileges taken back. TRUNCATE ignores RLS (one call would empty every company's
-- archive) and REFERENCES/TRIGGER are not needed by any app role; anonymous needs nothing at all.
-- SELECT/INSERT/UPDATE/DELETE for authenticated are unchanged (RLS decides the rows).
REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.clients, public.quotes, public.company_settings, public.quote_deliveries
  FROM PUBLIC, authenticated;
REVOKE ALL ON public.clients, public.quotes, public.company_settings, public.quote_deliveries FROM anonymous;
-- Send records: users only insert (0002); outcomes come from the webhook role. Without an UPDATE/DELETE
-- policy RLS already refuses every row; the grant goes too, so a future permissive policy cannot open it.
REVOKE UPDATE, DELETE ON public.quote_deliveries FROM PUBLIC, authenticated;

-- ---------------------------------------------------------------------------
-- 8. RPCs (PostgREST /rpc). Errors: 42501 = not allowed; P0001 'myllo:<code>' otherwise.
-- ---------------------------------------------------------------------------

-- Internal: display name of a workspace; an empty name falls back to the company name in
-- the workspace's settings (the auto-created workspace is often created before them).
CREATE OR REPLACE FUNCTION public.myllo_workspace_name(p_workspace_id text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT coalesce(nullif(w.name, ''),
                  (SELECT left(s.settings ->> 'name', 120) FROM public.company_settings s WHERE s.workspace_id = w.id), '')
    FROM public.workspaces w WHERE w.id = p_workspace_id
$$;

-- The caller's auto-created workspace, created if missing (first login of a new account).
CREATE OR REPLACE FUNCTION public.myllo_ensure_workspace() RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  uid text := auth.user_id();
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'myllo:not_authenticated' USING ERRCODE = '42501';
  END IF;
  RETURN public.myllo_personal_workspace(uid);
END
$$;

-- Workspaces of the caller with role and member count (menu «Cambia impresa», useRole,
-- «Creato da» only when member_count >= 2).
CREATE OR REPLACE FUNCTION public.myllo_list_my_workspaces()
RETURNS TABLE (workspace_id text, name text, role text, auto_created boolean, member_count integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT w.id, public.myllo_workspace_name(w.id), m.role, w.auto_created,
         (SELECT count(*)::integer FROM public.workspace_members x WHERE x.workspace_id = w.id)
    FROM public.workspace_members m
    JOIN public.workspaces w ON w.id = m.workspace_id
   WHERE m.user_id = auth.user_id()
   ORDER BY w.auto_created DESC, w.created_at
$$;

CREATE OR REPLACE FUNCTION public.myllo_schema_info() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT jsonb_build_object(
    'migrations', coalesce((SELECT jsonb_agg(m.version ORDER BY m.version) FROM public.myllo_migrations m), '[]'::jsonb),
    'flags', coalesce((SELECT jsonb_object_agg(f.name, jsonb_build_object('enabled', f.enabled, 'min_client_version', f.min_client_version))
                         FROM public.myllo_flags f), '{}'::jsonb))
$$;

-- Internal: raise unless the caller has p_min_role in p_workspace_id.
CREATE OR REPLACE FUNCTION public.myllo_require_role(p_workspace_id text, p_min_role text) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  uid text := auth.user_id();
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'myllo:not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_workspace_id IS NULL OR NOT p_workspace_id = ANY (public.myllo_my_workspaces(p_min_role)) THEN
    RAISE EXCEPTION 'myllo:forbidden' USING ERRCODE = '42501';
  END IF;
  RETURN uid;
END
$$;

CREATE OR REPLACE FUNCTION public.myllo_invites_enabled() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT coalesce((SELECT f.enabled FROM public.myllo_flags f WHERE f.name = 'invites'), false)
$$;

-- Owner only. Returns the token ONCE (only its sha256 is stored). TTL 1..168 hours
-- (default 7 days), single use, revocable, at most 20 active invites per workspace.
-- Link: https://myllo.tyave.com/#/invito/<token>.
CREATE OR REPLACE FUNCTION public.myllo_create_invite(p_workspace_id text, p_label text DEFAULT '',
  p_ttl_hours integer DEFAULT 168, p_role text DEFAULT 'member')
RETURNS TABLE (invite_id uuid, token text, expires_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  uid text;
  raw bytea;
  tok text;
  inv public.workspace_invites%ROWTYPE;
BEGIN
  IF NOT public.myllo_invites_enabled() THEN
    RAISE EXCEPTION 'myllo:invites_disabled';
  END IF;
  uid := public.myllo_require_role(p_workspace_id, 'owner');
  IF p_role IS DISTINCT FROM 'member' THEN
    RAISE EXCEPTION 'myllo:role_not_allowed';
  END IF;
  IF p_ttl_hours IS NULL OR p_ttl_hours < 1 OR p_ttl_hours > 168 THEN
    RAISE EXCEPTION 'myllo:invalid_ttl';
  END IF;
  PERFORM 1 FROM public.workspaces w WHERE w.id = p_workspace_id FOR UPDATE;
  IF (SELECT count(*) FROM public.workspace_invites i
       WHERE i.workspace_id = p_workspace_id AND i.revoked_at IS NULL AND i.accepted_at IS NULL
         AND i.expires_at > now()) >= 20 THEN
    RAISE EXCEPTION 'myllo:too_many_invites';
  END IF;
  -- 32 bytes from two v4 UUIDs (pg_strong_random, 244 random bits; no pgcrypto needed).
  raw := decode(replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), 'hex');
  tok := rtrim(translate(encode(raw, 'base64'), '+/', '-_'), '=');
  INSERT INTO public.workspace_invites (workspace_id, role, token_sha256, label, expires_at, created_by)
  VALUES (p_workspace_id, 'member', sha256(convert_to(tok, 'UTF8')), left(coalesce(btrim(p_label), ''), 80),
          now() + make_interval(hours => p_ttl_hours), uid)
  RETURNING * INTO inv;
  INSERT INTO public.workspace_audit (workspace_id, actor_id, action, invite_id, details)
  VALUES (p_workspace_id, uid, 'invite_created', inv.id, jsonb_build_object('label', inv.label, 'expires_at', inv.expires_at));
  invite_id := inv.id; token := tok; expires_at := inv.expires_at;
  RETURN NEXT;
END
$$;

-- What the invited person sees before accepting. Does not consume the invite.
-- status: valid | expired | revoked | used | already_member.
CREATE OR REPLACE FUNCTION public.myllo_invite_preview(p_token text)
RETURNS TABLE (workspace_id text, workspace_name text, label text, role text, expires_at timestamptz, status text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  uid text := auth.user_id();
  inv public.workspace_invites%ROWTYPE;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'myllo:not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF NOT public.myllo_invites_enabled() THEN
    RAISE EXCEPTION 'myllo:invites_disabled';
  END IF;
  SELECT * INTO inv FROM public.workspace_invites i WHERE i.token_sha256 = sha256(convert_to(coalesce(p_token, ''), 'UTF8'));
  IF NOT FOUND THEN
    RAISE EXCEPTION 'myllo:invite_not_found';
  END IF;
  workspace_id := inv.workspace_id;
  workspace_name := public.myllo_workspace_name(inv.workspace_id);
  label := inv.label; role := inv.role; expires_at := inv.expires_at;
  status := CASE
    WHEN inv.accepted_at IS NOT NULL THEN 'used'
    WHEN inv.revoked_at IS NOT NULL THEN 'revoked'
    WHEN inv.expires_at <= now() THEN 'expired'
    WHEN EXISTS (SELECT 1 FROM public.workspace_members m WHERE m.workspace_id = inv.workspace_id AND m.user_id = uid)
      THEN 'already_member'
    ELSE 'valid' END;
  RETURN NEXT;
END
$$;

-- Single use: the row is locked, so two people opening the same link cannot both join.
-- Returns the workspace id. An existing member does not consume the invite.
CREATE OR REPLACE FUNCTION public.myllo_accept_invite(p_token text, p_display_name text DEFAULT NULL) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  uid text := auth.user_id();
  inv public.workspace_invites%ROWTYPE;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'myllo:not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF NOT public.myllo_invites_enabled() THEN
    RAISE EXCEPTION 'myllo:invites_disabled';
  END IF;
  SELECT * INTO inv FROM public.workspace_invites i
   WHERE i.token_sha256 = sha256(convert_to(coalesce(p_token, ''), 'UTF8')) FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'myllo:invite_not_found';
  ELSIF inv.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'myllo:invite_used';
  ELSIF inv.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'myllo:invite_revoked';
  ELSIF inv.expires_at <= now() THEN
    RAISE EXCEPTION 'myllo:invite_expired';
  ELSIF EXISTS (SELECT 1 FROM public.workspace_members m WHERE m.workspace_id = inv.workspace_id AND m.user_id = uid) THEN
    RAISE EXCEPTION 'myllo:already_member';
  ELSIF inv.role NOT IN ('member') THEN
    RAISE EXCEPTION 'myllo:role_not_allowed';
  END IF;
  -- The invited person keeps their own auto-created workspace as well.
  PERFORM public.myllo_personal_workspace(uid);
  INSERT INTO public.workspace_members (workspace_id, user_id, role, display_name)
  VALUES (inv.workspace_id, uid, inv.role, nullif(left(btrim(coalesce(p_display_name, '')), 80), ''));
  UPDATE public.workspace_invites SET accepted_by = uid, accepted_at = now() WHERE id = inv.id;
  INSERT INTO public.workspace_audit (workspace_id, actor_id, action, target_user_id, invite_id, details)
  VALUES (inv.workspace_id, uid, 'invite_accepted', uid, inv.id, jsonb_build_object('label', inv.label, 'role', inv.role));
  RETURN inv.workspace_id;
END
$$;

-- Owner only. Revoking an invite already used or revoked is a no-op returning false.
CREATE OR REPLACE FUNCTION public.myllo_revoke_invite(p_invite_id uuid) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  uid text;
  inv public.workspace_invites%ROWTYPE;
BEGIN
  SELECT * INTO inv FROM public.workspace_invites i WHERE i.id = p_invite_id FOR UPDATE;
  -- Same answer for "does not exist" and "not yours": no oracle on invite ids.
  uid := public.myllo_require_role(inv.workspace_id, 'owner');
  IF inv.revoked_at IS NOT NULL OR inv.accepted_at IS NOT NULL THEN
    RETURN false;
  END IF;
  UPDATE public.workspace_invites SET revoked_at = now() WHERE id = inv.id;
  INSERT INTO public.workspace_audit (workspace_id, actor_id, action, invite_id)
  VALUES (inv.workspace_id, uid, 'invite_revoked', inv.id);
  RETURN true;
END
$$;

-- Internal: refuse to leave the workspace without an owner, or to take the auto-created
-- workspace away from the account it belongs to.
CREATE OR REPLACE FUNCTION public.myllo_assert_member_removable(p_workspace_id text, p_user_id text, p_new_role text)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  current_role_ text;
BEGIN
  PERFORM 1 FROM public.workspaces w WHERE w.id = p_workspace_id FOR UPDATE;
  SELECT m.role INTO current_role_ FROM public.workspace_members m
   WHERE m.workspace_id = p_workspace_id AND m.user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'myllo:member_not_found';
  END IF;
  IF EXISTS (SELECT 1 FROM public.workspaces w WHERE w.id = p_workspace_id AND w.auto_created AND w.created_by = p_user_id) THEN
    RAISE EXCEPTION 'myllo:workspace_creator';
  END IF;
  IF current_role_ = 'owner' AND p_new_role IS DISTINCT FROM 'owner'
     AND (SELECT count(*) FROM public.workspace_members m WHERE m.workspace_id = p_workspace_id AND m.role = 'owner') <= 1 THEN
    RAISE EXCEPTION 'myllo:last_owner';
  END IF;
END
$$;

-- Owner only: «Togli accesso». Effective immediately (RLS); the rows the person wrote
-- stay in the workspace.
CREATE OR REPLACE FUNCTION public.myllo_remove_member(p_workspace_id text, p_user_id text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  uid text;
BEGIN
  uid := public.myllo_require_role(p_workspace_id, 'owner');
  IF p_user_id = uid THEN
    RAISE EXCEPTION 'myllo:use_leave';
  END IF;
  PERFORM public.myllo_assert_member_removable(p_workspace_id, p_user_id, NULL);
  DELETE FROM public.workspace_members WHERE workspace_id = p_workspace_id AND user_id = p_user_id;
  INSERT INTO public.workspace_audit (workspace_id, actor_id, action, target_user_id)
  VALUES (p_workspace_id, uid, 'member_removed', p_user_id);
END
$$;

-- Any member: «Esci dall'impresa». The last owner and the creator cannot leave.
CREATE OR REPLACE FUNCTION public.myllo_leave_workspace(p_workspace_id text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  uid text;
BEGIN
  uid := public.myllo_require_role(p_workspace_id, 'viewer');
  PERFORM public.myllo_assert_member_removable(p_workspace_id, uid, NULL);
  DELETE FROM public.workspace_members WHERE workspace_id = p_workspace_id AND user_id = uid;
  INSERT INTO public.workspace_audit (workspace_id, actor_id, action, target_user_id)
  VALUES (p_workspace_id, uid, 'member_left', uid);
END
$$;

-- Owner only. Roles offered: owner (Titolare) and member (Collaboratore); viewer refused.
CREATE OR REPLACE FUNCTION public.myllo_change_role(p_workspace_id text, p_user_id text, p_role text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  uid text;
  old_role text;
BEGIN
  uid := public.myllo_require_role(p_workspace_id, 'owner');
  IF p_role IS NULL OR p_role NOT IN ('owner', 'member') THEN
    RAISE EXCEPTION 'myllo:role_not_allowed';
  END IF;
  SELECT m.role INTO old_role FROM public.workspace_members m WHERE m.workspace_id = p_workspace_id AND m.user_id = p_user_id;
  IF old_role IS NOT DISTINCT FROM p_role THEN
    RETURN;
  END IF;
  PERFORM public.myllo_assert_member_removable(p_workspace_id, p_user_id, p_role);
  UPDATE public.workspace_members SET role = p_role WHERE workspace_id = p_workspace_id AND user_id = p_user_id;
  INSERT INTO public.workspace_audit (workspace_id, actor_id, action, target_user_id, details)
  VALUES (p_workspace_id, uid, 'role_changed', p_user_id, jsonb_build_object('from', old_role, 'to', p_role));
END
$$;

-- Owner only.
CREATE OR REPLACE FUNCTION public.myllo_rename_workspace(p_workspace_id text, p_name text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  uid text;
BEGIN
  uid := public.myllo_require_role(p_workspace_id, 'owner');
  UPDATE public.workspaces SET name = left(btrim(coalesce(p_name, '')), 120) WHERE id = p_workspace_id;
  INSERT INTO public.workspace_audit (workspace_id, actor_id, action, details)
  VALUES (p_workspace_id, uid, 'workspace_renamed', jsonb_build_object('name', left(btrim(coalesce(p_name, '')), 120)));
END
$$;

-- Any member: trail of an export (honesty: RLS cannot stop a reader from copying data;
-- «export only for the Titolare» is UI plus this audit record).
CREATE OR REPLACE FUNCTION public.myllo_record_export(p_workspace_id text, p_kind text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  uid text;
BEGIN
  uid := public.myllo_require_role(p_workspace_id, 'viewer');
  INSERT INTO public.workspace_audit (workspace_id, actor_id, action, details)
  VALUES (p_workspace_id, uid, 'export', jsonb_build_object('kind', left(coalesce(p_kind, ''), 40)));
END
$$;

-- Privileges: nothing for PUBLIC/anonymous; internal helpers for nobody but the owner.
REVOKE ALL ON FUNCTION public.myllo_my_workspaces(text) FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.myllo_personal_workspace(text) FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.myllo_workspace_guard() FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.myllo_require_role(text, text) FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.myllo_invites_enabled() FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.myllo_workspace_name(text) FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.myllo_assert_member_removable(text, text, text) FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.myllo_ensure_workspace() FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.myllo_list_my_workspaces() FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.myllo_schema_info() FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.myllo_create_invite(text, text, integer, text) FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.myllo_invite_preview(text) FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.myllo_accept_invite(text, text) FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.myllo_revoke_invite(uuid) FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.myllo_remove_member(text, text) FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.myllo_leave_workspace(text) FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.myllo_change_role(text, text, text) FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.myllo_rename_workspace(text, text) FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.myllo_record_export(text, text) FROM PUBLIC, anonymous;
-- The policies call myllo_my_workspaces as the caller: authenticated needs EXECUTE.
GRANT EXECUTE ON FUNCTION public.myllo_my_workspaces(text), public.myllo_ensure_workspace(),
  public.myllo_list_my_workspaces(), public.myllo_schema_info(),
  public.myllo_create_invite(text, text, integer, text), public.myllo_invite_preview(text),
  public.myllo_accept_invite(text, text), public.myllo_revoke_invite(uuid),
  public.myllo_remove_member(text, text), public.myllo_leave_workspace(text),
  public.myllo_change_role(text, text, text), public.myllo_rename_workspace(text, text),
  public.myllo_record_export(text, text)
  TO authenticated;

COMMIT;
