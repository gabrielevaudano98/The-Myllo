-- 0019: numerazione dei preventivi scelta dall'impresa (Impostazioni › Numerazione). Aggiorna ADR 0012 §5.
-- Requires 0004 (workspaces), 0005 (workspace_counters, myllo_rev_require_role).
--
--   1. quotes.quote_number (e la copia in quote_revisions) passa da bigint a text: resta l'unica colonna del
--      numero (R-04), quindi elenchi, PDF, email e build già installate leggono il codice nuovo senza modifiche.
--   2. workspace_counters tiene formato e ripartenza accanto al contatore.
--   3. Il trigger scrive il codice alla creazione; i codici già assegnati non cambiano mai.
--   4. myllo_quote_numbering (Titolare e Collaboratore) e myllo_set_quote_numbering (solo Titolare).
-- Senza una scelta dell'impresa i numeri restano 1, 2, 3… come prima. Idempotente.
BEGIN;

DO $$
BEGIN
  IF to_regclass('public.workspace_counters') IS NULL OR to_regprocedure('public.myllo_rev_require_role(text, text[])') IS NULL THEN
    RAISE EXCEPTION '0019 richiede le migrazioni 0004 e 0005';
  END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- 1. Il numero diventa un codice, nella stessa colonna
-- ---------------------------------------------------------------------------
DROP TRIGGER IF EXISTS myllo_quotes_number_immutable ON public.quotes;
DO $$
BEGIN
  IF (SELECT data_type FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'quotes' AND column_name = 'quote_number') <> 'text' THEN
    ALTER TABLE public.quotes ALTER COLUMN quote_number DROP IDENTITY IF EXISTS;
    ALTER TABLE public.quotes ALTER COLUMN quote_number TYPE text USING quote_number::text;
  END IF;
  IF (SELECT data_type FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'quote_revisions' AND column_name = 'quote_number') <> 'text' THEN
    ALTER TABLE public.quote_revisions ALTER COLUMN quote_number TYPE text USING quote_number::text;
  END IF;
END
$$;
CREATE TRIGGER myllo_quotes_number_immutable BEFORE UPDATE OF quote_number ON public.quotes
  FOR EACH ROW EXECUTE FUNCTION public.myllo_quote_number_immutable();

-- ---------------------------------------------------------------------------
-- 2. Formato e ripartenza, accanto al contatore
-- ---------------------------------------------------------------------------
ALTER TABLE public.workspace_counters
  ADD COLUMN IF NOT EXISTS prefix text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS layout text NOT NULL DEFAULT 'number',
  ADD COLUMN IF NOT EXISTS separator text NOT NULL DEFAULT '/',
  ADD COLUMN IF NOT EXISTS digits smallint NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS restart text NOT NULL DEFAULT 'never',
  -- Periodo a cui appartiene next_quote_no («2026» o «2026-12»); null quando non si riparte mai.
  ADD COLUMN IF NOT EXISTS period text;
ALTER TABLE public.workspace_counters DROP CONSTRAINT IF EXISTS workspace_counters_format_check;
ALTER TABLE public.workspace_counters ADD CONSTRAINT workspace_counters_format_check CHECK (
  (prefix = '' OR prefix ~ '^[A-Za-z0-9][A-Za-z0-9 ./_°-]{0,11}$')
  AND layout IN ('number', 'year_number', 'number_year', 'year_month_number')
  AND separator IN ('/', '-', '.')
  AND digits BETWEEN 1 AND 5
  -- Si riparte da 1 solo se il codice dice di quale anno o mese si tratta: altrimenti si ripeterebbe.
  AND (restart = 'never' OR (restart = 'year' AND layout <> 'number') OR (restart = 'month' AND layout = 'year_month_number')));

-- Stesse regole di src/domain/quoteNumbering.ts (casi condivisi: tests/fixtures/quote-codes.json).
CREATE OR REPLACE FUNCTION public.myllo_format_quote_code(p_prefix text, p_layout text, p_separator text, p_digits integer, p_number bigint, p_day date) RETURNS text
LANGUAGE sql STABLE SET search_path = pg_catalog, public AS $$
  SELECT p_prefix || CASE p_layout
    WHEN 'year_number' THEN to_char(p_day, 'YYYY') || p_separator || n
    WHEN 'number_year' THEN n || p_separator || to_char(p_day, 'YYYY')
    -- Un segno diverso prima del numero: «2026/12-15» non si legge come una data.
    WHEN 'year_month_number' THEN to_char(p_day, 'YYYY') || p_separator || to_char(p_day, 'MM') || CASE WHEN p_separator = '-' THEN '/' ELSE '-' END || n
    ELSE n END
  FROM (SELECT lpad(p_number::text, GREATEST(p_digits, length(p_number::text)), '0') AS n) s
$$;

CREATE OR REPLACE FUNCTION public.myllo_quote_period(p_restart text, p_day date) RETURNS text
LANGUAGE sql STABLE SET search_path = pg_catalog, public AS $$
  SELECT CASE p_restart WHEN 'year' THEN to_char(p_day, 'YYYY') WHEN 'month' THEN to_char(p_day, 'YYYY-MM') END
$$;

-- Primo numero libero da usare oggi: riparte da 1 in un periodo nuovo e salta i codici già usati
-- dall'impresa (anche nel cestino). VOLATILE: dopo il lock deve vedere gli inserimenti appena confermati.
CREATE OR REPLACE FUNCTION public.myllo_next_quote_no(c public.workspace_counters, p_day date) RETURNS bigint
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = pg_catalog, public AS $$
DECLARE
  n bigint := c.next_quote_no;
