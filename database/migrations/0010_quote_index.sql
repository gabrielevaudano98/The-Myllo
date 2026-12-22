-- 0010: indice dei preventivi per liste e ricerca (#58, parte a). Richiede 0003, 0004 e 0005.
--
--   1. Colonne derivate su quotes, scritte SOLO dal server (trigger) a partire da quote_data:
--      subject, quote_date (data visibile), doc_created_at, quote_type, schema_version,
--      gross_cents (totale del documento), net_cents (imponibile, quando è certo), updated_at.
--      Le liste leggono queste colonne e non scaricano più quote_data (il dettaglio si legge
--      all'apertura). Un client non può scriverle: sono ricalcolate o ricopiate a ogni scrittura.
--   2. Totali: NESSUN ricalcolo dei prezzi in SQL. gross_cents è il `totalCost` memorizzato nel
--      documento (lo stesso numero che le liste mostrano oggi, scritto dall'editor con
--      src/domain/pricing.ts), arrotondato come `cents()` di src/domain/quote.ts: jsonb conserva il
--      numero in decimale esatto, quindi round(x * 100) (metà lontano da zero) coincide. net_cents è
--      uguale al totale quando non si calcola IVA (documenti 0.0.3, «IVA esclusa», forfettario) ed
--      è NULL con un'aliquota: l'imponibile esatto lo ricava solo il dominio (api/_lib/quoteTotals.ts),
--      mai una formula inversa qui. Vedi docs/PERF-004-indice.md.
--   3. Indici: (workspace_id, updated_at DESC), (workspace_id, client_id), oggetto: trigram su
--      lower(subject) se pg_trgm è disponibile (Neon lo supporta), altrimenti btree su lower(subject).
--   4. Backfill delle righe esistenti con i trigger utente disattivati (come la 0004): la revisione
--      tecnica (0003) NON aumenta, quindi le modifiche in coda sui dispositivi restano valide.
--      updated_at delle righe esistenti = created_at (data dell'ultima modifica sconosciuta).
-- Idempotente. quote_data e quote_number non cambiano.
BEGIN;

DO $$
BEGIN
  IF to_regclass('public.workspaces') IS NULL
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_schema = 'public' AND table_name = 'quotes' AND column_name = 'revision')
     OR to_regprocedure('public.myllo_quote_schema_version(jsonb)') IS NULL THEN
    RAISE EXCEPTION '0010 richiede le migrazioni 0003, 0004 e 0005';
  END IF;
END
$$;

ALTER TABLE public.quotes ADD COLUMN IF NOT EXISTS subject text;
ALTER TABLE public.quotes ADD COLUMN IF NOT EXISTS quote_date text;
ALTER TABLE public.quotes ADD COLUMN IF NOT EXISTS doc_created_at text;
ALTER TABLE public.quotes ADD COLUMN IF NOT EXISTS quote_type text;
ALTER TABLE public.quotes ADD COLUMN IF NOT EXISTS schema_version integer;
ALTER TABLE public.quotes ADD COLUMN IF NOT EXISTS gross_cents bigint;
ALTER TABLE public.quotes ADD COLUMN IF NOT EXISTS net_cents bigint;
ALTER TABLE public.quotes ADD COLUMN IF NOT EXISTS updated_at timestamptz;

-- Campi dell'indice di un documento. Pura (IMMUTABLE): stessa logica di src/domain/quoteIndex.ts
-- (`indexFieldsOf`), verificata dagli stessi casi in database/tests/0010_quote_index.sql e
-- tests/quote-index.test.mjs.
CREATE OR REPLACE FUNCTION public.myllo_quote_index_fields(
  doc jsonb,
  OUT subject text, OUT quote_date text, OUT doc_created_at text, OUT quote_type text,
  OUT schema_version integer, OUT gross_cents bigint, OUT net_cents bigint)
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog, public AS $$
DECLARE
  total numeric;
  vat_mode text;
BEGIN
  IF doc IS NULL OR jsonb_typeof(doc) <> 'object' THEN
    doc := '{}'::jsonb;
  END IF;
  subject := CASE WHEN jsonb_typeof(doc -> 'subject') = 'string' THEN left(doc ->> 'subject', 500) END;
  quote_date := CASE WHEN jsonb_typeof(doc -> 'date') = 'string' THEN left(doc ->> 'date', 40) END;
  doc_created_at := CASE WHEN jsonb_typeof(doc -> 'createdAt') = 'string' THEN left(doc ->> 'createdAt', 40) END;
  quote_type := CASE WHEN jsonb_typeof(doc -> 'type') = 'string' THEN left(doc ->> 'type', 40) END;
  schema_version := public.myllo_quote_schema_version(doc);
  -- cents(): valore non numerico, non finito o oltre 2^53 centesimi = 0.
  total := CASE WHEN jsonb_typeof(doc -> 'totalCost') = 'number' THEN (doc ->> 'totalCost')::numeric END;
  IF total IS NULL OR abs(total) * 100 > 9007199254740991 THEN
    gross_cents := 0;
  ELSE
    gross_cents := round(total * 100)::bigint;
  END IF;
  vat_mode := CASE WHEN jsonb_typeof(doc -> 'pricing') = 'object' THEN doc #>> '{pricing,vat,mode}' END;
  net_cents := CASE
    WHEN jsonb_typeof(doc -> 'pricing') IS DISTINCT FROM 'object' THEN gross_cents
    WHEN vat_mode IN ('esclusa', 'forfettario') THEN gross_cents
    ELSE NULL
  END;
END
$$;
REVOKE ALL ON FUNCTION public.myllo_quote_index_fields(jsonb) FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.myllo_quote_index_fields(jsonb) TO authenticated;

-- Le colonne derivate seguono sempre quote_data: ricalcolate quando cambia, altrimenti ricopiate
-- dalla riga precedente (un client non può falsarle). updated_at è l'orologio del server.
CREATE OR REPLACE FUNCTION public.myllo_quotes_index() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
DECLARE
  f record;
BEGIN
  IF TG_OP = 'INSERT' OR NEW.quote_data IS DISTINCT FROM OLD.quote_data THEN
    SELECT * INTO f FROM public.myllo_quote_index_fields(NEW.quote_data);
    NEW.subject := f.subject;
    NEW.quote_date := f.quote_date;
    NEW.doc_created_at := f.doc_created_at;
    NEW.quote_type := f.quote_type;
    NEW.schema_version := f.schema_version;
    NEW.gross_cents := f.gross_cents;
    NEW.net_cents := f.net_cents;
  ELSE
    NEW.subject := OLD.subject;
    NEW.quote_date := OLD.quote_date;
    NEW.doc_created_at := OLD.doc_created_at;
    NEW.quote_type := OLD.quote_type;
    NEW.schema_version := OLD.schema_version;
    NEW.gross_cents := OLD.gross_cents;
    NEW.net_cents := OLD.net_cents;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.myllo_quotes_index() FROM PUBLIC, anonymous, authenticated;

-- Backfill senza aumentare la revisione: trigger utente disattivati solo per questo UPDATE.
ALTER TABLE public.quotes DISABLE TRIGGER USER;
UPDATE public.quotes q
   SET (subject, quote_date, doc_created_at, quote_type, schema_version, gross_cents, net_cents) =
       (SELECT f.subject, f.quote_date, f.doc_created_at, f.quote_type, f.schema_version, f.gross_cents, f.net_cents
          FROM public.myllo_quote_index_fields(q.quote_data) f),
       updated_at = coalesce(q.updated_at, q.created_at)
 WHERE q.updated_at IS NULL OR q.schema_version IS NULL OR q.gross_cents IS NULL;
ALTER TABLE public.quotes ENABLE TRIGGER USER;

ALTER TABLE public.quotes ALTER COLUMN updated_at SET DEFAULT now();
ALTER TABLE public.quotes ALTER COLUMN updated_at SET NOT NULL;
ALTER TABLE public.quotes ALTER COLUMN schema_version SET NOT NULL;
ALTER TABLE public.quotes ALTER COLUMN gross_cents SET NOT NULL;

-- Ultimo dei BEFORE (ordine alfabetico) prima della numerazione: vede quote_data definitivo.
DROP TRIGGER IF EXISTS myllo_zy_quotes_index ON public.quotes;
CREATE TRIGGER myllo_zy_quotes_index BEFORE INSERT OR UPDATE ON public.quotes
  FOR EACH ROW EXECUTE FUNCTION public.myllo_quotes_index();

CREATE INDEX IF NOT EXISTS quotes_workspace_updated_idx ON public.quotes (workspace_id, updated_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS quotes_workspace_client_idx ON public.quotes (workspace_id, client_id);

-- Ricerca per oggetto: trigram se l'estensione si può installare, altrimenti btree (prefisso).
DO $$
BEGIN
  IF to_regclass('public.quotes_subject_trgm_idx') IS NULL AND to_regclass('public.quotes_subject_lower_idx') IS NULL THEN
    BEGIN
      IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_trgm') THEN
        CREATE EXTENSION IF NOT EXISTS pg_trgm;
      END IF;
    EXCEPTION WHEN insufficient_privilege OR feature_not_supported OR undefined_file THEN
      RAISE NOTICE '0010: pg_trgm non disponibile, uso btree su lower(subject)';
    END;
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') THEN
      EXECUTE format('CREATE INDEX quotes_subject_trgm_idx ON public.quotes USING gin (lower(subject) %I.gin_trgm_ops) WHERE deleted_at IS NULL',
        (SELECT n.nspname FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'pg_trgm'));
    ELSE
      CREATE INDEX quotes_subject_lower_idx ON public.quotes (workspace_id, lower(subject) text_pattern_ops) WHERE deleted_at IS NULL;
    END IF;
  END IF;
END
$$;

INSERT INTO public.myllo_migrations (version, name) VALUES ('0010', 'quote_index') ON CONFLICT (version) DO NOTHING;

COMMIT;
