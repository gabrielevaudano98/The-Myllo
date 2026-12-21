-- Baseline guarantees: owner isolation (schema.sql, 0002) and the 0003 trash cascade.
-- Runs as neondb_owner inside a transaction that the runner rolls back. Synthetic ids only.

-- Fixture (as owner, outside RLS).
INSERT INTO public.clients (id, user_id, name) VALUES ('t000-ca', 't000-A', 'A'), ('t000-cb', 't000-B', 'B');
INSERT INTO public.quotes (id, client_id, user_id) VALUES
  ('t000-q1', 't000-ca', 't000-A'), ('t000-q2', 't000-ca', 't000-A'), ('t000-qb', 't000-cb', 't000-B');
INSERT INTO public.company_settings (user_id, settings) VALUES ('t000-A', '{"k":1}');
INSERT INTO public.quote_deliveries (user_id, quote_id, client_id, idempotency_key, status)
  VALUES ('t000-A', 't000-q1', 't000-ca', 't000-k', 'accepted');

-- Owner isolation.
SET ROLE authenticated;
SET app.uid = 't000-B';
DO $$
DECLARE n int;
BEGIN
  ASSERT (SELECT count(*) FROM public.clients WHERE id LIKE 't000-%') = 1, 'B sees only its client';
  ASSERT (SELECT count(*) FROM public.quotes WHERE id LIKE 't000-%') = 1, 'B sees only its quote';
  ASSERT (SELECT count(*) FROM public.company_settings WHERE user_id = 't000-A') = 0, 'settings leak';
  ASSERT (SELECT count(*) FROM public.quote_deliveries WHERE user_id = 't000-A') = 0, 'deliveries leak';

  UPDATE public.clients SET name = 'x' WHERE id = 't000-ca';
  GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 0, 'foreign update';
  UPDATE public.quotes SET deleted_at = now() WHERE id = 't000-q1';
  GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 0, 'foreign soft delete';
  DELETE FROM public.clients WHERE id = 't000-ca';
  GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 0, 'foreign delete';

  BEGIN
    INSERT INTO public.clients (id, user_id) VALUES ('t000-x', 't000-A');
    RAISE EXCEPTION 'insert for another account allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO public.quotes (id, client_id, user_id) VALUES ('t000-y', 't000-ca', 't000-B');
    RAISE EXCEPTION 'quote attached to a foreign client';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO public.quote_deliveries (user_id, quote_id, client_id, idempotency_key, status)
      VALUES ('t000-B', 't000-q1', 't000-ca', 'k', 'accepted');
    RAISE EXCEPTION 'delivery for a foreign quote allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

-- No session user: nothing visible. Anonymous role: no table access at all.
SET app.uid = '';
DO $$
BEGIN
  ASSERT (SELECT count(*) FROM public.clients) = 0 AND (SELECT count(*) FROM public.quotes) = 0, 'rows without a user';
END $$;
SET ROLE anonymous;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['clients', 'quotes', 'company_settings', 'quote_deliveries'] LOOP
    BEGIN
      EXECUTE format('SELECT 1 FROM public.%I', t);
      RAISE EXCEPTION 'anonymous can read %', t;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END LOOP;
END $$;

-- 0003: trash cascade. q2 is trashed on its own first and must stay trashed after the restore.
SET ROLE authenticated;
SET app.uid = 't000-A';
UPDATE public.quotes SET deleted_at = now() WHERE id = 't000-q2';
UPDATE public.clients SET deleted_at = '2000-01-01' WHERE id = 't000-ca';
DO $$
BEGIN
  ASSERT (SELECT deleted_at > now() - interval '1 hour' FROM public.clients WHERE id = 't000-ca'), 'server stamp';
  ASSERT (SELECT deleted_at IS NOT NULL AND deleted_with_client FROM public.quotes WHERE id = 't000-q1'), 'cascade';
  ASSERT (SELECT NOT deleted_with_client FROM public.quotes WHERE id = 't000-q2'), 'own trash kept apart';
  BEGIN
    UPDATE public.quotes SET deleted_at = NULL WHERE id = 't000-q1';
    RAISE EXCEPTION 'quote restored while its client is in the trash';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
END $$;
UPDATE public.clients SET deleted_at = NULL WHERE id = 't000-ca';
DO $$
BEGIN
  ASSERT (SELECT deleted_at IS NULL AND NOT deleted_with_client FROM public.quotes WHERE id = 't000-q1'), 'restore cascade';
  ASSERT (SELECT deleted_at IS NOT NULL FROM public.quotes WHERE id = 't000-q2'), 'separately trashed quote revived';
END $$;
RESET ROLE;
