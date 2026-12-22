-- 0009: dedup, order independence, early events, isolation, persistent limit.
-- Synthetic ids only; the runner rolls the transaction back.
INSERT INTO public.workspaces (id, name, auto_created, created_by) VALUES
  ('ws_t009-A', 'A', true, 't009-A'), ('ws_t009-B', 'B', true, 't009-B') ON CONFLICT DO NOTHING;
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  ('ws_t009-A', 't009-A', 'owner'), ('ws_t009-B', 't009-B', 'owner') ON CONFLICT DO NOTHING;
SET app.uid = 't009-A';
INSERT INTO public.clients (id, user_id, workspace_id, name) VALUES ('t009-ca', 't009-A', 'ws_t009-A', 'A');
INSERT INTO public.quotes (id, client_id, user_id, workspace_id) VALUES ('t009-qa', 't009-ca', 't009-A', 'ws_t009-A');
GRANT myllo_webhook TO neondb_owner WITH INHERIT FALSE, SET TRUE;

SET ROLE authenticated;
INSERT INTO public.quote_deliveries (user_id, quote_id, client_id, provider_message_id, idempotency_key, status) VALUES
  ('t009-A', 't009-qa', 't009-ca', 't009-m1', 'k1', 'accepted'),
  ('t009-A', 't009-qa', 't009-ca', 't009-m2', 'k2', 'accepted');
DO $$
BEGIN
  BEGIN
    PERFORM public.myllo_apply_delivery_event('t009-x', 't009-m1', 'bounced');
    ASSERT false, 'authenticated ran the webhook function';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.quote_delivery_events (event_id, provider_message_id, status, occurred_at) VALUES ('t009-f', 't009-m1', 'delivered', now());
    ASSERT false, 'client forged an event';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;

SET ROLE myllo_webhook;
DO $$
BEGIN
  -- bounce after delivered, duplicate, late delayed/delivered
  ASSERT public.myllo_apply_delivery_event('t009-e1', 't009-m1', 'delivered') = 'applied', 'delivered';
  ASSERT public.myllo_apply_delivery_event('t009-e2', 't009-m1', 'bounced', 'invalid_address') = 'applied', 'bounce after delivered';
  ASSERT public.myllo_apply_delivery_event('t009-e2', 't009-m1', 'bounced', 'invalid_address') = 'duplicate', 'dedup';
  ASSERT public.myllo_apply_delivery_event('t009-e3', 't009-m1', 'delayed') = 'ignored', 'late delayed';
  ASSERT public.myllo_apply_delivery_event('t009-e4', 't009-m1', 'delivered') = 'ignored', 'late delivered';
  -- reverse order gives the same result
  PERFORM public.myllo_apply_delivery_event('t009-e5', 't009-m2', 'delivered');
  ASSERT public.myllo_apply_delivery_event('t009-e6', 't009-m2', 'failed') = 'ignored', 'failed after delivered';
  -- event before the send row exists
  ASSERT public.myllo_apply_delivery_event('t009-e7', 't009-m3', 'bounced', 'mailbox_full') = 'pending', 'early event';
END $$;

SET ROLE authenticated;
INSERT INTO public.quote_deliveries (user_id, quote_id, client_id, provider_message_id, idempotency_key, status) VALUES
  ('t009-A', 't009-qa', 't009-ca', 't009-m3', 'k3', 'accepted');
DO $$
BEGIN
  ASSERT (SELECT status || '/' || delivery_reason FROM public.quote_deliveries WHERE provider_message_id = 't009-m1') = 'bounced/invalid_address', 'm1';
  ASSERT (SELECT status FROM public.quote_deliveries WHERE provider_message_id = 't009-m2') = 'delivered', 'm2';
  ASSERT (SELECT status || '/' || delivery_reason FROM public.quote_deliveries WHERE provider_message_id = 't009-m3') = 'bounced/mailbox_full', 'early event applied';
  ASSERT (SELECT count(*) FROM public.quote_delivery_events WHERE provider_message_id LIKE 't009-%') = 7, 'timeline of own sends';
  FOR i IN 1..20 LOOP ASSERT public.myllo_take_send_slot('t009-qa') = 0, 'slot'; END LOOP;
  ASSERT public.myllo_take_send_slot('t009-qa') BETWEEN 1 AND 60, 'per minute limit';
END $$;

SET app.uid = 't009-B';
DO $$
BEGIN
  ASSERT (SELECT count(*) FROM public.quote_delivery_events) = 0, 'B reads A events';
  BEGIN
    PERFORM public.myllo_take_send_slot('t009-qa');
    ASSERT false, 'B consumed A limit';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
