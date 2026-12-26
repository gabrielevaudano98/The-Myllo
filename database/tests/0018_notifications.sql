-- 0018: dispositivi, persona del richiamo, avvisi una volta sola e all'ora italiana giusta.
-- Id sintetici; il runner annulla. Orari fissi: 15 giugno 2026 (Roma = UTC+2) e 15 gennaio 2026 (UTC+1).
INSERT INTO public.workspaces (id, name, auto_created, created_by) VALUES
  ('ws_t018-A', 'A', true, 't018-A'), ('ws_t018-B', 'B', true, 't018-B') ON CONFLICT DO NOTHING;
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  ('ws_t018-A', 't018-A', 'owner'), ('ws_t018-B', 't018-B', 'owner'), ('ws_t018-A', 't018-M', 'member') ON CONFLICT DO NOTHING;
INSERT INTO public.clients (id, user_id, workspace_id, name) VALUES
  ('t018-c1', 't018-A', 'ws_t018-A', 'Cliente A'), ('t018-c2', 't018-A', 'ws_t018-A', 'Cliente nel cestino');
UPDATE public.clients SET deleted_at = now() WHERE id = 't018-c2';

-- Dispositivi: solo dalle RPC, solo servizi push noti, uno per indirizzo.
SET ROLE authenticated;
SET app.uid = 't018-A';
SELECT public.myllo_push_save('https://fcm.googleapis.com/fcm/send/t018-1', repeat('A', 87), repeat('B', 22));
DO $$ BEGIN
  BEGIN
    PERFORM public.myllo_push_save('https://interno.example.invalid/x', repeat('A', 87), repeat('B', 22));
    ASSERT false, 'indirizzo qualsiasi accettato';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM public.myllo_push_save('https://fcm.googleapis.com.example.invalid/x', repeat('A', 87), repeat('B', 22));
    ASSERT false, 'dominio che imita un servizio push';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM 1 FROM public.push_devices;
    ASSERT false, 'lettura diretta dei dispositivi';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.myllo_notifications_claim();
    ASSERT false, 'avvisi letti da un utente';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET app.uid = 't018-B';
SELECT public.myllo_push_remove('https://fcm.googleapis.com/fcm/send/t018-1');
SET app.uid = 't018-M';
SELECT public.myllo_push_save('https://web.push.apple.com/t018-2', repeat('A', 87), repeat('B', 22));
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.push_devices WHERE user_id = 't018-A') = 1, 'B ha tolto il dispositivo di A';
END $$;

-- L'ora di creazione la mette il server: qui serve scelta.
ALTER TABLE public.client_notes DISABLE TRIGGER myllo_client_notes_touch;
-- Attività: giorno, ora esatta, assegnata, fatta, cliente nel cestino, senza testo.
INSERT INTO public.client_notes (id, workspace_id, user_id, client_id, kind, body, due_on, due_time, assignee, done_at, created_at) VALUES
  ('00000000-0000-4000-8000-000000018001', 'ws_t018-A', 't018-A', 't018-c1', 'task', 'Comprare la pittura', '2026-06-15', NULL, NULL, NULL, '2026-01-01'),
  ('00000000-0000-4000-8000-000000018002', 'ws_t018-A', 't018-A', 't018-c1', 'task', 'Sopralluogo', '2026-06-15', '15:30', 't018-M', NULL, '2026-01-01'),
  ('00000000-0000-4000-8000-000000018003', 'ws_t018-A', 't018-A', 't018-c1', 'task', 'Già fatta', '2026-06-15', NULL, NULL, now(), '2026-01-01'),
  ('00000000-0000-4000-8000-000000018004', 'ws_t018-A', 't018-A', 't018-c2', 'task', 'Cliente eliminato', '2026-06-15', NULL, NULL, NULL, '2026-01-01'),
  ('00000000-0000-4000-8000-000000018005', 'ws_t018-A', 't018-A', 't018-c1', 'task', 'Domani', '2026-06-16', NULL, NULL, NULL, '2026-01-01'),
  ('00000000-0000-4000-8000-000000018006', 'ws_t018-A', 't018-A', 't018-c1', 'task', 'D''inverno', '2026-01-15', NULL, NULL, NULL, '2026-01-01');

