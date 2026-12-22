-- 0012: «Chiudi account» — eliminazione di un'impresa con tutti i suoi dati (#63, ADR 0011 §5).
-- Richiede 0004–0009. L'export non ha bisogno di schema nuovo: usa workspace_audit e
-- public.myllo_record_export (0004).
--
--   * public.myllo_delete_workspace(impresa, 'ELIMINA'): solo il Titolare, e per l'impresa creata in
--     automatico solo l'account che l'ha creata (un co-Titolare promosso non cancella quella del
--     fondatore). Una sola transazione: o sparisce tutto o niente.
--   * Le righe degli allegati vengono eliminate, ma la chiave dell'oggetto passa in
--     attachment_purge_queue: i file nello storage privato li toglie un lavoro successivo
--     (senza la coda resterebbero orfani). La coda contiene solo chiavi opache.
--   * Il registro (workspace_audit) resta, senza dettagli (etichette, nomi), e riceve
--     'workspace_deleted'.
--   * Pulizia giornaliera (#61, ADR 0013 §4; api/cron/maintenance.ts, ruolo myllo_maintenance):
--     myllo_attachment_purge_claim / _done. Il ruolo non legge né la coda né gli allegati.
--   * L'accesso (Neon Auth) non si tocca: al login successivo l'account avrebbe un'impresa vuota.
-- Idempotente. Applicabile dal proprietario non superuser.
BEGIN;

DO $$
BEGIN
  IF to_regclass('public.workspaces') IS NULL OR to_regclass('public.quote_revisions') IS NULL
     OR to_regclass('public.attachments') IS NULL OR to_regclass('public.catalog_items') IS NULL
     OR to_regclass('public.quote_shares') IS NULL OR to_regclass('public.myllo_send_attempts') IS NULL THEN
    RAISE EXCEPTION '0012 richiede le migrazioni 0004-0009';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.attachment_purge_queue (
  object_key text PRIMARY KEY,
  queued_at timestamptz NOT NULL DEFAULT now()
);
-- Nessuna policy e nessun grant: il lavoro di pulizia riceverà le sue funzioni.
ALTER TABLE public.attachment_purge_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.attachment_purge_queue FROM PUBLIC, authenticated, anonymous;

ALTER TABLE public.workspace_audit DROP CONSTRAINT IF EXISTS workspace_audit_action_check;
ALTER TABLE public.workspace_audit ADD CONSTRAINT workspace_audit_action_check CHECK (action IN (
  'workspace_created', 'workspace_renamed', 'invite_created', 'invite_revoked', 'invite_accepted',
  'member_removed', 'member_left', 'role_changed', 'export', 'workspace_deleted'));

CREATE OR REPLACE FUNCTION public.myllo_delete_workspace(p_workspace_id text, p_confirm text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  uid text;
  ws public.workspaces%ROWTYPE;
  n_clients bigint;
  n_quotes bigint;
  n_files bigint;
BEGIN
  uid := public.myllo_require_role(p_workspace_id, 'owner');
  SELECT * INTO ws FROM public.workspaces w WHERE w.id = p_workspace_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'myllo:forbidden' USING ERRCODE = '42501';
  END IF;
  IF ws.auto_created AND ws.created_by <> uid THEN
    RAISE EXCEPTION 'myllo:not_creator' USING ERRCODE = '42501';
  END IF;
  IF p_confirm IS DISTINCT FROM 'ELIMINA' THEN
    RAISE EXCEPTION 'myllo:confirmation_required';
  END IF;

  -- Le versioni inviate sono immutabili (0005): questa è l'eliminazione autorizzata.
  PERFORM set_config('myllo.purge', 'on', true);

  INSERT INTO public.attachment_purge_queue (object_key)
    SELECT a.object_key FROM public.attachments a WHERE a.workspace_id = p_workspace_id
    ON CONFLICT (object_key) DO NOTHING;
  DELETE FROM public.attachments WHERE workspace_id = p_workspace_id;
  GET DIAGNOSTICS n_files = ROW_COUNT;

  DELETE FROM public.quote_responses WHERE workspace_id = p_workspace_id;
  DELETE FROM public.quote_shares WHERE workspace_id = p_workspace_id;
  DELETE FROM public.quote_deliveries WHERE workspace_id = p_workspace_id;
  DELETE FROM public.quotes WHERE workspace_id = p_workspace_id;
  GET DIAGNOSTICS n_quotes = ROW_COUNT;
  DELETE FROM public.clients WHERE workspace_id = p_workspace_id;
  GET DIAGNOSTICS n_clients = ROW_COUNT;
  DELETE FROM public.catalog_items WHERE workspace_id = p_workspace_id;
  DELETE FROM public.quote_templates WHERE workspace_id = p_workspace_id;
  DELETE FROM public.company_settings WHERE workspace_id = p_workspace_id;
  DELETE FROM public.public_throttle WHERE key = 'c:' || p_workspace_id;

  UPDATE public.workspace_audit SET details = '{}'::jsonb WHERE workspace_id = p_workspace_id;
  INSERT INTO public.workspace_audit (workspace_id, actor_id, action, details)
  VALUES (p_workspace_id, uid, 'workspace_deleted',
    jsonb_build_object('clients', n_clients, 'quotes', n_quotes, 'files', n_files));
  -- Membri, inviti, contatori e tentativi d'invio seguono in cascata. Una tabella futura con
  -- workspace_id senza cascata fa fallire qui l'intera operazione, mai a metà.
  DELETE FROM public.workspaces WHERE id = p_workspace_id;

  RETURN jsonb_build_object('clients', n_clients, 'quotes', n_quotes, 'files', n_files);
END
$$;
REVOKE ALL ON FUNCTION public.myllo_delete_workspace(text, text) FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.myllo_delete_workspace(text, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- Pulizia dei file (#61, #63; ADR 0013 §4). In una transazione le righe da eliminare passano in coda
-- (la chiave non si perde anche se lo storage non risponde), poi ne restituisce un lotto:
--   * nel cestino da oltre 30 giorni;
--   * caricamento mai completato dopo 24 ore;
--   * preventivo o cliente eliminato definitivamente (nessuna FK, 0006).
-- I file di una revisione inviata e il logo (pinned) non si toccano mai.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.myllo_attachment_purge_claim(p_limit integer DEFAULT 100) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  cap integer := least(greatest(coalesce(p_limit, 100), 1), 500);
  result jsonb;
BEGIN
  WITH due AS (
    SELECT a.id FROM public.attachments a
     WHERE NOT a.pinned AND (
           a.deleted_at < now() - interval '30 days'
        OR (a.status = 'pending' AND a.created_at < now() - interval '24 hours')
        OR (a.quote_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.quotes q WHERE q.id = a.quote_id))
        OR (a.client_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.clients c WHERE c.id = a.client_id)))
     ORDER BY a.created_at
     LIMIT cap
     FOR UPDATE SKIP LOCKED
  ), gone AS (
    DELETE FROM public.attachments a USING due WHERE a.id = due.id RETURNING a.object_key
  )
  INSERT INTO public.attachment_purge_queue (object_key)
    SELECT object_key FROM gone
    ON CONFLICT (object_key) DO NOTHING;

  SELECT coalesce(jsonb_agg(b.object_key), '[]'::jsonb) INTO result
    FROM (SELECT object_key FROM public.attachment_purge_queue ORDER BY queued_at, object_key LIMIT cap) b;
  RETURN result;
END
$$;

-- Esito del lotto: le chiavi eliminate escono dalla coda; quelle fallite vanno in fondo e si ritentano.
CREATE OR REPLACE FUNCTION public.myllo_attachment_purge_done(p_deleted jsonb, p_failed jsonb DEFAULT '[]') RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  n integer;
BEGIN
  DELETE FROM public.attachment_purge_queue WHERE object_key IN (SELECT jsonb_array_elements_text(p_deleted));
  GET DIAGNOSTICS n = ROW_COUNT;
  UPDATE public.attachment_purge_queue SET queued_at = now() WHERE object_key IN (SELECT jsonb_array_elements_text(p_failed));
  RETURN n;
END
$$;
REVOKE ALL ON FUNCTION public.myllo_attachment_purge_claim(integer), public.myllo_attachment_purge_done(jsonb, jsonb)
  FROM PUBLIC, authenticated, anonymous;
GRANT EXECUTE ON FUNCTION public.myllo_attachment_purge_claim(integer), public.myllo_attachment_purge_done(jsonb, jsonb)
  TO myllo_maintenance;

INSERT INTO public.myllo_migrations (version, name) VALUES ('0012', 'export_delete') ON CONFLICT (version) DO NOTHING;

COMMIT;
