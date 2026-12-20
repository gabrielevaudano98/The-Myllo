-- 0002: persistent send records (#34). Additive only: no existing table is altered.
-- Stores NO recipient address or name; the recipient is shown from the client record.
-- Idempotent: safe to run more than once.

CREATE TABLE IF NOT EXISTS public.quote_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
  quote_id text NOT NULL REFERENCES public.quotes (id) ON DELETE CASCADE,
  client_id text NOT NULL,
  provider text NOT NULL DEFAULT 'resend',
  provider_message_id text UNIQUE,
  idempotency_key text NOT NULL,
  status text NOT NULL CHECK (status IN ('accepted', 'delivered', 'delayed', 'bounced', 'complained', 'failed')),
  document_sha256 text,
  document_bytes int,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_event_at timestamptz
);
CREATE INDEX IF NOT EXISTS quote_deliveries_user_quote_idx
  ON public.quote_deliveries (user_id, quote_id, created_at DESC);

ALTER TABLE public.quote_deliveries ENABLE ROW LEVEL SECURITY;

-- Owners can read and insert their own rows. No UPDATE/DELETE for users:
-- outcomes are written only by the webhook role below.
DROP POLICY IF EXISTS quote_deliveries_owner_select ON public.quote_deliveries;
CREATE POLICY quote_deliveries_owner_select ON public.quote_deliveries
  FOR SELECT TO authenticated
  USING (user_id = auth.user_id()::text);

DROP POLICY IF EXISTS quote_deliveries_owner_insert ON public.quote_deliveries;
CREATE POLICY quote_deliveries_owner_insert ON public.quote_deliveries
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.user_id()::text
    AND EXISTS (
      SELECT 1 FROM public.quotes q
      WHERE q.id = quote_id AND q.client_id = quote_deliveries.client_id AND q.user_id = auth.user_id()::text
    )
  );

GRANT SELECT, INSERT ON public.quote_deliveries TO authenticated;

-- Webhook role: NOLOGIN here. The owner creates the real login role and grants
-- it myllo_webhook manually (see docs/DELIVERY-WEBHOOK.md); no password lives in the repo.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'myllo_webhook') THEN
    CREATE ROLE myllo_webhook NOLOGIN;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO myllo_webhook;
GRANT SELECT (provider_message_id, status) ON public.quote_deliveries TO myllo_webhook;
GRANT UPDATE (status, last_event_at, updated_at) ON public.quote_deliveries TO myllo_webhook;

DROP POLICY IF EXISTS quote_deliveries_webhook_select ON public.quote_deliveries;
CREATE POLICY quote_deliveries_webhook_select ON public.quote_deliveries
  FOR SELECT TO myllo_webhook USING (true);

DROP POLICY IF EXISTS quote_deliveries_webhook_update ON public.quote_deliveries;
CREATE POLICY quote_deliveries_webhook_update ON public.quote_deliveries
  FOR UPDATE TO myllo_webhook USING (true) WITH CHECK (true);
