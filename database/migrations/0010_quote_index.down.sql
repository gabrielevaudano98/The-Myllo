-- 0010 down: toglie colonne derivate, trigger e indici dell'indice dei preventivi.
-- Nessun dato scritto dagli utenti va perso: le colonne sono ricavate da quote_data e si
-- ricalcolano riapplicando la 0010. L'estensione pg_trgm resta installata (può servire ad altro).
BEGIN;
DELETE FROM public.myllo_migrations WHERE version = '0010';
DROP TRIGGER IF EXISTS myllo_zy_quotes_index ON public.quotes;
DROP FUNCTION IF EXISTS public.myllo_quotes_index();
DROP FUNCTION IF EXISTS public.myllo_quote_index_fields(jsonb);
DROP INDEX IF EXISTS public.quotes_subject_trgm_idx;
DROP INDEX IF EXISTS public.quotes_subject_lower_idx;
DROP INDEX IF EXISTS public.quotes_workspace_updated_idx;
DROP INDEX IF EXISTS public.quotes_workspace_client_idx;
ALTER TABLE public.quotes
  DROP COLUMN IF EXISTS subject, DROP COLUMN IF EXISTS quote_date, DROP COLUMN IF EXISTS doc_created_at,
  DROP COLUMN IF EXISTS quote_type, DROP COLUMN IF EXISTS schema_version, DROP COLUMN IF EXISTS gross_cents,
  DROP COLUMN IF EXISTS net_cents, DROP COLUMN IF EXISTS updated_at;
COMMIT;
