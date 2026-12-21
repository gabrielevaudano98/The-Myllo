-- STUB DI TEST (vedi 0004_workspaces.stub.sql). Non è una migrazione.
BEGIN;
DROP TRIGGER IF EXISTS myllo_quotes_workspace_default ON public.quotes;
DROP TRIGGER IF EXISTS myllo_clients_workspace_default ON public.clients;
DROP FUNCTION IF EXISTS public.myllo_stub_workspace_default();
ALTER TABLE public.quotes DROP COLUMN IF EXISTS workspace_id;
ALTER TABLE public.clients DROP COLUMN IF EXISTS workspace_id;
DROP TABLE IF EXISTS public.workspace_members;
DROP TABLE IF EXISTS public.workspaces;
COMMIT;
