-- DISTRUTTIVO: elimina imprese, collaboratori, inviti e registro audit (workspaces,
-- workspace_members, workspace_invites, workspace_audit, myllo_flags, myllo_migrations).
-- I collaboratori perdono subito l'accesso. Clienti, preventivi, impostazioni e invii
-- NON vengono cancellati: le righe scritte da un collaboratore tornano al Titolare
-- (user_id := creatore dell'impresa creata in automatico), così la FK composta
-- quotes(client_id, user_id) e le policy *_owner_all del baseline tornano valide.
-- Valido solo entro la finestra di verifica (ADR 0011 §4); dopo, solo roll-forward
-- con branch di protezione (docs/MIGRATION-RUNBOOK-004.md).
-- Reverts 0004_workspaces.sql to the post-0003 state.
BEGIN;

-- Triggers and policies that reference workspace_id go first.
DROP TRIGGER IF EXISTS myllo_clients_workspace ON public.clients;
DROP TRIGGER IF EXISTS myllo_quotes_workspace ON public.quotes;
DROP TRIGGER IF EXISTS myllo_settings_workspace ON public.company_settings;
DROP TRIGGER IF EXISTS myllo_deliveries_workspace ON public.quote_deliveries;

DROP POLICY IF EXISTS clients_member_select ON public.clients;
DROP POLICY IF EXISTS clients_member_insert ON public.clients;
DROP POLICY IF EXISTS clients_member_update ON public.clients;
DROP POLICY IF EXISTS clients_owner_delete ON public.clients;
DROP POLICY IF EXISTS quotes_member_select ON public.quotes;
DROP POLICY IF EXISTS quotes_member_insert ON public.quotes;
DROP POLICY IF EXISTS quotes_member_update ON public.quotes;
DROP POLICY IF EXISTS quotes_owner_delete ON public.quotes;
DROP POLICY IF EXISTS settings_member_select ON public.company_settings;
DROP POLICY IF EXISTS settings_owner_insert ON public.company_settings;
DROP POLICY IF EXISTS settings_owner_update ON public.company_settings;
DROP POLICY IF EXISTS settings_owner_delete ON public.company_settings;
DROP POLICY IF EXISTS quote_deliveries_member_select ON public.quote_deliveries;
DROP POLICY IF EXISTS quote_deliveries_member_insert ON public.quote_deliveries;

-- Rows written by a collaborator go back to the Titolare of their workspace, without
-- bumping revisions (no document value changes).
DO $$
BEGIN
  IF to_regclass('public.workspaces') IS NOT NULL
     AND EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'clients' AND column_name = 'workspace_id') THEN
    ALTER TABLE public.clients DISABLE TRIGGER USER;
    ALTER TABLE public.quotes DISABLE TRIGGER USER;
    ALTER TABLE public.quote_deliveries DISABLE TRIGGER USER;
    UPDATE public.clients c SET user_id = w.created_by
      FROM public.workspaces w WHERE w.id = c.workspace_id AND c.user_id <> w.created_by;
    UPDATE public.quotes q SET user_id = w.created_by
      FROM public.workspaces w WHERE w.id = q.workspace_id AND q.user_id <> w.created_by;
    UPDATE public.quote_deliveries d SET user_id = q.user_id
      FROM public.quotes q WHERE q.id = d.quote_id AND d.user_id <> q.user_id;
    ALTER TABLE public.clients ENABLE TRIGGER USER;
    ALTER TABLE public.quotes ENABLE TRIGGER USER;
    ALTER TABLE public.quote_deliveries ENABLE TRIGGER USER;
  END IF;
END
$$;

-- Keys back on user_id.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'quotes_client_owner_fk'
                    AND conrelid = 'public.quotes'::regclass) THEN
    ALTER TABLE public.quotes ADD CONSTRAINT quotes_client_owner_fk
      FOREIGN KEY (client_id, user_id) REFERENCES public.clients (id, user_id) ON DELETE CASCADE NOT VALID;
    ALTER TABLE public.quotes VALIDATE CONSTRAINT quotes_client_owner_fk;
  END IF;
END
$$;
ALTER TABLE public.quotes DROP CONSTRAINT IF EXISTS quotes_client_workspace_fk;
ALTER TABLE public.clients DROP CONSTRAINT IF EXISTS clients_id_workspace_key;
ALTER TABLE public.company_settings DROP CONSTRAINT IF EXISTS company_settings_workspace_key;

-- 0003 trash functions, as 0003 defined them.
CREATE OR REPLACE FUNCTION public.myllo_quotes_trash_stamp() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
    NEW.deleted_at := now();
  ELSIF NEW.deleted_at IS NOT NULL THEN
    NEW.deleted_at := OLD.deleted_at;
  ELSIF OLD.deleted_at IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.clients c
               WHERE c.id = NEW.client_id AND c.user_id = NEW.user_id AND c.deleted_at IS NOT NULL) THEN
      RAISE EXCEPTION 'myllo: restore the customer before its quote' USING ERRCODE = '23503';
    END IF;
    NEW.deleted_with_client := false;
  END IF;
  RETURN NEW;
