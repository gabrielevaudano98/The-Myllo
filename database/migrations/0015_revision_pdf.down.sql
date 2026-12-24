-- Reverts 0015_revision_pdf.sql. Non distruttivo: le chiavi dei PDF già scritte sulle revisioni e i file
-- restano; senza la RPC i nuovi PDF restano negli allegati (id = id della revisione) e l'app li trova lo stesso.
BEGIN;

DROP FUNCTION IF EXISTS public.myllo_attach_revision_pdf(uuid);

-- Versione della 0005.
CREATE OR REPLACE FUNCTION public.myllo_revision_rows_immutable() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'MYLLO_REVISION_IMMUTABLE' USING ERRCODE = '42501', DETAIL = TG_TABLE_NAME || ' rows are never updated';
  END IF;
  IF current_setting('myllo.purge', true) = 'on'
     OR NOT EXISTS (SELECT 1 FROM public.quotes q WHERE q.id = OLD.quote_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'MYLLO_REVISION_IMMUTABLE' USING ERRCODE = '42501', DETAIL = TG_TABLE_NAME || ' rows go only with their quote';
END
$$;

DELETE FROM public.myllo_migrations WHERE version = '0015';

COMMIT;
