-- TEST ONLY. Minimal stand-in for 0004 (ADR 0011), used by verify-migrations.sh
-- only while database/migrations has no 0004_*.sql, so that 0006 can be tested
-- alone. Never applied anywhere else; delete once 0004 is merged.
BEGIN;
CREATE TABLE IF NOT EXISTS public.workspaces (
  id text PRIMARY KEY, name text NOT NULL DEFAULT '', auto_created boolean NOT NULL DEFAULT false, created_by text NOT NULL);
CREATE TABLE IF NOT EXISTS public.workspace_members (
  workspace_id text NOT NULL REFERENCES public.workspaces (id), user_id text NOT NULL,
  role text NOT NULL CHECK (role IN ('owner', 'member', 'viewer')), PRIMARY KEY (workspace_id, user_id));
ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS workspace_id text;
ALTER TABLE public.quotes ADD COLUMN IF NOT EXISTS workspace_id text;
CREATE OR REPLACE FUNCTION public.myllo_my_workspaces(min_role text) RETURNS SETOF text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT m.workspace_id FROM public.workspace_members m
   WHERE m.user_id = auth.user_id()
     AND array_position(ARRAY['viewer','member','owner'], m.role) >= array_position(ARRAY['viewer','member','owner'], min_role)
$$;
REVOKE EXECUTE ON FUNCTION public.myllo_my_workspaces(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.myllo_my_workspaces(text) TO authenticated;
DROP POLICY IF EXISTS stub_clients_member ON public.clients;
CREATE POLICY stub_clients_member ON public.clients FOR SELECT TO authenticated USING (workspace_id IN (SELECT public.myllo_my_workspaces('viewer')));
DROP POLICY IF EXISTS stub_quotes_member ON public.quotes;
CREATE POLICY stub_quotes_member ON public.quotes FOR SELECT TO authenticated USING (workspace_id IN (SELECT public.myllo_my_workspaces('viewer')));
COMMIT;