END
$$;

CREATE OR REPLACE FUNCTION public.myllo_clients_trash_cascade() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
    UPDATE public.quotes SET deleted_at = NEW.deleted_at, deleted_with_client = true
      WHERE client_id = NEW.id AND user_id = NEW.user_id AND deleted_at IS NULL;
  ELSIF NEW.deleted_at IS NULL AND OLD.deleted_at IS NOT NULL THEN
    UPDATE public.quotes SET deleted_at = NULL
      WHERE client_id = NEW.id AND user_id = NEW.user_id AND deleted_at IS NOT NULL AND deleted_with_client;
  END IF;
  RETURN NULL;
END
$$;

-- Baseline and 0002 policies.
DROP POLICY IF EXISTS clients_owner_all ON public.clients;
CREATE POLICY clients_owner_all ON public.clients
  FOR ALL TO authenticated
  USING (user_id = auth.user_id()::text)
  WITH CHECK (user_id = auth.user_id()::text);
DROP POLICY IF EXISTS quotes_owner_all ON public.quotes;
CREATE POLICY quotes_owner_all ON public.quotes
  FOR ALL TO authenticated
  USING (user_id = auth.user_id()::text)
  WITH CHECK (user_id = auth.user_id()::text);
DROP POLICY IF EXISTS settings_owner_all ON public.company_settings;
CREATE POLICY settings_owner_all ON public.company_settings
  FOR ALL TO authenticated
  USING (user_id = auth.user_id()::text)
  WITH CHECK (user_id = auth.user_id()::text);
DROP POLICY IF EXISTS quote_deliveries_owner_select ON public.quote_deliveries;
CREATE POLICY quote_deliveries_owner_select ON public.quote_deliveries
  FOR SELECT TO authenticated
  USING (user_id = auth.user_id()::text);
DROP POLICY IF EXISTS quote_deliveries_owner_insert ON public.quote_deliveries;
CREATE POLICY quote_deliveries_owner_insert ON public.quote_deliveries
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.user_id()::text
    AND EXISTS (
      SELECT 1 FROM public.quotes q
      WHERE q.id = quote_id AND q.client_id = quote_deliveries.client_id AND q.user_id = auth.user_id()::text
    )
  );

-- Columns (their indexes and FKs to workspaces go with them).
ALTER TABLE public.quote_deliveries DROP COLUMN IF EXISTS workspace_id;
ALTER TABLE public.company_settings DROP COLUMN IF EXISTS workspace_id;
ALTER TABLE public.quotes DROP COLUMN IF EXISTS workspace_id;
ALTER TABLE public.clients DROP COLUMN IF EXISTS workspace_id;

DROP FUNCTION IF EXISTS public.myllo_record_export(text, text);
DROP FUNCTION IF EXISTS public.myllo_rename_workspace(text, text);
DROP FUNCTION IF EXISTS public.myllo_change_role(text, text, text);
DROP FUNCTION IF EXISTS public.myllo_leave_workspace(text);
DROP FUNCTION IF EXISTS public.myllo_remove_member(text, text);
DROP FUNCTION IF EXISTS public.myllo_assert_member_removable(text, text, text);
DROP FUNCTION IF EXISTS public.myllo_revoke_invite(uuid);
DROP FUNCTION IF EXISTS public.myllo_accept_invite(text, text);
DROP FUNCTION IF EXISTS public.myllo_invite_preview(text);
DROP FUNCTION IF EXISTS public.myllo_create_invite(text, text, integer, text);
DROP FUNCTION IF EXISTS public.myllo_invites_enabled();
DROP FUNCTION IF EXISTS public.myllo_workspace_name(text);
DROP FUNCTION IF EXISTS public.myllo_require_role(text, text);
DROP FUNCTION IF EXISTS public.myllo_schema_info();
DROP FUNCTION IF EXISTS public.myllo_list_my_workspaces();
DROP FUNCTION IF EXISTS public.myllo_ensure_workspace();
DROP FUNCTION IF EXISTS public.myllo_workspace_guard();
DROP FUNCTION IF EXISTS public.myllo_personal_workspace(text);

DROP TABLE IF EXISTS public.myllo_migrations;
DROP TABLE IF EXISTS public.myllo_flags;
DROP TABLE IF EXISTS public.workspace_audit;
DROP TABLE IF EXISTS public.workspace_invites;
DROP TABLE IF EXISTS public.workspace_members;
DROP TABLE IF EXISTS public.workspaces;
-- Last: the workspace tables' policies used it.
DROP FUNCTION IF EXISTS public.myllo_my_workspaces(text);

COMMIT;
