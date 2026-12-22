-- DISTRUTTIVO: elimina l'elenco di tutti gli allegati (didascalie, legami con preventivi e clienti).
-- I file restano nel bucket ma l'app non li ritrova più. Dopo che gli utenti hanno caricato foto si va solo avanti.
BEGIN;
DELETE FROM public.myllo_migrations WHERE version = '0006';
DROP TABLE IF EXISTS public.attachments;
DROP FUNCTION IF EXISTS public.myllo_attachments_insert();
DROP FUNCTION IF EXISTS public.myllo_uid();
DROP FUNCTION IF EXISTS public.myllo_attachments_update();
DROP FUNCTION IF EXISTS public.myllo_attachment_ready(uuid, bigint, text);
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'myllo_maintenance') THEN
    REVOKE USAGE ON SCHEMA public FROM myllo_maintenance;
    BEGIN
      DROP ROLE myllo_maintenance;
    EXCEPTION WHEN dependent_objects_still_exist OR insufficient_privilege THEN
      RAISE NOTICE 'myllo_maintenance kept: still in use';
    END;
  END IF;
END
$$;
COMMIT;
