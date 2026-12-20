-- Reverts 0002_quote_deliveries.sql. Drops all send records.
DROP POLICY IF EXISTS quote_deliveries_webhook_update ON public.quote_deliveries;
DROP POLICY IF EXISTS quote_deliveries_webhook_select ON public.quote_deliveries;
DROP POLICY IF EXISTS quote_deliveries_owner_insert ON public.quote_deliveries;
DROP POLICY IF EXISTS quote_deliveries_owner_select ON public.quote_deliveries;
DROP TABLE IF EXISTS public.quote_deliveries;
-- The login role created manually by the owner must be dropped by them first:
--   DROP ROLE IF EXISTS <login_role>;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'myllo_webhook') THEN
    REVOKE USAGE ON SCHEMA public FROM myllo_webhook;
    DROP ROLE myllo_webhook;
  END IF;
END
$$;
