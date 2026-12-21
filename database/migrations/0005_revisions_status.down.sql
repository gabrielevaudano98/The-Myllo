-- DISTRUTTIVO: elimina le revisioni inviate (quote_revisions), lo stato commerciale (quote_status),
-- gli eventi (quote_events) e i contatori per impresa. Valido solo entro la finestra di verifica:
-- dopo che le revisioni contengono documenti consegnati ai clienti si procede solo in avanti.
-- Rifiuta di tornare all'unicità globale di quote_number se due imprese hanno già lo stesso numero
-- (i numeri stampati non si cambiano mai): in quel caso nulla viene toccato.
BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.quotes WHERE quote_number IS NOT NULL GROUP BY quote_number HAVING count(*) > 1) THEN
    RAISE EXCEPTION '0005 down: numeri di preventivo già ripetuti fra imprese, impossibile ripristinare l''unicità globale (procedere in avanti)';
  END IF;
END $$;

DELETE FROM public.myllo_migrations WHERE version = '0005';

DROP TRIGGER IF EXISTS myllo_zz_quotes_number ON public.quotes;
DROP TRIGGER IF EXISTS myllo_quotes_number_immutable ON public.quotes;
DROP TRIGGER IF EXISTS myllo_quotes_schema_guard ON public.quotes;

DROP FUNCTION IF EXISTS public.myllo_purge_expired_trash(text);
DROP FUNCTION IF EXISTS public.myllo_purge_client(text, boolean);
DROP FUNCTION IF EXISTS public.myllo_purge_quote(text, boolean);
DROP FUNCTION IF EXISTS public.myllo_transition_quote(text, text, uuid, text, uuid);
DROP FUNCTION IF EXISTS public.myllo_apply_transition(text, text, text, uuid, text, uuid);
DROP FUNCTION IF EXISTS public.myllo_record_revision(uuid, text, text, text, jsonb, jsonb, text, jsonb, jsonb, timestamptz, date, text, text);

-- La cascata dei DELETE è ammessa solo con la variabile di purge: DROP TABLE non passa dai trigger.
DROP TABLE IF EXISTS public.quote_events;
DROP TABLE IF EXISTS public.quote_revisions;
DROP TABLE IF EXISTS public.quote_status;
DROP TABLE IF EXISTS public.workspace_counters;

DROP FUNCTION IF EXISTS public.myllo_rev_require_role(text, text[]);
DROP FUNCTION IF EXISTS public.myllo_rev_workspaces();
DROP FUNCTION IF EXISTS public.myllo_revision_rows_immutable();
DROP FUNCTION IF EXISTS public.myllo_quote_schema_guard();
DROP FUNCTION IF EXISTS public.myllo_quote_number_immutable();
DROP FUNCTION IF EXISTS public.myllo_assign_quote_number();
DROP FUNCTION IF EXISTS public.myllo_quote_is_expired(text, date, timestamptz);
DROP FUNCTION IF EXISTS public.myllo_quote_transition_allowed(text, text);
DROP FUNCTION IF EXISTS public.myllo_quote_schema_version(jsonb);
DROP FUNCTION IF EXISTS public.myllo_quote_content(jsonb);
DROP FUNCTION IF EXISTS public.myllo_strip_bytes(jsonb);
DROP FUNCTION IF EXISTS public.myllo_strip_keys(jsonb, text[]);

ALTER TABLE public.quotes DROP CONSTRAINT IF EXISTS quotes_workspace_quote_number_key;
DO $$
DECLARE
  seq text := pg_get_serial_sequence('public.quotes', 'quote_number');
  last bigint;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.quotes'::regclass AND conname = 'quotes_quote_number_key') THEN
    ALTER TABLE public.quotes ADD CONSTRAINT quotes_quote_number_key UNIQUE (quote_number);
  END IF;
  -- La sequenza globale torna a servire i nuovi numeri: mai sotto un numero già usato.
  IF seq IS NOT NULL THEN
    EXECUTE format('SELECT last_value FROM %s', seq) INTO last;
    PERFORM setval(seq, GREATEST(last, (SELECT coalesce(max(quote_number), 1) FROM public.quotes)));
  END IF;
END $$;

COMMIT;
