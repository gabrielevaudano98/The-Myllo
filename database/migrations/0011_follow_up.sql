-- 0011: «Ricordami di richiamare» (#64 ridotta). Richiede la 0005.
--
--   1. quote_status.follow_up_on (giorno di calendario italiano) e follow_up_snoozed («Rimanda» usato).
--   2. myllo_set_follow_up: unica scrittura (la tabella non ha grant di scrittura); Titolare o
--      Collaboratore dell'impresa del preventivo; p_follow_up_on NULL = «Fatto».
--   3. Accettato o rifiutato (dall'app o dal link del cliente) chiude il promemoria da solo.
-- Idempotente. Nessun dato esistente cambia.
BEGIN;

DO $$
BEGIN
  IF to_regclass('public.quote_status') IS NULL
     OR to_regprocedure('public.myllo_rev_require_role(text, text[])') IS NULL THEN
    RAISE EXCEPTION '0011 richiede la migrazione 0005_revisions_status';
  END IF;
END
$$;

ALTER TABLE public.quote_status ADD COLUMN IF NOT EXISTS follow_up_on date;
ALTER TABLE public.quote_status ADD COLUMN IF NOT EXISTS follow_up_snoozed boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS quote_status_follow_up_idx ON public.quote_status (workspace_id, follow_up_on)
  WHERE follow_up_on IS NOT NULL;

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
REVOKE ALL ON FUNCTION public.myllo_quote_status_follow_up() FROM PUBLIC, anonymous, authenticated;
DROP TRIGGER IF EXISTS myllo_quote_status_follow_up ON public.quote_status;
CREATE TRIGGER myllo_quote_status_follow_up BEFORE INSERT OR UPDATE ON public.quote_status
  FOR EACH ROW EXECUTE FUNCTION public.myllo_quote_status_follow_up();

-- Idempotente per natura (stesso valore = nessuna scrittura). Su un preventivo già accettato o
-- rifiutato non scrive nulla e non fallisce: un promemoria rimasto in coda offline non deve bloccarla.
CREATE OR REPLACE FUNCTION public.myllo_set_follow_up(p_quote_id text, p_follow_up_on date, p_snoozed boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  ws text;
  st public.quote_status%ROWTYPE;
  snoozed boolean := p_follow_up_on IS NOT NULL AND coalesce(p_snoozed, false);
BEGIN
  SELECT q.workspace_id INTO ws FROM public.quotes q WHERE q.id = p_quote_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'MYLLO_QUOTE_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  PERFORM public.myllo_rev_require_role(ws, ARRAY['owner', 'member']);
  IF p_follow_up_on IS NOT NULL AND (p_follow_up_on < DATE '2020-01-01' OR p_follow_up_on > current_date + 800) THEN
    RAISE EXCEPTION 'MYLLO_INVALID_FOLLOW_UP' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO st FROM public.quote_status WHERE quote_id = p_quote_id FOR UPDATE;
  IF p_follow_up_on IS NOT NULL AND coalesce(st.status, 'draft') = 'draft' THEN
    RAISE EXCEPTION 'MYLLO_FOLLOW_UP_NOT_SENT' USING ERRCODE = 'MY409',
      DETAIL = 'a follow-up can be set only on a sent quote';
  END IF;
  IF st.quote_id IS NOT NULL
     AND (p_follow_up_on IS NULL OR st.status = 'sent')
     AND (st.follow_up_on IS DISTINCT FROM p_follow_up_on OR st.follow_up_snoozed IS DISTINCT FROM snoozed) THEN
    UPDATE public.quote_status SET follow_up_on = p_follow_up_on, follow_up_snoozed = snoozed
     WHERE quote_id = p_quote_id RETURNING * INTO st;
  END IF;

  RETURN jsonb_build_object('quote_id', p_quote_id, 'status', coalesce(st.status, 'draft'),
    'follow_up_on', st.follow_up_on, 'follow_up_snoozed', coalesce(st.follow_up_snoozed, false));
END
$$;
REVOKE ALL ON FUNCTION public.myllo_set_follow_up(text, date, boolean) FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.myllo_set_follow_up(text, date, boolean) TO authenticated;

INSERT INTO public.myllo_migrations (version, name) VALUES ('0011', 'follow_up') ON CONFLICT (version) DO NOTHING;

COMMIT;
