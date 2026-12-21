-- 0003: recoverable trash (#50) and server-enforced revisions (#30).
-- Additive only: new nullable/defaulted columns, partial indexes, triggers.
-- No existing value is changed: existing rows get revision = 1 and are live
-- (deleted_at NULL). RLS policies and grants are unchanged (table-level grants
-- cover the new columns). Idempotent: safe to run more than once.
-- Apply only after a backup/branch; see docs/DELETION.md and docs/CONCURRENCY.md.
BEGIN;

-- Revision: incremented by the database on every UPDATE, never by the client.
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS revision bigint NOT NULL DEFAULT 1;
ALTER TABLE public.quotes ADD COLUMN IF NOT EXISTS revision bigint NOT NULL DEFAULT 1;
ALTER TABLE public.company_settings ADD COLUMN IF NOT EXISTS revision bigint NOT NULL DEFAULT 1;

-- Trash: a row with deleted_at is in "Eliminati". Quotes trashed together with
-- their customer carry deleted_with_client, so restoring the customer brings
-- back exactly those quotes (not the ones deleted on their own before).
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE public.quotes ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE public.quotes ADD COLUMN IF NOT EXISTS deleted_with_client boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS clients_user_trash_idx ON public.clients (user_id, deleted_at) WHERE deleted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS quotes_user_trash_idx ON public.quotes (user_id, deleted_at) WHERE deleted_at IS NOT NULL;

-- Every write bumps the revision: a write conditioned on revision = <expected>
-- (PostgREST filter revision=eq.N) affects 0 rows once anyone else wrote.
CREATE OR REPLACE FUNCTION public.myllo_bump_revision() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.revision := 1;
  ELSE
    NEW.revision := OLD.revision + 1;
  END IF;
  RETURN NEW;
END
$$;

-- Trash stamp: the server clock decides when an item entered the trash (the
-- retention counts from it); an item already in the trash keeps its date.
CREATE OR REPLACE FUNCTION public.myllo_clients_trash_stamp() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
    NEW.deleted_at := now();
  ELSIF NEW.deleted_at IS NOT NULL THEN
    NEW.deleted_at := OLD.deleted_at;
  END IF;
  RETURN NEW;
END
$$;

-- Quotes: same stamp; a quote cannot be restored while its customer is in the
-- trash (it would be a hidden orphan). Restoring clears deleted_with_client.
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

-- Moving a customer to (or out of) the trash moves its quotes in the same
-- statement: no orphan, no partial state. Runs as the caller, so RLS applies.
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

DROP TRIGGER IF EXISTS myllo_clients_revision ON public.clients;
CREATE TRIGGER myllo_clients_revision BEFORE INSERT OR UPDATE ON public.clients
  FOR EACH ROW EXECUTE FUNCTION public.myllo_bump_revision();
DROP TRIGGER IF EXISTS myllo_quotes_revision ON public.quotes;
CREATE TRIGGER myllo_quotes_revision BEFORE INSERT OR UPDATE ON public.quotes
  FOR EACH ROW EXECUTE FUNCTION public.myllo_bump_revision();
DROP TRIGGER IF EXISTS myllo_settings_revision ON public.company_settings;
CREATE TRIGGER myllo_settings_revision BEFORE INSERT OR UPDATE ON public.company_settings
  FOR EACH ROW EXECUTE FUNCTION public.myllo_bump_revision();

DROP TRIGGER IF EXISTS myllo_clients_trash_stamp ON public.clients;
CREATE TRIGGER myllo_clients_trash_stamp BEFORE UPDATE OF deleted_at ON public.clients
  FOR EACH ROW EXECUTE FUNCTION public.myllo_clients_trash_stamp();
DROP TRIGGER IF EXISTS myllo_quotes_trash_stamp ON public.quotes;
CREATE TRIGGER myllo_quotes_trash_stamp BEFORE UPDATE OF deleted_at ON public.quotes
  FOR EACH ROW EXECUTE FUNCTION public.myllo_quotes_trash_stamp();
DROP TRIGGER IF EXISTS myllo_clients_trash_cascade ON public.clients;
CREATE TRIGGER myllo_clients_trash_cascade AFTER UPDATE OF deleted_at ON public.clients
  FOR EACH ROW EXECUTE FUNCTION public.myllo_clients_trash_cascade();

COMMIT;
