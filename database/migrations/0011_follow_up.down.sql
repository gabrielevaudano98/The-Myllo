-- DISTRUTTIVO: elimina i promemoria «Ricordami di richiamare» impostati dagli utenti.
BEGIN;
DELETE FROM public.myllo_migrations WHERE version = '0011';
DROP FUNCTION IF EXISTS public.myllo_set_follow_up(text, date, boolean);
DROP TRIGGER IF EXISTS myllo_quote_status_follow_up ON public.quote_status;
DROP FUNCTION IF EXISTS public.myllo_quote_status_follow_up();
DROP INDEX IF EXISTS public.quote_status_follow_up_idx;
ALTER TABLE public.quote_status DROP COLUMN IF EXISTS follow_up_on, DROP COLUMN IF EXISTS follow_up_snoozed;
COMMIT;
