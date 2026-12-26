-- DISTRUTTIVO: si perdono i dispositivi con le notifiche accese (vanno riaccese a mano) e chi deve richiamare.
-- Attività, richiami e preventivi non cambiano.
BEGIN;
DROP FUNCTION IF EXISTS public.myllo_notifications_done(jsonb, jsonb);
DROP FUNCTION IF EXISTS public.myllo_notifications_claim(integer, timestamptz);
DROP TABLE IF EXISTS public.notification_log;
DROP FUNCTION IF EXISTS public.myllo_assign_follow_up(text, text);
-- La funzione del trigger torna quella della 0011.
CREATE OR REPLACE FUNCTION public.myllo_quote_status_follow_up() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NEW.status IN ('accepted', 'rejected') THEN
    NEW.follow_up_on := NULL;
    NEW.follow_up_snoozed := false;
  END IF;
  RETURN NEW;
END
$$;
ALTER TABLE public.quote_status DROP COLUMN IF EXISTS follow_up_assignee;
DROP FUNCTION IF EXISTS public.myllo_push_remove(text);
DROP FUNCTION IF EXISTS public.myllo_push_save(text, text, text);
DROP TABLE IF EXISTS public.push_devices;
DELETE FROM public.myllo_migrations WHERE version = '0018';
COMMIT;
