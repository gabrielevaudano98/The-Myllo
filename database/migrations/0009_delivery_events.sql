-- 0009: eventi di consegna email e limite di invio per impresa (#60). Richiede la 0004.
-- La numerazione definitiva si fissa all'integrazione (l'indice dei preventivi passa alla 0010).
--
--   1. quote_deliveries: revision_id (senza FK: un invio resta anche se la revisione non si registra)
--      e delivery_reason (categoria, mai il testo del provider: contiene l'indirizzo).
--   2. quote_delivery_events: un evento per id del provider (deduplica), senza indirizzi né nomi.
--      Un evento arrivato prima della riga di invio resta in attesa e si applica all'inserimento.
--      Lo stato è quello di grado più alto fra gli eventi: l'ordine di arrivo non conta.
--      accepted < delayed < failed < delivered < bounced < complained
--   3. myllo_send_attempts + myllo_take_send_slot: limite persistente per impresa.
-- Idempotente. Nessun dato esistente cambia.
BEGIN;

DO $$
BEGIN
  IF to_regclass('public.workspaces') IS NULL OR to_regclass('public.quote_deliveries') IS NULL THEN
    RAISE EXCEPTION '0009 richiede le migrazioni 0002 e 0004';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'myllo_webhook') THEN
    CREATE ROLE myllo_webhook NOLOGIN;
  END IF;
END
$$;

ALTER TABLE public.quote_deliveries ADD COLUMN IF NOT EXISTS revision_id uuid;
ALTER TABLE public.quote_deliveries ADD COLUMN IF NOT EXISTS delivery_reason text;

CREATE TABLE IF NOT EXISTS public.quote_delivery_events (
  event_id text PRIMARY KEY CHECK (length(event_id) BETWEEN 1 AND 128),
  provider_message_id text NOT NULL,
  delivery_id uuid REFERENCES public.quote_deliveries (id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('delivered', 'delayed', 'bounced', 'complained', 'failed')),
  reason text CHECK (reason IN ('invalid_address', 'mailbox_full', 'suppressed', 'temporary', 'other')),
  occurred_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS quote_delivery_events_message_idx ON public.quote_delivery_events (provider_message_id);
CREATE INDEX IF NOT EXISTS quote_delivery_events_delivery_idx ON public.quote_delivery_events (delivery_id, occurred_at);
CREATE INDEX IF NOT EXISTS quote_delivery_events_orphan_idx ON public.quote_delivery_events (received_at) WHERE delivery_id IS NULL;

ALTER TABLE public.quote_delivery_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.quote_delivery_events FROM PUBLIC, authenticated, anonymous;
GRANT SELECT ON public.quote_delivery_events TO authenticated;
-- Visibile chi vede la riga di invio (la RLS di quote_deliveries vale anche qui dentro).
DROP POLICY IF EXISTS quote_delivery_events_select ON public.quote_delivery_events;
CREATE POLICY quote_delivery_events_select ON public.quote_delivery_events FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.quote_deliveries d WHERE d.id = quote_delivery_events.delivery_id));

CREATE OR REPLACE FUNCTION public.myllo_delivery_rank(p_status text) RETURNS integer
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog, public AS $$
  SELECT CASE p_status WHEN 'delayed' THEN 1 WHEN 'failed' THEN 2 WHEN 'delivered' THEN 3
                       WHEN 'bounced' THEN 4 WHEN 'complained' THEN 5 ELSE 0 END
$$;

