-- 0010: colonne dell'indice (#58a). Valori del trigger, colonne non falsificabili, backfill senza
-- aumento di revisione, EXPLAIN delle liste su 10 000 preventivi sintetici.
-- Eseguito da neondb_owner in una transazione annullata dal runner.

-- Righe già presenti (fixture caricata prima delle migrazioni): backfill completo, revisione intatta.
DO $$
BEGIN
  ASSERT (SELECT count(*) FROM public.quotes WHERE updated_at IS NULL OR gross_cents IS NULL) = 0, 'backfill incompleto';
  ASSERT (SELECT count(*) FROM public.quotes WHERE revision <> 1) = 0, 'il backfill ha aumentato la revisione';
  ASSERT (SELECT bool_and(updated_at = created_at) FROM public.quotes), 'updated_at del backfill diverso da created_at';
END $$;

-- Casi condivisi con tests/quote-index.test.mjs (stessi documenti, stessi valori attesi).
INSERT INTO public.clients (id, user_id, name) VALUES ('t010-c', 't010-u', 'Cliente indice');
INSERT INTO public.quotes (id, client_id, user_id, quote_data) VALUES
  ('t010-legacy', 't010-c', 't010-u', '{"id":"t010-legacy","type":"INTERNI","date":"03/02/2025","subject":"Tinteggiatura soggiorno","totalCost":1234.56,"rooms":[]}'),
  ('t010-half',   't010-c', 't010-u', '{"type":"ESTERNI","totalCost":0.145,"createdAt":"2026-01-02T10:00:00.000Z"}'),
  ('t010-rate',   't010-c', 't010-u', '{"schemaVersion":2,"type":"GENERICA","totalCost":1220,"pricing":{"vat":{"mode":"rate","ratePct":22}}}'),
  ('t010-escl',   't010-c', 't010-u', '{"schemaVersion":2,"totalCost":500.1,"pricing":{"vat":{"mode":"esclusa"}}}'),
  ('t010-forf',   't010-c', 't010-u', '{"schemaVersion":2,"totalCost":"99","subject":42,"pricing":{"vat":{"mode":"forfettario"}}}'),
  ('t010-empty',  't010-c', 't010-u', '{}');

DO $$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM public.quotes WHERE id = 't010-legacy';
  ASSERT r.subject = 'Tinteggiatura soggiorno' AND r.quote_date = '03/02/2025' AND r.quote_type = 'INTERNI', 'legacy: campi testo';
  ASSERT r.gross_cents = 123456 AND r.net_cents = 123456 AND r.schema_version = 1, 'legacy: totali';
  ASSERT r.revision = 1 AND r.updated_at IS NOT NULL, 'legacy: revisione e updated_at';
  SELECT * INTO r FROM public.quotes WHERE id = 't010-half';
  ASSERT r.gross_cents = 15 AND r.doc_created_at = '2026-01-02T10:00:00.000Z', 'metà centesimo: arrotonda come cents()';
  SELECT * INTO r FROM public.quotes WHERE id = 't010-rate';
  ASSERT r.gross_cents = 122000 AND r.net_cents IS NULL AND r.schema_version = 2, 'con aliquota l''imponibile non si deduce';
  SELECT * INTO r FROM public.quotes WHERE id = 't010-escl';
  ASSERT r.gross_cents = 50010 AND r.net_cents = 50010, 'IVA esclusa: imponibile = totale';
  SELECT * INTO r FROM public.quotes WHERE id = 't010-forf';
  ASSERT r.gross_cents = 0 AND r.net_cents = 0 AND r.subject IS NULL, 'tipi sbagliati: 0 e NULL, mai errori';
  SELECT * INTO r FROM public.quotes WHERE id = 't010-empty';
  ASSERT r.gross_cents = 0 AND r.quote_type IS NULL AND r.schema_version = 1, 'documento vuoto';
END $$;

-- Una scrittura del contenuto ricalcola; una scrittura che prova a falsare le colonne no.
DO $$
DECLARE r record; before timestamptz;
BEGIN
  UPDATE public.quotes SET quote_data = quote_data || '{"totalCost":10,"subject":"Nuovo"}' WHERE id = 't010-legacy';
  SELECT * INTO r FROM public.quotes WHERE id = 't010-legacy';
  ASSERT r.gross_cents = 1000 AND r.subject = 'Nuovo' AND r.revision = 2, 'modifica: ricalcolo e revisione';
  UPDATE public.quotes SET gross_cents = 1, subject = 'falso', net_cents = 2, schema_version = 9 WHERE id = 't010-legacy';
  SELECT * INTO r FROM public.quotes WHERE id = 't010-legacy';
  ASSERT r.gross_cents = 1000 AND r.subject = 'Nuovo' AND r.net_cents = 1000 AND r.schema_version = 1, 'colonne derivate falsificate';
  INSERT INTO public.quotes (id, client_id, user_id, quote_data, gross_cents, subject, schema_version)
    VALUES ('t010-spoof', 't010-c', 't010-u', '{"totalCost":3}', 999, 'x', 7);
  SELECT * INTO r FROM public.quotes WHERE id = 't010-spoof';
  ASSERT r.gross_cents = 300 AND r.subject IS NULL AND r.schema_version = 1, 'inserimento con colonne falsificate';
END $$;

-- Il backfill (stessa istruzione della migrazione, trigger utente disattivati) non tocca la revisione.
CREATE TEMP TABLE t010_rev AS SELECT id, revision, updated_at FROM public.quotes WHERE id LIKE 't010-%';
ALTER TABLE public.quotes DISABLE TRIGGER USER;
UPDATE public.quotes SET subject = NULL, gross_cents = 0, schema_version = 0 WHERE id LIKE 't010-%';
UPDATE public.quotes q
   SET (subject, quote_date, doc_created_at, quote_type, schema_version, gross_cents, net_cents) =
       (SELECT f.subject, f.quote_date, f.doc_created_at, f.quote_type, f.schema_version, f.gross_cents, f.net_cents
          FROM public.myllo_quote_index_fields(q.quote_data) f)
 WHERE q.id LIKE 't010-%';