-- Il richiamo: lo assegna un membro, solo a chi è nell'impresa.
INSERT INTO public.quotes (id, user_id, client_id, workspace_id, quote_data) VALUES ('t018-q1', 't018-A', 't018-c1', 'ws_t018-A', '{}');
INSERT INTO public.quote_status (quote_id, workspace_id, status, follow_up_on) VALUES ('t018-q1', 'ws_t018-A', 'sent', '2026-06-15')
  ON CONFLICT (quote_id) DO UPDATE SET status = 'sent', follow_up_on = '2026-06-15';
SET ROLE authenticated;
SET app.uid = 't018-B';
DO $$ BEGIN
  BEGIN
    PERFORM public.myllo_assign_follow_up('t018-q1', 't018-B');
    ASSERT false, 'richiamo assegnato da fuori impresa';
  EXCEPTION WHEN insufficient_privilege OR raise_exception THEN NULL; END;
END $$;
SET app.uid = 't018-A';
SELECT public.myllo_assign_follow_up('t018-q1', 't018-M');
SELECT public.myllo_assign_follow_up('t018-q1', 't018-B');
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT follow_up_assignee IS NULL FROM public.quote_status WHERE quote_id = 't018-q1'), 'assegnato a chi non è nell''impresa';
END $$;
SET ROLE authenticated;
SELECT public.myllo_assign_follow_up('t018-q1', 't018-M');
RESET ROLE;

DO $$ BEGIN
  ASSERT has_function_privilege('myllo_maintenance', 'public.myllo_notifications_claim(integer, timestamptz)', 'EXECUTE')
    AND NOT has_table_privilege('myllo_maintenance', 'public.push_devices', 'SELECT'), 'permessi del cron';
END $$;
DO $$
DECLARE
  r jsonb;
  function_a text := '$[*] ? (@.user == "t018-A").items[*].item';
  function_m text := '$[*] ? (@.user == "t018-M").items[*].item';
BEGIN
  -- 7:59 in Italia: niente. 8:00: le cose del giorno, a ciascuno le sue.
  r := public.myllo_notifications_claim(30, '2026-06-15T05:59:00Z');
  ASSERT NOT jsonb_path_exists(r, '$[*] ? (@.user starts with "t018-")'), 'avviso prima delle 8';
  r := public.myllo_notifications_claim(30, '2026-06-15T06:00:00Z');
  ASSERT jsonb_path_query_array(r, function_a::jsonpath) = '["note:00000000-0000-4000-8000-000000018001"]', 'cose del giorno di A: ' || r::text;
  ASSERT jsonb_path_query_array(r, function_m::jsonpath) = '["call:t018-q1"]', 'richiamo assegnato a M: ' || r::text;
  ASSERT r @> '[{"user": "t018-M", "devices": [{"endpoint": "https://web.push.apple.com/t018-2"}]}]', 'dispositivo di M';
  -- Una volta sola.
  r := public.myllo_notifications_claim(30, '2026-06-15T06:15:00Z');
  ASSERT NOT jsonb_path_exists(r, '$[*] ? (@.user starts with "t018-")'), 'avviso ripetuto';
  -- Non arrivato a nessun dispositivo: si ritenta.
  PERFORM public.myllo_notifications_done('[]', '[{"user": "t018-M", "item": "call:t018-q1", "due": "2026-06-15"}]');
  r := public.myllo_notifications_claim(30, '2026-06-15T06:30:00Z');
  ASSERT jsonb_path_query_array(r, function_m::jsonpath) = '["call:t018-q1"]', 'secondo tentativo';
  -- Ora esatta 15:30 (13:30 UTC): non prima di mezz'ora.
  r := public.myllo_notifications_claim(30, '2026-06-15T12:59:00Z');
  ASSERT NOT jsonb_path_exists(r, '$[*] ? (@.user starts with "t018-")'), 'ora esatta troppo presto';
  r := public.myllo_notifications_claim(30, '2026-06-15T13:00:00Z');
  ASSERT r @> '[{"user": "t018-M", "items": [{"kind": "task", "time": "15:30", "client": "Cliente A", "text": "Sopralluogo"}]}]', 'ora esatta: ' || r::text;
  -- D'inverno le 8 sono le 7 UTC.
  r := public.myllo_notifications_claim(30, '2026-01-15T06:59:00Z');
  ASSERT NOT jsonb_path_exists(r, '$[*] ? (@.user starts with "t018-")'), 'ora solare: troppo presto';
  r := public.myllo_notifications_claim(30, '2026-01-15T07:00:00Z');
  ASSERT jsonb_path_exists(r, '$[*] ? (@.user == "t018-A")'), 'ora solare: 8 in punto';
