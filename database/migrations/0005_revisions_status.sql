-- 0005: numerazione per impresa, stato commerciale e revisioni inviate (#52, #56; ADR 0012).
-- Richiede la 0004 (ADR 0011): workspaces(id), workspace_members(workspace_id, user_id, role),
-- clients.workspace_id, quotes.workspace_id.
--
-- Cosa fa, senza cambiare nessun dato esistente:
--   1. quote_number resta la colonna esistente: l'unicità globale diventa per impresa e un trigger
--      BEFORE INSERT assegna il numero dal contatore dell'impresa (lock di riga, contiguo, mai riusato).
--      I numeri già assegnati non cambiano; send-quote continua a confrontare quote_number.
--   2. quote_status: stato commerciale in una tabella separata, così un cambio di stato non tocca la riga
--      quotes e non incrementa la sua revision tecnica (0003).
--   3. quote_revisions: verbale immutabile di ciò che è stato inviato (senza byte di immagini);
--      quote_events: registro delle transizioni. Nessun grant di scrittura: solo RPC SECURITY DEFINER.
--   4. Purge compatibile (R-03): il trigger di immutabilità consente il DELETE quando arriva dalla RPC di
--      purge o come cascata dell'eliminazione del preventivo (DELETE diretto delle build attuali e vecchie).
--   5. Guardia anti-downgrade (R-10): un UPDATE di quote_data con schemaVersion minore di quello salvato
--      è rifiutato con SQLSTATE MY426 (messaggio MYLLO_SCHEMA_DOWNGRADE).
-- Idempotente. Applicabile dal proprietario non superuser.
BEGIN;

DO $$
BEGIN
  IF to_regclass('public.workspaces') IS NULL OR to_regclass('public.workspace_members') IS NULL
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'quotes' AND column_name = 'workspace_id')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'clients' AND column_name = 'workspace_id') THEN
    RAISE EXCEPTION '0005 richiede la migrazione 0004_workspaces';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Utilità pure (SECURITY INVOKER, nessun accesso a tabelle).
-- ---------------------------------------------------------------------------

-- Toglie ricorsivamente le chiavi indicate (byte delle immagini e loro riferimenti locali).
CREATE OR REPLACE FUNCTION public.myllo_strip_keys(doc jsonb, keys text[]) RETURNS jsonb
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog, public AS $$
  SELECT CASE jsonb_typeof(doc)
    WHEN 'object' THEN coalesce((SELECT jsonb_object_agg(e.k, public.myllo_strip_keys(e.v, keys))
                                   FROM jsonb_each(doc) AS e(k, v) WHERE NOT (e.k = ANY (keys))), '{}'::jsonb)
    WHEN 'array' THEN coalesce((SELECT jsonb_agg(public.myllo_strip_keys(a.v, keys) ORDER BY a.i)
                                  FROM jsonb_array_elements(doc) WITH ORDINALITY AS a(v, i)), '[]'::jsonb)
    ELSE doc END
$$;