-- Interna: aggancia gli eventi alla riga di invio e ne alza lo stato. Ritorna 'applied', 'ignored' o 'pending'.
CREATE OR REPLACE FUNCTION public.myllo_apply_delivery_status(p_message_id text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  target uuid;
  best public.quote_delivery_events%ROWTYPE;
  changed integer;
BEGIN
  SELECT d.id INTO target FROM public.quote_deliveries d WHERE d.provider_message_id = p_message_id;
  IF target IS NULL THEN RETURN 'pending'; END IF;
  UPDATE public.quote_delivery_events SET delivery_id = target WHERE provider_message_id = p_message_id AND delivery_id IS NULL;
  SELECT * INTO best FROM public.quote_delivery_events e WHERE e.provider_message_id = p_message_id
   ORDER BY public.myllo_delivery_rank(e.status) DESC, e.occurred_at DESC, e.event_id LIMIT 1;
  IF NOT FOUND THEN RETURN 'ignored'; END IF;
  UPDATE public.quote_deliveries SET status = best.status, delivery_reason = best.reason,
         last_event_at = best.occurred_at, updated_at = now()
   WHERE id = target AND public.myllo_delivery_rank(status) < public.myllo_delivery_rank(best.status);
  GET DIAGNOSTICS changed = ROW_COUNT;
  RETURN CASE WHEN changed > 0 THEN 'applied' ELSE 'ignored' END;
END
$$;

-- Unico ingresso del webhook. Idempotente per p_event_id (svix-id).
CREATE OR REPLACE FUNCTION public.myllo_apply_delivery_event(
  p_event_id text, p_message_id text, p_status text, p_reason text DEFAULT NULL, p_occurred_at timestamptz DEFAULT NULL
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  inserted integer;
BEGIN
  -- Serializza con l'inserimento della riga di invio dello stesso messaggio.
  PERFORM pg_advisory_xact_lock(hashtextextended('myllo_delivery:' || p_message_id, 0));
  INSERT INTO public.quote_delivery_events (event_id, provider_message_id, status, reason, occurred_at)
  VALUES (p_event_id, p_message_id, p_status, p_reason, LEAST(coalesce(p_occurred_at, now()), now()))
  ON CONFLICT (event_id) DO NOTHING;
  GET DIAGNOSTICS inserted = ROW_COUNT;
  IF inserted = 0 THEN RETURN 'duplicate'; END IF;
  -- Eventi di messaggi che non sono preventivi (es. email di accesso): non si conservano a lungo.
  DELETE FROM public.quote_delivery_events WHERE delivery_id IS NULL AND received_at < now() - interval '7 days';
  RETURN public.myllo_apply_delivery_status(p_message_id);
END
$$;

CREATE OR REPLACE FUNCTION public.myllo_delivery_inserted() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NEW.provider_message_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('myllo_delivery:' || NEW.provider_message_id, 0));
    PERFORM public.myllo_apply_delivery_status(NEW.provider_message_id);
  END IF;
  RETURN NULL;
END
$$;
DROP TRIGGER IF EXISTS myllo_deliveries_pending_events ON public.quote_deliveries;
CREATE TRIGGER myllo_deliveries_pending_events AFTER INSERT ON public.quote_deliveries
  FOR EACH ROW EXECUTE FUNCTION public.myllo_delivery_inserted();

REVOKE ALL ON FUNCTION public.myllo_apply_delivery_status(text) FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.myllo_delivery_inserted() FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.myllo_apply_delivery_event(text, text, text, text, timestamptz) FROM PUBLIC, anonymous, authenticated;
GRANT EXECUTE ON FUNCTION public.myllo_apply_delivery_event(text, text, text, text, timestamptz) TO myllo_webhook;

-- ---------------------------------------------------------------------------
-- Limite di invio persistente per impresa: 20 al minuto, 200 nelle 24 ore.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.myllo_send_attempts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS myllo_send_attempts_idx ON public.myllo_send_attempts (workspace_id, created_at);
ALTER TABLE public.myllo_send_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.myllo_send_attempts FROM PUBLIC, authenticated, anonymous;

-- Ritorna 0 (tentativo registrato) oppure i secondi da attendere.
CREATE OR REPLACE FUNCTION public.myllo_take_send_slot(p_quote_id text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  ws text;
  uid text := auth.user_id()::text;
  oldest timestamptz;
  recent integer;
BEGIN
  SELECT q.workspace_id INTO ws FROM public.quotes q WHERE q.id = p_quote_id;
  IF uid IS NULL OR ws IS NULL OR NOT EXISTS (SELECT 1 FROM public.workspace_members m
       WHERE m.workspace_id = ws AND m.user_id = uid AND m.role IN ('owner', 'member')) THEN
    RAISE EXCEPTION 'MYLLO_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('myllo_send:' || ws, 0));
  DELETE FROM public.myllo_send_attempts WHERE workspace_id = ws AND created_at <= now() - interval '24 hours';
  SELECT count(*), min(created_at) INTO recent, oldest FROM public.myllo_send_attempts
   WHERE workspace_id = ws AND created_at > now() - interval '60 seconds';
  IF recent >= 20 THEN
    RETURN GREATEST(1, ceil(extract(epoch FROM oldest + interval '60 seconds' - now()))::integer);
  END IF;
  SELECT count(*), min(created_at) INTO recent, oldest FROM public.myllo_send_attempts WHERE workspace_id = ws;
  IF recent >= 200 THEN
    RETURN GREATEST(1, ceil(extract(epoch FROM oldest + interval '24 hours' - now()))::integer);
  END IF;
  INSERT INTO public.myllo_send_attempts (workspace_id) VALUES (ws);
  RETURN 0;
END
$$;
REVOKE ALL ON FUNCTION public.myllo_take_send_slot(text) FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.myllo_take_send_slot(text) TO authenticated;

INSERT INTO public.myllo_migrations (version, name) VALUES ('0009', 'delivery_events') ON CONFLICT (version) DO NOTHING;

COMMIT;
