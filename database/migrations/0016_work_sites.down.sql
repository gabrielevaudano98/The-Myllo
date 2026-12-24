-- DISTRUTTIVO: si perdono i cantieri (indirizzo, note, stato). I preventivi non cambiano: il loro
-- indirizzo del lavoro resta in quote_data e `workSite.siteId` diventa un campo ignorato.
-- Dopo che la funzione ha scritto dati si va solo avanti (roll-forward).
BEGIN;
DROP TABLE IF EXISTS public.work_sites;
DROP FUNCTION IF EXISTS public.myllo_work_sites_parent();
DELETE FROM public.myllo_migrations WHERE version = '0016';
COMMIT;