END $$;

-- Scritta oggi alle 10 per sé: la conosce già. Per un altro: arriva.
INSERT INTO public.client_notes (id, workspace_id, user_id, client_id, kind, body, due_on, assignee, created_at) VALUES
  ('00000000-0000-4000-8000-000000018007', 'ws_t018-A', 't018-A', 't018-c1', 'task', 'Per me', '2026-06-17', NULL, '2026-06-17T08:00:00Z'),
  ('00000000-0000-4000-8000-000000018008', 'ws_t018-A', 't018-A', 't018-c1', 'task', 'Per M', '2026-06-17', 't018-M', '2026-06-17T08:00:00Z');
-- «Stati e richiami» spenti: nessun avviso sui richiami.
UPDATE public.quote_status SET follow_up_on = '2026-06-17' WHERE quote_id = 't018-q1';
INSERT INTO public.company_settings (user_id, workspace_id, settings) VALUES ('t018-A', 'ws_t018-A', '{"crm": false}')
  ON CONFLICT (user_id) DO UPDATE SET settings = '{"crm": false}';
DO $$
DECLARE r jsonb;
BEGIN
  r := public.myllo_notifications_claim(30, '2026-06-17T08:15:00Z');
  ASSERT jsonb_path_query_array(r, '$[*] ? (@.user starts with "t018-").items[*].item') = '["note:00000000-0000-4000-8000-000000018008"]', 'scritta oggi: ' || r::text;
  -- «Note e attività» spente: nessun avviso sulle attività.
  DELETE FROM public.notification_log WHERE user_id = 't018-M';
  UPDATE public.company_settings SET settings = '{"crm": false, "notes": false}' WHERE user_id = 't018-A';
  r := public.myllo_notifications_claim(30, '2026-06-17T08:15:00Z');
  ASSERT NOT jsonb_path_exists(r, '$[*] ? (@.user starts with "t018-")'), 'note spente: ' || r::text;
  UPDATE public.company_settings SET settings = '{"crm": false}' WHERE user_id = 't018-A';
  -- Un dispositivo che non esiste più esce; chi lascia l'impresa non riceve più nulla.
  PERFORM public.myllo_notifications_done((SELECT jsonb_agg(id) FROM public.push_devices WHERE user_id = 't018-M'));
  ASSERT NOT EXISTS (SELECT 1 FROM public.push_devices WHERE user_id = 't018-M'), 'dispositivo scaduto';
  -- Un richiamo chiuso non resta assegnato.
  UPDATE public.quote_status SET follow_up_assignee = 't018-M' WHERE quote_id = 't018-q1';
  UPDATE public.quote_status SET status = 'accepted' WHERE quote_id = 't018-q1';
  ASSERT (SELECT follow_up_assignee IS NULL FROM public.quote_status WHERE quote_id = 't018-q1'), 'assegnazione dopo la chiusura';
  DELETE FROM public.workspace_members WHERE user_id = 't018-A';
  PERFORM public.myllo_notifications_claim(30, '2026-06-18T08:15:00Z');
  ASSERT NOT EXISTS (SELECT 1 FROM public.push_devices WHERE user_id = 't018-A'), 'dispositivo di chi è uscito';
  ASSERT EXISTS (SELECT 1 FROM public.myllo_migrations WHERE version = '0018'), 'versione registrata';
END $$;
