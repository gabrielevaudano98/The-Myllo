-- Reverts 0003_trash_and_revisions.sql. Non-destructive for documents: rows
-- that were in the trash are NOT deleted; once deleted_at is dropped they are
-- live again and reappear in the archive of every build. To discard them
-- instead, empty the trash from the app (or run the purge in docs/DELETION.md)
-- BEFORE running this file. Revision numbers are dropped (builds fall back to
-- the client-side content check).
BEGIN;

DROP TRIGGER IF EXISTS myllo_clients_trash_cascade ON public.clients;
DROP TRIGGER IF EXISTS myllo_quotes_trash_stamp ON public.quotes;
DROP TRIGGER IF EXISTS myllo_clients_trash_stamp ON public.clients;
DROP TRIGGER IF EXISTS myllo_settings_revision ON public.company_settings;
DROP TRIGGER IF EXISTS myllo_quotes_revision ON public.quotes;
DROP TRIGGER IF EXISTS myllo_clients_revision ON public.clients;

DROP FUNCTION IF EXISTS public.myllo_clients_trash_cascade();
DROP FUNCTION IF EXISTS public.myllo_quotes_trash_stamp();
DROP FUNCTION IF EXISTS public.myllo_clients_trash_stamp();
DROP FUNCTION IF EXISTS public.myllo_bump_revision();

DROP INDEX IF EXISTS public.quotes_user_trash_idx;
DROP INDEX IF EXISTS public.clients_user_trash_idx;

ALTER TABLE public.quotes DROP COLUMN IF EXISTS deleted_with_client;
ALTER TABLE public.quotes DROP COLUMN IF EXISTS deleted_at;
ALTER TABLE public.clients DROP COLUMN IF EXISTS deleted_at;
ALTER TABLE public.company_settings DROP COLUMN IF EXISTS revision;
ALTER TABLE public.quotes DROP COLUMN IF EXISTS revision;
ALTER TABLE public.clients DROP COLUMN IF EXISTS revision;

COMMIT;
