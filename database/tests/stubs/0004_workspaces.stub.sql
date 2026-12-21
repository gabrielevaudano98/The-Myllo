-- STUB DI TEST, NON E' UNA MIGRAZIONE. Non copiarlo in database/migrations/.
-- Serve solo a provare la 0005 (P1-C) finché la vera 0004_workspaces (P1-A, ADR 0011) non è unita.
-- Riproduce soltanto i nomi che la 0005 usa: workspaces(id), workspace_members(workspace_id, user_id, role),
-- clients.workspace_id, quotes.workspace_id con backfill 'ws_' || user_id e un default all'inserimento.
-- Le policy restano quelle per user_id dello schema di base: la membership vera è compito della 0004.
-- Uso locale: scripts in /tmp copiano il repository, mettono questo file come 0004_workspaces.sql e lanciano
-- scripts/verify-migrations.sh (vedi il report di P1-C). Quando la 0004 vera c'è, questo file si elimina.
BEGIN;
CREATE TABLE IF NOT EXISTS public.workspaces (
  id text PRIMARY KEY,
  name text NOT NULL DEFAULT '',
  auto_created boolean NOT NULL DEFAULT false,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.workspace_members (
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  user_id text NOT NULL,
  role text NOT NULL CHECK (role IN ('owner', 'member', 'viewer')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, user_id)
);
ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_members ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_members_self ON public.workspace_members;
CREATE POLICY workspace_members_self ON public.workspace_members FOR SELECT TO authenticated USING (user_id = auth.user_id()::text);
GRANT SELECT ON public.workspaces, public.workspace_members TO authenticated;

ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS workspace_id text REFERENCES public.workspaces (id);
ALTER TABLE public.quotes ADD COLUMN IF NOT EXISTS workspace_id text REFERENCES public.workspaces (id);
INSERT INTO public.workspaces (id, auto_created, created_by)
  SELECT DISTINCT 'ws_' || user_id, true, user_id FROM (SELECT user_id FROM public.clients UNION SELECT user_id FROM public.quotes) u
  ON CONFLICT (id) DO NOTHING;
INSERT INTO public.workspace_members (workspace_id, user_id, role)
  SELECT id, created_by, 'owner' FROM public.workspaces WHERE auto_created ON CONFLICT DO NOTHING;
-- Il backfill non è una modifica dell'utente: niente incremento della revision tecnica (0003).
ALTER TABLE public.clients DISABLE TRIGGER USER;
ALTER TABLE public.quotes DISABLE TRIGGER USER;
UPDATE public.clients SET workspace_id = 'ws_' || user_id WHERE workspace_id IS NULL;
UPDATE public.quotes SET workspace_id = 'ws_' || user_id WHERE workspace_id IS NULL;
ALTER TABLE public.clients ENABLE TRIGGER USER;
ALTER TABLE public.quotes ENABLE TRIGGER USER;

CREATE OR REPLACE FUNCTION public.myllo_stub_workspace_default() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NEW.workspace_id IS NULL THEN
    NEW.workspace_id := 'ws_' || NEW.user_id;
    INSERT INTO public.workspaces (id, auto_created, created_by) VALUES (NEW.workspace_id, true, NEW.user_id) ON CONFLICT DO NOTHING;
    INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES (NEW.workspace_id, NEW.user_id, 'owner') ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.myllo_stub_workspace_default() FROM PUBLIC;
DROP TRIGGER IF EXISTS myllo_clients_workspace_default ON public.clients;
CREATE TRIGGER myllo_clients_workspace_default BEFORE INSERT ON public.clients FOR EACH ROW EXECUTE FUNCTION public.myllo_stub_workspace_default();
DROP TRIGGER IF EXISTS myllo_quotes_workspace_default ON public.quotes;
CREATE TRIGGER myllo_quotes_workspace_default BEFORE INSERT ON public.quotes FOR EACH ROW EXECUTE FUNCTION public.myllo_stub_workspace_default();
COMMIT;
