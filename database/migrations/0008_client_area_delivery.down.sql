-- DISTRUTTIVO: elimina i link inviati ai clienti (quote_shares), le loro risposte (quote_responses: nomi
-- scritti dai clienti, accettazioni, domande) e i contatori del limite di frequenza. Lo stato commerciale
-- già passato ad «Accettato»/«Rifiutato» resta in quote_status (0005). Dopo che i clienti hanno risposto
-- si procede solo in avanti. Ripristina USAGE su public a PUBLIC (situazione precedente alla 0008).
BEGIN;

DELETE FROM public.myllo_migrations WHERE version = '0008';

DROP FUNCTION IF EXISTS public.myllo_public_maintenance();
DROP FUNCTION IF EXISTS public.myllo_quote_client_activity(text);
DROP FUNCTION IF EXISTS public.myllo_revoke_share(uuid);
DROP FUNCTION IF EXISTS public.myllo_create_share(uuid, uuid, text, timestamptz);

DROP SCHEMA IF EXISTS myllo_public_api CASCADE;

DROP TABLE IF EXISTS public.quote_responses;
DROP TABLE IF EXISTS public.quote_shares;
DROP TABLE IF EXISTS public.public_throttle;

GRANT USAGE ON SCHEMA public TO PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'myllo_public') THEN
    BEGIN
      DROP ROLE myllo_public;
    EXCEPTION WHEN dependent_objects_still_exist OR insufficient_privilege THEN
      RAISE NOTICE 'myllo_public kept: still in use';
    END;
  END IF;
END
$$;

COMMIT;