ALTER TABLE public.quotes ENABLE TRIGGER USER;
DO $$
BEGIN
  ASSERT (SELECT count(*) FROM public.quotes q JOIN t010_rev r USING (id)
           WHERE q.revision <> r.revision OR q.updated_at <> r.updated_at) = 0, 'backfill: revisione o updated_at cambiati';
  ASSERT (SELECT revision FROM public.quotes WHERE id = 't010-legacy') = 3, 'revisione attesa dopo due scritture';
  ASSERT (SELECT gross_cents FROM public.quotes WHERE id = 't010-legacy') = 1000, 'backfill: valori';
  ASSERT (SELECT subject FROM public.quotes WHERE id = 't010-legacy') = 'Nuovo', 'backfill: oggetto';
END $$;

-- Il membro legge le colonne dell'indice (Data API) e la funzione è eseguibile da authenticated.
SET ROLE authenticated;
SELECT set_config('app.uid', 't010-u', false);
DO $$
BEGIN
  ASSERT (SELECT count(*) FROM public.quotes WHERE id LIKE 't010-%' AND gross_cents IS NOT NULL) = 7, 'il membro non legge le colonne';
END $$;
RESET ROLE;
SELECT set_config('app.uid', '', false);

-- EXPLAIN: 10 000 preventivi in 200 imprese, liste e ricerca come membro.
INSERT INTO public.clients (id, user_id, name)
SELECT 't010e-c' || u || '-' || c, 't010e-u' || u, 'Cliente ' || c
  FROM generate_series(1, 200) u, generate_series(1, 10) c;
INSERT INTO public.quotes (id, client_id, user_id, quote_data, created_at)
SELECT 't010e-q' || u || '-' || q, 't010e-c' || u || '-' || (q % 10 + 1), 't010e-u' || u,
       jsonb_build_object('subject', 'Lavoro ' || q, 'totalCost', q * 10.5, 'type', 'INTERNI'),
       now() - make_interval(mins => q)
  FROM generate_series(1, 200) u, generate_series(1, 50) q;
ANALYZE public.clients;
ANALYZE public.quotes;
ANALYZE public.workspace_members;

CREATE FUNCTION pg_temp.plan(stmt text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE line text; result text := '';
BEGIN
  FOR line IN EXECUTE 'EXPLAIN ' || stmt LOOP result := result || line || E'\n'; END LOOP;
  RETURN result;
END $$;

SET ROLE authenticated;
SELECT set_config('app.uid', 't010e-u7', false);
DO $$
DECLARE p text; stmt text;
BEGIN
  ASSERT (SELECT count(*) FROM public.quotes) = 50, 'il membro vede solo i suoi 50 preventivi';
  FOREACH stmt IN ARRAY ARRAY[
    -- lista indice (pagina), come archiveSnapshot.fetchQuoteIndexRows
    'SELECT id, client_id, quote_number, created_at, updated_at, revision, subject, quote_date, doc_created_at, quote_type, schema_version, gross_cents, net_cents FROM public.quotes WHERE workspace_id = ''ws_t010e-u7'' AND deleted_at IS NULL ORDER BY created_at DESC, id DESC LIMIT 500',
    -- modifiche recenti
    'SELECT id, revision FROM public.quotes WHERE workspace_id = ''ws_t010e-u7'' ORDER BY updated_at DESC LIMIT 50',
    -- preventivi di un cliente
    'SELECT id FROM public.quotes WHERE workspace_id = ''ws_t010e-u7'' AND client_id = ''t010e-c7-3''',
    -- dettaglio all''apertura
    'SELECT id, quote_data, revision FROM public.quotes WHERE workspace_id = ''ws_t010e-u7'' AND id IN (''t010e-q7-1'', ''t010e-q7-2'')'
  ] LOOP
    p := pg_temp.plan(stmt);
    ASSERT p LIKE '%Index%', format('nessun indice per [%s]:%s%s', stmt, E'\n', p);
    ASSERT p NOT LIKE '%Seq Scan on quotes%', format('scansione sequenziale per [%s]:%s%s', stmt, E'\n', p);
  END LOOP;
END $$;
RESET ROLE;

-- Ricerca per oggetto: l'indice dedicato esiste e il proprietario (RPC future, manutenzione) lo usa.
DO $$
DECLARE p text;
BEGIN
  ASSERT to_regclass('public.quotes_subject_trgm_idx') IS NOT NULL OR to_regclass('public.quotes_subject_lower_idx') IS NOT NULL,
    'indice di ricerca per oggetto mancante';
  SET LOCAL enable_seqscan = off;
  IF to_regclass('public.quotes_subject_trgm_idx') IS NOT NULL THEN
    p := pg_temp.plan('SELECT id FROM public.quotes WHERE lower(subject) LIKE ''%lavoro 4%'' AND deleted_at IS NULL');
    ASSERT p LIKE '%quotes_subject_trgm_idx%', format('trigram non usato:%s%s', E'\n', p);
  ELSE
    p := pg_temp.plan('SELECT id FROM public.quotes WHERE workspace_id = ''ws_t010e-u7'' AND lower(subject) LIKE ''lavoro 4%'' AND deleted_at IS NULL');
    ASSERT p LIKE '%quotes_subject_lower_idx%', format('btree oggetto non usato:%s%s', E'\n', p);
  END IF;
  RESET enable_seqscan;
END $$;
SELECT set_config('app.uid', '', false);
