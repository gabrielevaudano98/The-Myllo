-- DISTRUTTIVO: si perdono il listino «I miei prezzi» e i modelli di preventivo salvati.
-- I preventivi non cambiano (le voci inserite sono copie). Dopo che la funzione ha scritto dati
-- si va solo avanti (roll-forward).
BEGIN;
DROP FUNCTION IF EXISTS public.myllo_catalog_mark_used(uuid, timestamptz);
DROP TABLE IF EXISTS public.quote_templates;
DROP TABLE IF EXISTS public.catalog_items;
DROP FUNCTION IF EXISTS public.myllo_touch_updated_at();
DELETE FROM public.myllo_migrations WHERE version = '0007';
COMMIT;
