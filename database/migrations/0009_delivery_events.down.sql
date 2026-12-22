-- DISTRUTTIVO: elimina la cronologia degli eventi di consegna, i motivi di mancata consegna, il legame
-- invio -> revisione e i contatori del limite di invio. Gli stati già scritti su quote_deliveries restano.
BEGIN;
DELETE FROM public.myllo_migrations WHERE version = '0009';
DROP TRIGGER IF EXISTS myllo_deliveries_pending_events ON public.quote_deliveries;
DROP FUNCTION IF EXISTS public.myllo_take_send_slot(text);
DROP FUNCTION IF EXISTS public.myllo_delivery_inserted();
DROP FUNCTION IF EXISTS public.myllo_apply_delivery_event(text, text, text, text, timestamptz);
DROP FUNCTION IF EXISTS public.myllo_apply_delivery_status(text);
DROP TABLE IF EXISTS public.quote_delivery_events;
DROP FUNCTION IF EXISTS public.myllo_delivery_rank(text);
DROP TABLE IF EXISTS public.myllo_send_attempts;
ALTER TABLE public.quote_deliveries DROP COLUMN IF EXISTS revision_id, DROP COLUMN IF EXISTS delivery_reason;
COMMIT;
