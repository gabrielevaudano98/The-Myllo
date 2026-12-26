-- DISTRUTTIVO: si perdono le note sui clienti. Clienti, preventivi e cantieri non cambiano.
-- Dopo che la funzione ha scritto dati si va solo avanti (roll-forward).
BEGIN;
DROP TABLE IF EXISTS public.client_notes;
DROP FUNCTION IF EXISTS public.myllo_client_notes_parent();
DELETE FROM public.myllo_migrations WHERE version = '0017';
COMMIT;
