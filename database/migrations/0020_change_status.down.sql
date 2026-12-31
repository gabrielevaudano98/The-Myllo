-- Non distruttivo: stati ed eventi restano. Dall'app non si può più tornare a Bozza o Inviato, né passare da un esito all'altro.
-- NOT VALID: gli eventi 'status_changed' già scritti restano nel registro.
BEGIN;
ALTER TABLE public.quote_events DROP CONSTRAINT IF EXISTS quote_events_kind_check;
ALTER TABLE public.quote_events ADD CONSTRAINT quote_events_kind_check
  CHECK (kind IN ('sent', 'diverged', 'accepted', 'rejected', 'archived', 'unarchived')) NOT VALID;

-- La funzione torna quella della 0005.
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
  IF p_action IS NULL OR p_action NOT IN ('accept', 'reject', 'archive', 'unarchive') OR p_actor IS NULL OR p_actor = ''
     OR (p_reason IS NOT NULL AND (p_action <> 'reject' OR p_reason NOT IN ('price', 'timing', 'competitor', 'postponed', 'other'))) THEN
    RAISE EXCEPTION 'MYLLO_INVALID_TRANSITION' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.quote_status (quote_id, workspace_id) VALUES (p_quote_id, ws) ON CONFLICT (quote_id) DO NOTHING;
  SELECT * INTO st FROM public.quote_status WHERE quote_id = p_quote_id FOR UPDATE;

  IF p_event_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.quote_events e WHERE e.id = p_event_id) THEN
    replayed := true;
  ELSIF p_action IN ('accept', 'reject') THEN
    target := CASE p_action WHEN 'accept' THEN 'accepted' ELSE 'rejected' END;
    IF p_revision_id IS NOT NULL AND p_revision_id IS DISTINCT FROM st.last_sent_revision_id THEN
      RAISE EXCEPTION 'MYLLO_REVISION_SUPERSEDED' USING ERRCODE = 'MY409',
        DETAIL = 'only the last sent revision can be accepted or rejected';
    END IF;
    IF st.status = target THEN
      replayed := true; -- stesso esito già registrato (doppio tocco, app e link insieme)
    ELSIF NOT public.myllo_quote_transition_allowed(st.status, target) THEN
      RAISE EXCEPTION 'MYLLO_TRANSITION_NOT_ALLOWED' USING ERRCODE = 'MY409', DETAIL = format('%s -> %s', st.status, target);
    ELSE
      UPDATE public.quote_status SET status = target, status_changed_at = now(), status_by = p_actor,
        reject_reason = CASE WHEN target = 'rejected' THEN p_reason END
       WHERE quote_id = p_quote_id;
      INSERT INTO public.quote_events (id, workspace_id, quote_id, kind, from_status, to_status, revision_id, actor, reason)
      VALUES (coalesce(p_event_id, gen_random_uuid()), ws, p_quote_id, target, st.status, target, st.last_sent_revision_id, p_actor, p_reason);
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

DELETE FROM public.myllo_migrations WHERE version = '0020';
COMMIT;