BEGIN
  IF public.myllo_quote_period(c.restart, p_day) IS DISTINCT FROM c.period THEN n := 1; END IF;
  WHILE EXISTS (SELECT 1 FROM public.quotes q WHERE q.workspace_id = c.workspace_id
                 AND q.quote_number = public.myllo_format_quote_code(c.prefix, c.layout, c.separator, c.digits, n, p_day)) LOOP
    n := n + 1;
  END LOOP;
  RETURN n;
END
$$;

-- La riga del contatore, creata se manca e bloccata fino a fine transazione.
CREATE OR REPLACE FUNCTION public.myllo_lock_quote_counter(p_workspace_id text) RETURNS public.workspace_counters
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = pg_catalog, public AS $$
DECLARE
  c public.workspace_counters;
BEGIN
  INSERT INTO public.workspace_counters (workspace_id, next_quote_no)
    VALUES (p_workspace_id, 1 + coalesce((SELECT max(q.quote_number::bigint) FROM public.quotes q
                                           WHERE q.workspace_id = p_workspace_id AND q.quote_number ~ '^[0-9]{1,15}$'), 0))
    ON CONFLICT (workspace_id) DO NOTHING;
  SELECT * INTO c FROM public.workspace_counters WHERE workspace_id = p_workspace_id FOR UPDATE;
  RETURN c;
END
$$;
REVOKE ALL ON FUNCTION public.myllo_format_quote_code(text, text, text, integer, bigint, date), public.myllo_quote_period(text, date),
  public.myllo_next_quote_no(public.workspace_counters, date), public.myllo_lock_quote_counter(text) FROM PUBLIC, anonymous, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Assegnazione alla creazione (stesso trigger della 0005)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.myllo_assign_quote_number() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  c public.workspace_counters;
  today date := (now() AT TIME ZONE 'Europe/Rome')::date;
  n bigint;
BEGIN
  IF NEW.workspace_id IS NULL THEN
    RAISE EXCEPTION 'myllo: quote without workspace' USING ERRCODE = '23502';
  END IF;
  c := public.myllo_lock_quote_counter(NEW.workspace_id);
  n := public.myllo_next_quote_no(c, today);
  UPDATE public.workspace_counters SET next_quote_no = n + 1, period = public.myllo_quote_period(c.restart, today)
   WHERE workspace_id = NEW.workspace_id;
  NEW.quote_number := public.myllo_format_quote_code(c.prefix, c.layout, c.separator, c.digits, n, today);
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.myllo_assign_quote_number() FROM PUBLIC, anonymous, authenticated;

-- ---------------------------------------------------------------------------
-- 4. RPC
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.myllo_quote_numbering_view(c public.workspace_counters) RETURNS jsonb
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = pg_catalog, public AS $$
  SELECT jsonb_build_object('prefix', c.prefix, 'layout', c.layout, 'separator', c.separator, 'digits', c.digits, 'restart', c.restart,
    'next', public.myllo_next_quote_no(c, (now() AT TIME ZONE 'Europe/Rome')::date))
$$;
REVOKE ALL ON FUNCTION public.myllo_quote_numbering_view(public.workspace_counters) FROM PUBLIC, anonymous, authenticated;

CREATE OR REPLACE FUNCTION public.myllo_quote_numbering(p_workspace_id text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  PERFORM public.myllo_rev_require_role(p_workspace_id, ARRAY['owner', 'member']);
  RETURN public.myllo_quote_numbering_view(public.myllo_lock_quote_counter(p_workspace_id));
END
$$;

-- p_next null: si continua dal contatore, anche se nel frattempo è nato un altro preventivo.
CREATE OR REPLACE FUNCTION public.myllo_set_quote_numbering(p_workspace_id text, p_prefix text, p_layout text, p_separator text,
  p_digits integer, p_restart text, p_next bigint DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  c public.workspace_counters;
  today date := (now() AT TIME ZONE 'Europe/Rome')::date;
  free bigint;
BEGIN
  PERFORM public.myllo_rev_require_role(p_workspace_id, ARRAY['owner']);
  IF p_next IS NOT NULL AND p_next NOT BETWEEN 1 AND 999999999 THEN
    RAISE EXCEPTION 'MYLLO_INVALID_NUMBERING' USING ERRCODE = '22023';
  END IF;
  c := public.myllo_lock_quote_counter(p_workspace_id);
  IF public.myllo_quote_period(c.restart, today) IS DISTINCT FROM c.period THEN c.next_quote_no := 1; END IF;
  BEGIN
    UPDATE public.workspace_counters SET prefix = p_prefix, layout = p_layout, separator = p_separator, digits = p_digits, restart = p_restart,
      period = public.myllo_quote_period(p_restart, today), next_quote_no = coalesce(p_next, c.next_quote_no)
     WHERE workspace_id = p_workspace_id RETURNING * INTO c;
  EXCEPTION WHEN check_violation OR not_null_violation OR numeric_value_out_of_range THEN
    RAISE EXCEPTION 'MYLLO_INVALID_NUMBERING' USING ERRCODE = '22023';
  END;
  free := public.myllo_next_quote_no(c, today);
  IF p_next IS NOT NULL AND free <> p_next THEN
    RAISE EXCEPTION 'MYLLO_QUOTE_NUMBER_TAKEN' USING ERRCODE = 'MY409', DETAIL = free::text;
  END IF;
  RETURN public.myllo_quote_numbering_view(c);
END
$$;
REVOKE ALL ON FUNCTION public.myllo_quote_numbering(text), public.myllo_set_quote_numbering(text, text, text, text, integer, text, bigint) FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.myllo_quote_numbering(text), public.myllo_set_quote_numbering(text, text, text, text, integer, text, bigint) TO authenticated;

INSERT INTO public.myllo_migrations (version, name) VALUES ('0019', 'quote_numbering') ON CONFLICT (version) DO NOTHING;

COMMIT;
