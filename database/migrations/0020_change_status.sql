-- 0020 «Cambia stato»: l'impresa può portare un preventivo da qualunque stato a qualunque altro.
--   1. myllo_apply_transition accetta anche 'send' (Inviato) e 'draft' (Bozza), e per chi è nell'impresa
--      non applica più la tabella delle transizioni. Il cliente dal link resta vincolato.
--   2. quote_events: tipo 'status_changed' per i ritorni a Inviato o Bozza fatti a mano (nessuna versione registrata).
-- myllo_quote_transition_allowed (0005) non cambia. Le app già aperte continuano a funzionare.
-- Richiede 0005 e 0011. Indipendente dalla 0019. Idempotente. Applicabile dal proprietario non superuser.
BEGIN;

DO $$
BEGIN
  IF to_regclass('public.quote_events') IS NULL
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'quote_status' AND column_name = 'follow_up_snoozed') THEN
    RAISE EXCEPTION '0020 richiede le migrazioni 0005_revisions_status e 0011_follow_up';
  END IF;
END $$;

ALTER TABLE public.quote_events DROP CONSTRAINT IF EXISTS quote_events_kind_check;
ALTER TABLE public.quote_events ADD CONSTRAINT quote_events_kind_check
  CHECK (kind IN ('sent', 'diverged', 'accepted', 'rejected', 'archived', 'unarchived', 'status_changed'));

CREATE OR REPLACE FUNCTION public.myllo_apply_transition(
  p_quote_id text, p_action text, p_actor text, p_revision_id uuid DEFAULT NULL, p_reason text DEFAULT NULL, p_event_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  ws text;
  st public.quote_status%ROWTYPE;
  target text;
  replayed boolean := false;
BEGIN
  SELECT q.workspace_id INTO ws FROM public.quotes q WHERE q.id = p_quote_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'MYLLO_QUOTE_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('accept', 'reject', 'send', 'draft', 'archive', 'unarchive') OR p_actor IS NULL OR p_actor = ''
     OR (p_reason IS NOT NULL AND (p_action <> 'reject' OR p_reason NOT IN ('price', 'timing', 'competitor', 'postponed', 'other'))) THEN
    RAISE EXCEPTION 'MYLLO_INVALID_TRANSITION' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.quote_status (quote_id, workspace_id) VALUES (p_quote_id, ws) ON CONFLICT (quote_id) DO NOTHING;
  SELECT * INTO st FROM public.quote_status WHERE quote_id = p_quote_id FOR UPDATE;

  IF p_event_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.quote_events e WHERE e.id = p_event_id) THEN
    replayed := true;
  ELSIF p_action IN ('accept', 'reject', 'send', 'draft') THEN
    target := CASE p_action WHEN 'accept' THEN 'accepted' WHEN 'reject' THEN 'rejected' WHEN 'send' THEN 'sent' ELSE 'draft' END;
    IF p_revision_id IS NOT NULL AND p_revision_id IS DISTINCT FROM st.last_sent_revision_id THEN
      RAISE EXCEPTION 'MYLLO_REVISION_SUPERSEDED' USING ERRCODE = 'MY409',
        DETAIL = 'only the last sent revision can be accepted or rejected';
    END IF;
    IF st.status = target THEN
      replayed := true; -- stesso esito già registrato (doppio tocco, app e link insieme)
    -- Il cliente risponde solo a un preventivo in attesa: una decisione già segnata dall'impresa resta la sua.
    -- Una bozza che ha già una versione inviata (riportata indietro a mano) è ancora un'offerta in mano al cliente.
    ELSIF p_actor = 'client' AND NOT (target IN ('accepted', 'rejected')
          AND (st.status = 'sent' OR (st.status = 'draft' AND st.last_sent_revision_id IS NOT NULL))) THEN
      RAISE EXCEPTION 'MYLLO_TRANSITION_NOT_ALLOWED' USING ERRCODE = 'MY409', DETAIL = format('%s -> %s', st.status, target);
    ELSE
      UPDATE public.quote_status SET status = target, status_changed_at = now(), status_by = p_actor,
        reject_reason = CASE WHEN target = 'rejected' THEN p_reason END,
        -- A mano non c'è una versione: «Inviato» conta da adesso, se prima non era partito nulla.
        last_sent_at = CASE WHEN target = 'sent' THEN coalesce(last_sent_at, now())
                            WHEN target = 'draft' AND last_sent_revision_id IS NULL THEN NULL ELSE last_sent_at END,
        follow_up_on = CASE WHEN target = 'sent' THEN follow_up_on END,
        follow_up_snoozed = CASE WHEN target = 'sent' THEN follow_up_snoozed ELSE false END
       WHERE quote_id = p_quote_id;
      INSERT INTO public.quote_events (id, workspace_id, quote_id, kind, from_status, to_status, revision_id, actor, reason)
      VALUES (coalesce(p_event_id, gen_random_uuid()), ws, p_quote_id,
        CASE WHEN target IN ('accepted', 'rejected') THEN target ELSE 'status_changed' END, st.status, target, st.last_sent_revision_id, p_actor, p_reason);
    END IF;
  ELSE
    IF (p_action = 'archive') = (st.archived_at IS NOT NULL) THEN
      replayed := true;
    ELSE
      UPDATE public.quote_status SET archived_at = CASE WHEN p_action = 'archive' THEN now() END WHERE quote_id = p_quote_id;
      INSERT INTO public.quote_events (id, workspace_id, quote_id, kind, from_status, to_status, actor)
      VALUES (coalesce(p_event_id, gen_random_uuid()), ws, p_quote_id, CASE p_action WHEN 'archive' THEN 'archived' ELSE 'unarchived' END,
        st.status, st.status, p_actor);
    END IF;
  END IF;

  SELECT * INTO st FROM public.quote_status WHERE quote_id = p_quote_id;
  RETURN jsonb_build_object('quote_id', st.quote_id, 'status', st.status, 'valid_until', st.valid_until,
    'status_changed_at', st.status_changed_at, 'status_by', st.status_by, 'reject_reason', st.reject_reason,
    'last_sent_revision_id', st.last_sent_revision_id, 'last_sent_at', st.last_sent_at, 'archived_at', st.archived_at,
    'replayed', replayed);
END
$$;
REVOKE ALL ON FUNCTION public.myllo_apply_transition(text, text, text, uuid, text, uuid) FROM PUBLIC, anonymous, authenticated;

INSERT INTO public.myllo_migrations (version, name) VALUES ('0020', 'change_status') ON CONFLICT (version) DO NOTHING;
COMMIT;