-- Snapshot da registrare: mai byte (dataUrl) né riferimenti al dispositivo (blobRef).
CREATE OR REPLACE FUNCTION public.myllo_strip_bytes(doc jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog, public AS $$
  SELECT public.myllo_strip_keys(coalesce(doc, '{}'::jsonb), ARRAY['dataUrl', 'blobRef'])
$$;

-- Contenuto confrontabile di un preventivo: senza byte, hash, numero e versione di schema, senza null.
-- Serve solo a calcolare `diverged` (copia di lavoro sul server ≠ documento inviato).
CREATE OR REPLACE FUNCTION public.myllo_quote_content(doc jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog, public AS $$
  SELECT jsonb_strip_nulls(public.myllo_strip_keys(
      -- #62: le note sul luogo dei lavori sono interne (non entrano nello snapshot) se non marcate per il PDF.
      CASE WHEN jsonb_typeof(doc -> 'workSite') = 'object'
             AND NOT (coalesce(doc #>> '{workSite,notesInPdf}', '') = 'true' AND coalesce(doc #>> '{workSite,sameAsClient}', '') <> 'true')
           THEN doc #- '{workSite,notes}' ELSE coalesce(doc, '{}'::jsonb) END,
      ARRAY['dataUrl', 'blobRef', 'sha256']) - 'schemaVersion' - 'quoteNumber')
$$;

-- schemaVersion di un documento; assente o non numerico = 1 (documenti 0.0.1–0.0.3, ADR 0008).
CREATE OR REPLACE FUNCTION public.myllo_quote_schema_version(doc jsonb) RETURNS integer
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog, public AS $$
  SELECT CASE WHEN (doc ->> 'schemaVersion') ~ '^[0-9]{1,6}$' THEN (doc ->> 'schemaVersion')::integer ELSE 1 END
$$;

-- Transizioni ammesse dello stato memorizzato. Stessa tabella di src/domain/quoteLifecycle.ts
-- (tests/lifecycle.test.mjs legge le righe fra i marcatori e le confronta).
CREATE OR REPLACE FUNCTION public.myllo_quote_transition_allowed(p_from text, p_to text) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog, public AS $$
  SELECT EXISTS (SELECT 1 FROM (VALUES
    -- TRANSITIONS:BEGIN
    ('draft', 'sent'),
    ('sent', 'sent'),
    ('sent', 'accepted'),
    ('sent', 'rejected'),
    ('accepted', 'sent'),
    ('rejected', 'sent')
    -- TRANSITIONS:END
  ) AS t(from_status, to_status) WHERE t.from_status = p_from AND t.to_status = p_to)
$$;

-- «Scaduto» è calcolato, mai memorizzato: inviato e validità superata alla fine della giornata italiana.
CREATE OR REPLACE FUNCTION public.myllo_quote_is_expired(p_status text, p_valid_until date, p_at timestamptz DEFAULT now()) RETURNS boolean
LANGUAGE sql STABLE PARALLEL SAFE SET search_path = pg_catalog, public AS $$
  SELECT p_status = 'sent' AND p_valid_until IS NOT NULL AND p_valid_until < (p_at AT TIME ZONE 'Europe/Rome')::date
$$;

-- ---------------------------------------------------------------------------
-- 1. Numerazione per impresa sulla colonna esistente (R-04).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.workspace_counters (
  workspace_id text PRIMARY KEY REFERENCES public.workspaces (id) ON DELETE CASCADE,
  next_quote_no bigint NOT NULL CHECK (next_quote_no >= 1)
);
ALTER TABLE public.workspace_counters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.workspace_counters FROM PUBLIC, authenticated, anonymous;

-- Valore iniziale = max(quote_number) dell'impresa + 1; mai abbassato da una seconda esecuzione.
INSERT INTO public.workspace_counters (workspace_id, next_quote_no)
  SELECT workspace_id, max(quote_number) + 1 FROM public.quotes
   WHERE workspace_id IS NOT NULL AND quote_number IS NOT NULL GROUP BY workspace_id
  ON CONFLICT (workspace_id) DO UPDATE SET next_quote_no = GREATEST(public.workspace_counters.next_quote_no, EXCLUDED.next_quote_no);

ALTER TABLE public.quotes DROP CONSTRAINT IF EXISTS quotes_quote_number_key;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.quotes'::regclass AND conname = 'quotes_workspace_quote_number_key') THEN
    ALTER TABLE public.quotes ADD CONSTRAINT quotes_workspace_quote_number_key UNIQUE (workspace_id, quote_number);
  END IF;
END $$;

-- Sovrascrive sempre NEW.quote_number (il client non lo manda; l'identity BY DEFAULT lo consente).
-- Il contatore si aggiorna nella stessa transazione dell'inserimento: un inserimento annullato non
-- consuma numeri, inserimenti concorrenti della stessa impresa si serializzano sulla riga del contatore.
-- Nome con prefisso «zz»: i trigger BEFORE scattano in ordine alfabetico, dopo il default di workspace_id (0004).
CREATE OR REPLACE FUNCTION public.myllo_assign_quote_number() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  assigned bigint;
BEGIN
  IF NEW.workspace_id IS NULL THEN
    RAISE EXCEPTION 'myllo: quote without workspace' USING ERRCODE = '23502';
  END IF;
  INSERT INTO public.workspace_counters AS c (workspace_id, next_quote_no)
    VALUES (NEW.workspace_id, coalesce((SELECT max(q.quote_number) FROM public.quotes q WHERE q.workspace_id = NEW.workspace_id), 0) + 2)
    ON CONFLICT (workspace_id) DO UPDATE SET next_quote_no = c.next_quote_no + 1
    RETURNING c.next_quote_no - 1 INTO assigned;
  NEW.quote_number := assigned;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.myllo_assign_quote_number() FROM PUBLIC, anonymous, authenticated;

-- Il numero stampato non si cambia più dopo l'assegnazione.
CREATE OR REPLACE FUNCTION public.myllo_quote_number_immutable() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NEW.quote_number IS DISTINCT FROM OLD.quote_number THEN
    RAISE EXCEPTION 'MYLLO_QUOTE_NUMBER_IMMUTABLE' USING ERRCODE = '42501', DETAIL = 'quote_number is assigned by the server';
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS myllo_zz_quotes_number ON public.quotes;
CREATE TRIGGER myllo_zz_quotes_number BEFORE INSERT ON public.quotes
  FOR EACH ROW EXECUTE FUNCTION public.myllo_assign_quote_number();
DROP TRIGGER IF EXISTS myllo_quotes_number_immutable ON public.quotes;
CREATE TRIGGER myllo_quotes_number_immutable BEFORE UPDATE OF quote_number ON public.quotes
  FOR EACH ROW EXECUTE FUNCTION public.myllo_quote_number_immutable();

-- ---------------------------------------------------------------------------
-- 5. Guardia anti-downgrade di schemaVersion (R-10).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.myllo_quote_schema_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
DECLARE
  stored integer := public.myllo_quote_schema_version(OLD.quote_data);
  incoming integer := public.myllo_quote_schema_version(NEW.quote_data);
BEGIN
  IF incoming < stored THEN
    RAISE EXCEPTION 'MYLLO_SCHEMA_DOWNGRADE' USING ERRCODE = 'MY426',
      DETAIL = format('stored schemaVersion %s, incoming %s', stored, incoming),
      HINT = 'Aggiorna Myllo per modificare questo preventivo';
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS myllo_quotes_schema_guard ON public.quotes;
CREATE TRIGGER myllo_quotes_schema_guard BEFORE UPDATE OF quote_data ON public.quotes
  FOR EACH ROW EXECUTE FUNCTION public.myllo_quote_schema_guard();

-- ---------------------------------------------------------------------------
-- 2–3. Stato, revisioni, eventi.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.quote_status (
  quote_id text PRIMARY KEY REFERENCES public.quotes (id) ON DELETE CASCADE,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'accepted', 'rejected')),
  valid_until date,
  status_changed_at timestamptz NOT NULL DEFAULT now(),
  -- user id, 'client' (dal link) o 'system'
  status_by text,
  reject_reason text CHECK (reject_reason IN ('price', 'timing', 'competitor', 'postponed', 'other')),
  last_sent_revision_id uuid,
  last_sent_at timestamptz,
  archived_at timestamptz,
  revision bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS quote_status_workspace_idx ON public.quote_status (workspace_id, status);

CREATE TABLE IF NOT EXISTS public.quote_revisions (
  id uuid PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  quote_id text NOT NULL REFERENCES public.quotes (id) ON DELETE CASCADE,
  revision_no integer NOT NULL CHECK (revision_no >= 1),
  quote_snapshot jsonb NOT NULL CHECK (jsonb_typeof(quote_snapshot) = 'object'),
  client_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(client_snapshot) = 'object'),
  company_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(company_snapshot) = 'object'),
  -- importi interi in centesimi, calcolati dallo snapshot stesso
  totals jsonb NOT NULL CHECK (jsonb_typeof(totals) = 'object'),
  renderer text NOT NULL CHECK (length(renderer) BETWEEN 1 AND 64),
  printed_ref text NOT NULL CHECK (length(printed_ref) BETWEEN 1 AND 64),
  -- numero del preventivo alla registrazione; number_pending = PDF uscito con un codice provvisorio
  quote_number bigint,
  number_pending boolean NOT NULL DEFAULT false,
  diverged boolean NOT NULL DEFAULT false,
  channel text NOT NULL CHECK (channel IN ('email', 'whatsapp', 'link', 'pdf', 'manual')),
  pdf_object_key text CHECK (pdf_object_key IS NULL OR length(pdf_object_key) BETWEEN 1 AND 512),
  pdf_sha256 text CHECK (pdf_sha256 IS NULL OR pdf_sha256 ~ '^[0-9a-f]{64}$'),
  valid_until date,
  sent_at timestamptz NOT NULL,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT quote_revisions_quote_revision_no_key UNIQUE (quote_id, revision_no),
  -- R-12: niente immagini negli snapshot
  CONSTRAINT quote_revisions_snapshot_size CHECK (
    octet_length(quote_snapshot::text) + octet_length(client_snapshot::text) + octet_length(company_snapshot::text) < 524288)
);
CREATE INDEX IF NOT EXISTS quote_revisions_workspace_idx ON public.quote_revisions (workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.quote_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  quote_id text NOT NULL REFERENCES public.quotes (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('sent', 'diverged', 'accepted', 'rejected', 'archived', 'unarchived')),
  from_status text,
  to_status text,
  revision_id uuid,
  actor text NOT NULL,
  reason text,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS quote_events_quote_idx ON public.quote_events (quote_id, created_at);

ALTER TABLE public.quote_status ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quote_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quote_events ENABLE ROW LEVEL SECURITY;

-- Revisione tecnica di quote_status (stesso trigger della 0003).
DROP TRIGGER IF EXISTS myllo_quote_status_revision ON public.quote_status;
CREATE TRIGGER myllo_quote_status_revision BEFORE INSERT OR UPDATE ON public.quote_status
  FOR EACH ROW EXECUTE FUNCTION public.myllo_bump_revision();

-- Immutabilità (R-03, R-09): mai UPDATE; DELETE solo dalla RPC di purge (variabile locale) o come cascata
-- dell'eliminazione del preventivo (la riga in quotes non c'è più), così purge del cestino, eliminazione
-- definitiva e cascata cliente → preventivi delle build attuali e vecchie continuano a funzionare.
CREATE OR REPLACE FUNCTION public.myllo_revision_rows_immutable() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'MYLLO_REVISION_IMMUTABLE' USING ERRCODE = '42501', DETAIL = TG_TABLE_NAME || ' rows are never updated';
  END IF;
  IF current_setting('myllo.purge', true) = 'on'
     OR NOT EXISTS (SELECT 1 FROM public.quotes q WHERE q.id = OLD.quote_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'MYLLO_REVISION_IMMUTABLE' USING ERRCODE = '42501', DETAIL = TG_TABLE_NAME || ' rows go only with their quote';
END
$$;
DROP TRIGGER IF EXISTS myllo_quote_revisions_immutable ON public.quote_revisions;
CREATE TRIGGER myllo_quote_revisions_immutable BEFORE UPDATE OR DELETE ON public.quote_revisions
  FOR EACH ROW EXECUTE FUNCTION public.myllo_revision_rows_immutable();
DROP TRIGGER IF EXISTS myllo_quote_events_immutable ON public.quote_events;
CREATE TRIGGER myllo_quote_events_immutable BEFORE UPDATE OR DELETE ON public.quote_events
  FOR EACH ROW EXECUTE FUNCTION public.myllo_revision_rows_immutable();

-- ---------------------------------------------------------------------------
-- Membership. Funzioni interne: nessun EXECUTE per PUBLIC/authenticated (chiamate solo dalle RPC).
-- ---------------------------------------------------------------------------
-- Le policy usano l'helper della 0004 (myllo_my_workspaces, initplan una volta per query).
DROP FUNCTION IF EXISTS public.myllo_rev_workspaces();

CREATE OR REPLACE FUNCTION public.myllo_rev_require_role(p_workspace_id text, p_roles text[]) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  uid text := auth.user_id()::text;
BEGIN
  IF uid IS NULL OR uid = '' THEN
    RAISE EXCEPTION 'MYLLO_NOT_AUTHENTICATED' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.workspace_members wm
                  WHERE wm.workspace_id = p_workspace_id AND wm.user_id = uid AND wm.role = ANY (p_roles)) THEN
    RAISE EXCEPTION 'MYLLO_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  RETURN uid;
END
$$;
REVOKE ALL ON FUNCTION public.myllo_rev_require_role(text, text[]) FROM PUBLIC, anonymous, authenticated;

DROP POLICY IF EXISTS quote_status_member_select ON public.quote_status;
CREATE POLICY quote_status_member_select ON public.quote_status FOR SELECT TO authenticated
  USING (workspace_id = ANY ((SELECT public.myllo_my_workspaces('viewer'))::text[]));
DROP POLICY IF EXISTS quote_revisions_member_select ON public.quote_revisions;
CREATE POLICY quote_revisions_member_select ON public.quote_revisions FOR SELECT TO authenticated
  USING (workspace_id = ANY ((SELECT public.myllo_my_workspaces('viewer'))::text[]));
DROP POLICY IF EXISTS quote_events_member_select ON public.quote_events;
CREATE POLICY quote_events_member_select ON public.quote_events FOR SELECT TO authenticated
  USING (workspace_id = ANY ((SELECT public.myllo_my_workspaces('viewer'))::text[]));

REVOKE ALL ON public.quote_status, public.quote_revisions, public.quote_events FROM PUBLIC, authenticated, anonymous;
GRANT SELECT ON public.quote_status, public.quote_revisions, public.quote_events TO authenticated;

-- ---------------------------------------------------------------------------
-- RPC: registrare una revisione inviata (myllo_record_revision).
-- Registra SEMPRE ciò che è uscito (R-08), idempotente per p_revision_id, diverged calcolato qui.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.myllo_record_revision(
  p_revision_id uuid,
  p_quote_id text,
  p_channel text,
  p_printed_ref text,
  p_quote_snapshot jsonb,
  p_totals jsonb,
  p_renderer text,
  p_client_snapshot jsonb DEFAULT '{}'::jsonb,
  p_company_snapshot jsonb DEFAULT '{}'::jsonb,
  p_sent_at timestamptz DEFAULT NULL,
  p_valid_until date DEFAULT NULL,
  p_pdf_object_key text DEFAULT NULL,
  p_pdf_sha256 text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  q record;
  st public.quote_status%ROWTYPE;
  existing public.quote_revisions%ROWTYPE;
  uid text;
  snapshot jsonb;
  next_no integer;
  is_diverged boolean;
  pending boolean;
  sent timestamptz;
BEGIN
  IF p_revision_id IS NULL OR p_quote_id IS NULL OR p_quote_id = '' THEN
    RAISE EXCEPTION 'MYLLO_INVALID_REVISION' USING ERRCODE = '22023';
  END IF;
  SELECT qq.id, qq.workspace_id, qq.quote_number, qq.quote_data INTO q FROM public.quotes qq WHERE qq.id = p_quote_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'MYLLO_QUOTE_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  uid := public.myllo_rev_require_role(q.workspace_id, ARRAY['owner', 'member']);

  IF p_channel IS NULL OR p_channel NOT IN ('email', 'whatsapp', 'link', 'pdf', 'manual')
     OR p_printed_ref IS NULL OR length(p_printed_ref) NOT BETWEEN 1 AND 64
     OR p_renderer IS NULL OR length(p_renderer) NOT BETWEEN 1 AND 64
     OR jsonb_typeof(p_quote_snapshot) IS DISTINCT FROM 'object'
     OR jsonb_typeof(p_totals) IS DISTINCT FROM 'object'
     OR EXISTS (SELECT 1 FROM jsonb_each(p_totals) e
                 WHERE jsonb_typeof(e.value) NOT IN ('number', 'null')
                    OR (jsonb_typeof(e.value) = 'number' AND (e.value::text)::numeric <> trunc((e.value::text)::numeric))) THEN
    RAISE EXCEPTION 'MYLLO_INVALID_REVISION' USING ERRCODE = '22023';
  END IF;
  -- SECURITY-REVIEW-004 S-03: la chiave del PDF fissato deve essere quella di un file «revision_pdf» della
  -- STESSA impresa. Le chiavi le sceglie il server (0006) e la riga esiste prima che il dispositivo le conosca;
  -- senza questo controllo un Collaboratore potrebbe registrare la chiave di un file di un'altra impresa e
  -- farla firmare in lettura a chi un giorno servirà pdf_object_key (area cliente, «Scarica il PDF inviato»).
  IF p_pdf_object_key IS NOT NULL THEN
    IF to_regclass('public.attachments') IS NULL THEN
      RAISE EXCEPTION 'MYLLO_INVALID_REVISION' USING ERRCODE = '22023', DETAIL = 'pdf_object_key without attachments';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.attachments a
                    WHERE a.object_key = p_pdf_object_key AND a.workspace_id = q.workspace_id AND a.kind = 'revision_pdf') THEN
      RAISE EXCEPTION 'MYLLO_INVALID_REVISION' USING ERRCODE = '22023', DETAIL = 'pdf_object_key is not a PDF of this company';
    END IF;
  END IF;

  -- Serializza le registrazioni dello stesso preventivo sulla riga di stato.
  INSERT INTO public.quote_status (quote_id, workspace_id) VALUES (q.id, q.workspace_id) ON CONFLICT (quote_id) DO NOTHING;
  SELECT * INTO st FROM public.quote_status WHERE quote_id = q.id FOR UPDATE;

  -- Replay idempotente (stesso id generato dal client).
  SELECT * INTO existing FROM public.quote_revisions WHERE id = p_revision_id;
  IF FOUND THEN
    IF existing.quote_id <> q.id THEN
      RAISE EXCEPTION 'MYLLO_REVISION_ID_IN_USE' USING ERRCODE = '23505';
    END IF;
    RETURN jsonb_build_object('id', existing.id, 'revision_no', existing.revision_no, 'diverged', existing.diverged,
      'number_pending', existing.number_pending, 'quote_number', existing.quote_number, 'status', st.status,
      'sent_at', existing.sent_at, 'replayed', true);
  END IF;

  IF NOT public.myllo_quote_transition_allowed(st.status, 'sent') THEN
    RAISE EXCEPTION 'MYLLO_TRANSITION_NOT_ALLOWED' USING ERRCODE = 'MY409';
  END IF;

  snapshot := public.myllo_strip_bytes(p_quote_snapshot);
  is_diverged := public.myllo_quote_content(q.quote_data) IS DISTINCT FROM public.myllo_quote_content(snapshot);
  pending := q.quote_number IS NULL OR p_printed_ref IS DISTINCT FROM q.quote_number::text;
  -- Ora dell'invio dal dispositivo (anche offline), mai nel futuro né più vecchia di 400 giorni.
  sent := LEAST(GREATEST(coalesce(p_sent_at, now()), now() - interval '400 days'), now());
  SELECT coalesce(max(r.revision_no), 0) + 1 INTO next_no FROM public.quote_revisions r WHERE r.quote_id = q.id;

  INSERT INTO public.quote_revisions (id, workspace_id, quote_id, revision_no, quote_snapshot, client_snapshot, company_snapshot,
    totals, renderer, printed_ref, quote_number, number_pending, diverged, channel, pdf_object_key, pdf_sha256, valid_until,
    sent_at, created_by)
  VALUES (p_revision_id, q.workspace_id, q.id, next_no, snapshot, public.myllo_strip_bytes(p_client_snapshot),
    public.myllo_strip_bytes(p_company_snapshot), p_totals, p_renderer, p_printed_ref, q.quote_number, pending, is_diverged,
    p_channel, p_pdf_object_key, p_pdf_sha256, p_valid_until, sent, uid);

  UPDATE public.quote_status SET status = 'sent', valid_until = p_valid_until, status_changed_at = now(), status_by = uid,
    reject_reason = NULL, last_sent_revision_id = p_revision_id, last_sent_at = sent, archived_at = NULL
   WHERE quote_id = q.id;

  INSERT INTO public.quote_events (workspace_id, quote_id, kind, from_status, to_status, revision_id, actor, data)
  VALUES (q.workspace_id, q.id, 'sent', st.status, 'sent', p_revision_id, uid,
    jsonb_build_object('revision_no', next_no, 'channel', p_channel, 'number_pending', pending));
  IF is_diverged THEN
    INSERT INTO public.quote_events (workspace_id, quote_id, kind, from_status, to_status, revision_id, actor, data)
    VALUES (q.workspace_id, q.id, 'diverged', 'sent', 'sent', p_revision_id, uid, jsonb_build_object('revision_no', next_no));
  END IF;

  RETURN jsonb_build_object('id', p_revision_id, 'revision_no', next_no, 'diverged', is_diverged, 'number_pending', pending,
    'quote_number', q.quote_number, 'status', 'sent', 'sent_at', sent, 'replayed', false);
END
$$;
REVOKE ALL ON FUNCTION public.myllo_record_revision(uuid, text, text, text, jsonb, jsonb, text, jsonb, jsonb, timestamptz, date, text, text) FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.myllo_record_revision(uuid, text, text, text, jsonb, jsonb, text, jsonb, jsonb, timestamptz, date, text, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- Transizioni. myllo_apply_transition è interna (nessun EXECUTE esterno): la usano
-- myllo_transition_quote (attore = utente) e, in 0008, la RPC pubblica dell'area cliente (attore 'client').
-- p_action: accept | reject | archive | unarchive.
-- ---------------------------------------------------------------------------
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

CREATE OR REPLACE FUNCTION public.myllo_transition_quote(
  p_quote_id text, p_action text, p_revision_id uuid DEFAULT NULL, p_reason text DEFAULT NULL, p_event_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  ws text;
  uid text;
BEGIN
  SELECT q.workspace_id INTO ws FROM public.quotes q WHERE q.id = p_quote_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'MYLLO_QUOTE_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  uid := public.myllo_rev_require_role(ws, ARRAY['owner', 'member']);
  RETURN public.myllo_apply_transition(p_quote_id, p_action, uid, p_revision_id, p_reason, p_event_id);
END
$$;
REVOKE ALL ON FUNCTION public.myllo_transition_quote(text, text, uuid, text, uuid) FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.myllo_transition_quote(text, text, uuid, text, uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- Purge (R-03). Eliminazione definitiva: solo il Titolare (ADR 0011 §5). Il DELETE diretto delle build
-- attuali (db.ts purgeRow/purgeExpiredTrash) resta valido: la cascata verso revisioni ed eventi è ammessa.
-- Ritorno: true se la riga è stata eliminata, false se non esiste più (idempotente).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.myllo_purge_quote(p_quote_id text, p_force boolean DEFAULT false) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  q record;
BEGIN
  SELECT qq.workspace_id, qq.deleted_at INTO q FROM public.quotes qq WHERE qq.id = p_quote_id FOR UPDATE;
  IF NOT FOUND THEN
    IF coalesce(auth.user_id()::text, '') = '' THEN
      RAISE EXCEPTION 'MYLLO_NOT_AUTHENTICATED' USING ERRCODE = '42501';
    END IF;
    RETURN false;
  END IF;
  PERFORM public.myllo_rev_require_role(q.workspace_id, ARRAY['owner']);
  IF q.deleted_at IS NULL AND NOT coalesce(p_force, false) THEN
    RAISE EXCEPTION 'MYLLO_NOT_IN_TRASH' USING ERRCODE = 'MY409';
  END IF;
  PERFORM set_config('myllo.purge', 'on', true);
  DELETE FROM public.quotes WHERE id = p_quote_id;
  PERFORM set_config('myllo.purge', 'off', true);
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION public.myllo_purge_quote(text, boolean) FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.myllo_purge_quote(text, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.myllo_purge_client(p_client_id text, p_force boolean DEFAULT false) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  c record;
BEGIN
  SELECT cc.workspace_id, cc.deleted_at INTO c FROM public.clients cc WHERE cc.id = p_client_id FOR UPDATE;
  IF NOT FOUND THEN
    IF coalesce(auth.user_id()::text, '') = '' THEN
      RAISE EXCEPTION 'MYLLO_NOT_AUTHENTICATED' USING ERRCODE = '42501';
    END IF;
    RETURN false;
  END IF;
  PERFORM public.myllo_rev_require_role(c.workspace_id, ARRAY['owner']);
  IF c.deleted_at IS NULL AND NOT coalesce(p_force, false) THEN
    RAISE EXCEPTION 'MYLLO_NOT_IN_TRASH' USING ERRCODE = 'MY409';
  END IF;
  PERFORM set_config('myllo.purge', 'on', true);
  DELETE FROM public.clients WHERE id = p_client_id; -- preventivi, revisioni, stato ed eventi in cascata
  PERFORM set_config('myllo.purge', 'off', true);
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION public.myllo_purge_client(text, boolean) FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.myllo_purge_client(text, boolean) TO authenticated;

-- Svuota gli elementi del cestino oltre i 30 giorni (TRASH_RETENTION_DAYS) nelle imprese di cui il chiamante
-- è Titolare o Collaboratore: è manutenzione, non una scelta. Ritorna quante righe ha eliminato.
CREATE OR REPLACE FUNCTION public.myllo_purge_expired_trash(p_workspace_id text DEFAULT NULL) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  uid text := auth.user_id()::text;
  cutoff timestamptz := now() - interval '30 days';
  scope text[];
  n_quotes integer;
  n_clients integer;
BEGIN
  IF uid IS NULL OR uid = '' THEN
    RAISE EXCEPTION 'MYLLO_NOT_AUTHENTICATED' USING ERRCODE = '42501';
  END IF;
  IF p_workspace_id IS NOT NULL THEN
    PERFORM public.myllo_rev_require_role(p_workspace_id, ARRAY['owner', 'member']);
    scope := ARRAY[p_workspace_id];
  ELSE
    SELECT coalesce(array_agg(wm.workspace_id), ARRAY[]::text[]) INTO scope
      FROM public.workspace_members wm WHERE wm.user_id = uid AND wm.role IN ('owner', 'member');
  END IF;
  PERFORM set_config('myllo.purge', 'on', true);
  DELETE FROM public.quotes WHERE workspace_id = ANY (scope) AND deleted_at < cutoff;
  GET DIAGNOSTICS n_quotes = ROW_COUNT;
  DELETE FROM public.clients WHERE workspace_id = ANY (scope) AND deleted_at < cutoff;
  GET DIAGNOSTICS n_clients = ROW_COUNT;
  PERFORM set_config('myllo.purge', 'off', true);
  RETURN n_quotes + n_clients;
END
$$;
REVOKE ALL ON FUNCTION public.myllo_purge_expired_trash(text) FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.myllo_purge_expired_trash(text) TO authenticated;

INSERT INTO public.myllo_migrations (version, name) VALUES ('0005', 'revisions_status') ON CONFLICT (version) DO NOTHING;

COMMIT;
