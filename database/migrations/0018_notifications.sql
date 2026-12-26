-- 0018: notifiche sul dispositivo per attività e richiami, e persona che deve richiamare.
-- Requires 0004 (workspaces), 0006 (myllo_uid), 0008 (ruolo myllo_maintenance), 0011 (follow_up_on), 0017 (client_notes).
--
--   1. push_devices: i dispositivi su cui una persona ha acceso le notifiche. Nessun accesso diretto: solo le RPC.
--   2. quote_status.follow_up_assignee + myllo_assign_follow_up: chi deve richiamare.
--   3. notification_log + myllo_notifications_claim / _done: cosa avvisare adesso, una volta sola.
-- Orari italiani. Additiva e idempotente: nessun dato esistente cambia.
BEGIN;

DO $$
BEGIN
  IF to_regclass('public.client_notes') IS NULL OR to_regprocedure('public.myllo_set_follow_up(text, date, boolean)') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'myllo_maintenance') THEN
    RAISE EXCEPTION '0018 richiede le migrazioni 0008, 0011 e 0017';
  END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- 1. Dispositivi
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.push_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
  -- Indirizzo del servizio push del browser. Solo servizi noti: il server vi fa una richiesta.
  endpoint text NOT NULL UNIQUE CHECK (char_length(endpoint) <= 1000 AND endpoint ~
    '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)/'),
  p256dh text NOT NULL CHECK (p256dh ~ '^[A-Za-z0-9_-]{80,100}$'),
  auth text NOT NULL CHECK (auth ~ '^[A-Za-z0-9_-]{16,40}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_devices_user_idx ON public.push_devices (user_id, seen_at DESC);
ALTER TABLE public.push_devices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.push_devices FROM PUBLIC, authenticated, anonymous;

-- Lo stesso dispositivo appartiene all'ultima persona che ha acceso le notifiche lì. Al massimo 10 a testa.
CREATE OR REPLACE FUNCTION public.myllo_push_save(p_endpoint text, p_p256dh text, p_auth text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE uid text := public.myllo_uid();
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'MYLLO_NOT_AUTHENTICATED' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.push_devices (user_id, endpoint, p256dh, auth) VALUES (uid, p_endpoint, p_p256dh, p_auth)
  ON CONFLICT (endpoint) DO UPDATE SET user_id = uid, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, seen_at = now();
  DELETE FROM public.push_devices WHERE id IN (
    SELECT id FROM public.push_devices WHERE user_id = uid ORDER BY seen_at DESC, id OFFSET 10);
END
$$;
CREATE OR REPLACE FUNCTION public.myllo_push_remove(p_endpoint text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  DELETE FROM public.push_devices WHERE endpoint = p_endpoint AND user_id = public.myllo_uid();
$$;
REVOKE ALL ON FUNCTION public.myllo_push_save(text, text, text), public.myllo_push_remove(text) FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.myllo_push_save(text, text, text), public.myllo_push_remove(text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. Chi deve richiamare
-- ---------------------------------------------------------------------------
ALTER TABLE public.quote_status ADD COLUMN IF NOT EXISTS follow_up_assignee text; -- membro dell'impresa; NULL = nessuno in particolare

CREATE OR REPLACE FUNCTION public.myllo_quote_status_follow_up() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NEW.status IN ('accepted', 'rejected') THEN
    NEW.follow_up_on := NULL;
    NEW.follow_up_snoozed := false;
  END IF;
  -- Senza richiamo non c'è chi lo deve fare.
  IF NEW.follow_up_on IS NULL THEN
    NEW.follow_up_assignee := NULL;
  END IF;
  RETURN NEW;
END
$$;

-- Dopo myllo_set_follow_up. Senza un richiamo in programma, o per chi non è nell'impresa, non assegna nessuno.
CREATE OR REPLACE FUNCTION public.myllo_assign_follow_up(p_quote_id text, p_assignee text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  ws text;
  who text := p_assignee;
BEGIN
  SELECT q.workspace_id INTO ws FROM public.quotes q WHERE q.id = p_quote_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'MYLLO_QUOTE_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.myllo_rev_require_role(ws, ARRAY['owner', 'member']);
  IF NOT EXISTS (SELECT 1 FROM public.workspace_members m WHERE m.workspace_id = ws AND m.user_id = who) THEN who := NULL; END IF;
  UPDATE public.quote_status SET follow_up_assignee = who
   WHERE quote_id = p_quote_id AND follow_up_on IS NOT NULL AND follow_up_assignee IS DISTINCT FROM who;
END
$$;
REVOKE ALL ON FUNCTION public.myllo_assign_follow_up(text, text) FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.myllo_assign_follow_up(text, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 3. Avvisi da mandare adesso (api/cron/notifications.ts, ruolo myllo_maintenance)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notification_log (
  user_id text NOT NULL,
  item text NOT NULL,  -- note:<id> oppure call:<preventivo>
  due text NOT NULL,   -- giorno, o giorno e ora: spostare la scadenza fa ripartire l'avviso
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, item, due)
);
CREATE INDEX IF NOT EXISTS notification_log_workspace_idx ON public.notification_log (workspace_id);
ALTER TABLE public.notification_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notification_log FROM PUBLIC, authenticated, anonymous;

-- A chi: la persona assegnata, altrimenti chi ha scritto l'attività o il preventivo, altrimenti il Titolare.
-- Quando:
--   * con un'ora: da p_lead_minutes prima fino a 2 ore dopo;
--   * solo il giorno: dalle 8 alle 21 di quel giorno. Chi scrive per sé un'attività per oggi dopo le 8 la conosce già.
-- La riga in notification_log è scritta qui: due esecuzioni insieme non avvisano due volte.
CREATE OR REPLACE FUNCTION public.myllo_notifications_claim(p_lead_minutes integer DEFAULT 30, p_now timestamptz DEFAULT now()) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  lead_time interval := make_interval(mins => least(greatest(coalesce(p_lead_minutes, 30), 0), 120));
  local_now timestamp := p_now AT TIME ZONE 'Europe/Rome';
  today date := local_now::date;
  morning timestamptz := (today + time '08:00') AT TIME ZONE 'Europe/Rome';
  day_open boolean := local_now::time >= time '08:00' AND local_now::time < time '21:00';
  result jsonb;
BEGIN
  DELETE FROM public.notification_log WHERE sent_at < p_now - interval '30 days';
  -- Chi non è più in nessuna impresa non riceve più nulla.
  DELETE FROM public.push_devices d WHERE NOT EXISTS (SELECT 1 FROM public.workspace_members m WHERE m.user_id = d.user_id);

  WITH items AS (
    SELECT n.workspace_id, n.assignee, n.user_id AS author, n.created_at, 'note:' || n.id AS item, n.due_on, n.due_time,
           'task' AS kind, n.client_id, n.quote_id, c.name AS client_name, left(n.body, 200) AS body
      FROM public.client_notes n JOIN public.clients c ON c.id = n.client_id LEFT JOIN public.quotes q ON q.id = n.quote_id
     WHERE n.done_at IS NULL AND n.due_on BETWEEN today - 1 AND today + 1 AND c.deleted_at IS NULL AND q.deleted_at IS NULL AND btrim(n.body) <> ''
       -- «Note e attività» spente nelle Impostazioni: niente avvisi sulle attività.
       AND NOT EXISTS (SELECT 1 FROM public.company_settings cs WHERE cs.workspace_id = n.workspace_id AND cs.settings ->> 'notes' = 'false')
    UNION ALL
    SELECT s.workspace_id, s.follow_up_assignee, q.user_id, '-infinity'::timestamptz, 'call:' || s.quote_id, s.follow_up_on, NULL::time,
           'call', q.client_id, s.quote_id, c.name, NULL
      FROM public.quote_status s
      JOIN public.quotes q ON q.id = s.quote_id
      JOIN public.clients c ON c.id = q.client_id
     WHERE s.follow_up_on = today AND s.status = 'sent' AND s.archived_at IS NULL AND q.deleted_at IS NULL AND c.deleted_at IS NULL
       -- «Stati e richiami» spenti nelle Impostazioni: niente avvisi sui richiami.
       AND NOT EXISTS (SELECT 1 FROM public.company_settings cs WHERE cs.workspace_id = s.workspace_id AND cs.settings ->> 'crm' = 'false')
  ), addressed AS (
    SELECT i.*, coalesce(
        (SELECT m.user_id FROM public.workspace_members m WHERE m.workspace_id = i.workspace_id AND m.user_id = i.assignee),
        (SELECT m.user_id FROM public.workspace_members m WHERE m.workspace_id = i.workspace_id AND m.user_id = i.author),
        (SELECT m.user_id FROM public.workspace_members m WHERE m.workspace_id = i.workspace_id AND m.role = 'owner' ORDER BY m.created_at, m.user_id LIMIT 1)
      ) AS recipient,
      (i.due_on + i.due_time) AT TIME ZONE 'Europe/Rome' AS due_at
      FROM items i
  ), due AS (
    SELECT a.* FROM addressed a
     WHERE EXISTS (SELECT 1 FROM public.push_devices d WHERE d.user_id = a.recipient)
       AND CASE WHEN a.due_at IS NOT NULL
             THEN a.due_at <= p_now + lead_time AND a.due_at > p_now - interval '2 hours' AND a.created_at < a.due_at
             ELSE day_open AND a.due_on = today AND (a.created_at < morning OR a.author <> a.recipient) END
     ORDER BY a.due_on, a.due_time NULLS FIRST, a.item
     LIMIT 1000
  ), claimed AS (
    INSERT INTO public.notification_log (user_id, item, due, workspace_id)
      SELECT recipient, item, to_char(due_on, 'YYYY-MM-DD') || coalesce(' ' || to_char(due_time, 'HH24:MI'), ''), workspace_id FROM due
      ON CONFLICT (user_id, item, due) DO NOTHING
      RETURNING user_id, item, due
  ), people AS (
    SELECT c.user_id, jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'item', c.item, 'due', c.due, 'kind', d.kind, 'time', to_char(d.due_time, 'HH24:MI'), 'tomorrow', d.due_on > today OR NULL,
        'clientId', d.client_id, 'quoteId', d.quote_id, 'client', d.client_name, 'text', d.body)) ORDER BY d.due_at NULLS FIRST, d.kind, d.client_name, c.item) AS items
      FROM claimed c JOIN due d ON d.recipient = c.user_id AND d.item = c.item
     GROUP BY c.user_id
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('user', p.user_id, 'items', p.items, 'devices',
      (SELECT jsonb_agg(jsonb_build_object('id', d.id, 'endpoint', d.endpoint, 'p256dh', d.p256dh, 'auth', d.auth)) FROM public.push_devices d WHERE d.user_id = p.user_id)
    )), '[]'::jsonb) INTO result FROM people p;
  RETURN result;
END
$$;

-- Esito: i dispositivi che non esistono più escono; gli avvisi non arrivati a nessun dispositivo si ritentano.
CREATE OR REPLACE FUNCTION public.myllo_notifications_done(p_gone jsonb, p_retry jsonb DEFAULT '[]') RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE n integer;
BEGIN
  DELETE FROM public.push_devices WHERE id IN (SELECT value::uuid FROM jsonb_array_elements_text(p_gone));
  GET DIAGNOSTICS n = ROW_COUNT;
  DELETE FROM public.notification_log l USING jsonb_to_recordset(p_retry) AS r("user" text, item text, due text)
   WHERE l.user_id = r."user" AND l.item = r.item AND l.due = r.due;
  RETURN n;
END
$$;
REVOKE ALL ON FUNCTION public.myllo_notifications_claim(integer, timestamptz), public.myllo_notifications_done(jsonb, jsonb)
  FROM PUBLIC, authenticated, anonymous;
GRANT EXECUTE ON FUNCTION public.myllo_notifications_claim(integer, timestamptz), public.myllo_notifications_done(jsonb, jsonb)
  TO myllo_maintenance;

INSERT INTO public.myllo_migrations (version, name) VALUES ('0018', 'notifications') ON CONFLICT (version) DO NOTHING;

COMMIT;
