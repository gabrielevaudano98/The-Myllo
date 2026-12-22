-- 0008 (parte pubblica): area cliente, link per revisione e risposte del cliente (#57; ADR 0013 §6–§8, §11).
-- Richiede la 0005 (quote_revisions, quote_status, myllo_apply_transition, myllo_rev_require_role).
-- La parte «consegna email» (eventi webhook, colonne degli invii) arriva con il pacchetto P2-B.
--
-- Modello di fiducia (R-15):
--   * La pagina del cliente parla solo con api/public-quote.ts, che si collega con il ruolo login dedicato
--     myllo_public (creato qui NOLOGIN: password e LOGIN li imposta il proprietario). Quel ruolo ha USAGE
--     soltanto sullo schema myllo_public_api ed EXECUTE soltanto sulle tre funzioni pubbliche.
--   * myllo_public_api NON va elencato fra gli schemi esposti dal Data API; in più nessun ruolo del
--     Data API (authenticated, anonymous, PUBLIC) ha USAGE sullo schema né EXECUTE sulle funzioni.
--   * Il ruolo anonimo del Data API non si può spegnere (SPIKE-004 §4.2): qui si toglie USAGE su public a
--     PUBLIC, dopo averlo concesso esplicitamente ai ruoli che lo ereditavano (authenticated, myllo_webhook,
--     myllo_maintenance). Ogni chiamata con token anonimo riceve «permission denied for schema public».
--   * Le funzioni pubbliche non sollevano mai errori: rispondono con uno stato. Così il contatore del
--     limite di frequenza (public_throttle), scritto nella stessa transazione, non viene annullato.
--   * Token: 32 byte casuali, nel DB solo lo SHA-256. Sconosciuto, scaduto, revocato o preventivo nel
--     cestino danno la stessa risposta «not_found». Revisione superata: «superseded», senza contenuto.
--   * Il payload pubblico è costruito con un elenco chiuso di campi: dati dell'impresa come stampati,
--     documento senza note interne, foto, indirizzo del lavoro; del cliente solo il nome stampato.
-- Idempotente. Applicabile dal proprietario non superuser.
BEGIN;

DO $$
BEGIN
  IF to_regclass('public.quote_revisions') IS NULL OR to_regclass('public.quote_status') IS NULL
     OR to_regprocedure('public.myllo_apply_transition(text, text, text, uuid, text, uuid)') IS NULL THEN
    RAISE EXCEPTION '0008 richiede la migrazione 0005_revisions_status';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Ruoli e privilegi sugli schemi.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'myllo_public') THEN
    CREATE ROLE myllo_public NOLOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'myllo_maintenance') THEN
    CREATE ROLE myllo_maintenance NOLOGIN;
  END IF;
END $$;

-- Chi oggi eredita USAGE su public da PUBLIC lo riceve in modo esplicito, poi PUBLIC lo perde (SPIKE §4.2).
GRANT USAGE ON SCHEMA public TO authenticated, myllo_maintenance;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'myllo_webhook') THEN
    GRANT USAGE ON SCHEMA public TO myllo_webhook;
  END IF;
END $$;
REVOKE USAGE ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON SCHEMA public FROM anonymous, myllo_public;

CREATE SCHEMA IF NOT EXISTS myllo_public_api;
REVOKE ALL ON SCHEMA myllo_public_api FROM PUBLIC, authenticated, anonymous;
GRANT USAGE ON SCHEMA myllo_public_api TO myllo_public;
ALTER DEFAULT PRIVILEGES IN SCHEMA myllo_public_api REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- Tabelle.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.quote_shares (
  id uuid PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  quote_id text NOT NULL REFERENCES public.quotes (id) ON DELETE CASCADE,
  revision_id uuid NOT NULL REFERENCES public.quote_revisions (id) ON DELETE CASCADE,
  -- SHA-256 del token: il token stesso non è mai salvato
  token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- «Aperto il»: solo dal segnale esplicito della pagina, mai dal GET dell'HTML (anteprime dei link)
  first_opened_at timestamptz,
  last_opened_at timestamptz,
  open_count integer NOT NULL DEFAULT 0 CHECK (open_count >= 0)
);
CREATE INDEX IF NOT EXISTS quote_shares_quote_idx ON public.quote_shares (workspace_id, quote_id, created_at DESC);
CREATE INDEX IF NOT EXISTS quote_shares_revision_idx ON public.quote_shares (revision_id);

CREATE TABLE IF NOT EXISTS public.quote_responses (
  id uuid PRIMARY KEY,
  share_id uuid NOT NULL REFERENCES public.quote_shares (id) ON DELETE CASCADE,
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  quote_id text NOT NULL REFERENCES public.quotes (id) ON DELETE CASCADE,
  revision_id uuid NOT NULL REFERENCES public.quote_revisions (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('accept', 'reject', 'question')),
  -- nome e cognome scritti dal cliente (obbligatori per accettare)
  signer_name text CHECK (signer_name IS NULL OR char_length(signer_name) BETWEEN 2 AND 120),
  message text CHECK (message IS NULL OR char_length(message) <= 2000),
  reject_reason text CHECK (reject_reason IN ('price', 'timing', 'competitor', 'postponed', 'other')),
  terms_accepted boolean NOT NULL DEFAULT false,
  -- versione del testo di accettazione mostrato al cliente
  consent_version text CHECK (consent_version IS NULL OR consent_version ~ '^[A-Za-z0-9._-]{1,32}$'),
  -- HMAC(segreto Vercel, IP): mai l'IP in chiaro; azzerato dopo 90 giorni dal cron di manutenzione
  ip_hmac text CHECK (ip_hmac IS NULL OR ip_hmac ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (kind <> 'accept' OR (signer_name IS NOT NULL AND terms_accepted AND consent_version IS NOT NULL)),
  CHECK (kind = 'reject' OR reject_reason IS NULL)
);
-- Una sola decisione (accetto/rifiuto) per revisione: la doppia accettazione è un replay.
CREATE UNIQUE INDEX IF NOT EXISTS quote_responses_one_decision ON public.quote_responses (revision_id) WHERE kind IN ('accept', 'reject');
CREATE INDEX IF NOT EXISTS quote_responses_quote_idx ON public.quote_responses (workspace_id, quote_id, created_at DESC);

-- Limite di frequenza persistente (R-15): chiavi «t:<hash token>», «i:<hmac ip>», «c:<impresa>».
CREATE TABLE IF NOT EXISTS public.public_throttle (
  key text NOT NULL CHECK (char_length(key) BETWEEN 3 AND 100),
  window_start timestamptz NOT NULL,
  hits integer NOT NULL DEFAULT 1,
  PRIMARY KEY (key, window_start)
);
CREATE INDEX IF NOT EXISTS public_throttle_window_idx ON public.public_throttle (window_start);

ALTER TABLE public.quote_shares ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quote_responses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.public_throttle ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS quote_shares_member_select ON public.quote_shares;
CREATE POLICY quote_shares_member_select ON public.quote_shares FOR SELECT TO authenticated
  USING (workspace_id = ANY ((SELECT public.myllo_my_workspaces('viewer'))::text[]));
DROP POLICY IF EXISTS quote_responses_member_select ON public.quote_responses;
CREATE POLICY quote_responses_member_select ON public.quote_responses FOR SELECT TO authenticated
  USING (workspace_id = ANY ((SELECT public.myllo_my_workspaces('viewer'))::text[]));

-- Nessuna scrittura diretta; in lettura mai l'hash del token né l'HMAC dell'IP.
REVOKE ALL ON public.quote_shares, public.quote_responses, public.public_throttle FROM PUBLIC, authenticated, anonymous, myllo_public;
GRANT SELECT (id, workspace_id, quote_id, revision_id, expires_at, revoked_at, created_by, created_at,
              first_opened_at, last_opened_at, open_count) ON public.quote_shares TO authenticated;
GRANT SELECT (id, share_id, workspace_id, quote_id, revision_id, kind, signer_name, message, reject_reason,
              terms_accepted, consent_version, created_at) ON public.quote_responses TO authenticated;

-- ---------------------------------------------------------------------------
-- Utilità interne dello schema pubblico (nessun EXECUTE per nessuno: le usa solo il proprietario).
-- ---------------------------------------------------------------------------

-- Solo le chiavi elencate di un oggetto JSON (null se non è un oggetto).
CREATE OR REPLACE FUNCTION myllo_public_api.pick(doc jsonb, keys text[]) RETURNS jsonb
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog, public AS $$
  SELECT CASE WHEN jsonb_typeof(doc) = 'object'
    THEN coalesce((SELECT jsonb_object_agg(e.key, e.value) FROM jsonb_each(doc) AS e WHERE e.key = ANY (keys)), '{}'::jsonb)
  END
$$;

-- Elementi oggetto di un array JSON, ridotti alle chiavi elencate.
CREATE OR REPLACE FUNCTION myllo_public_api.pick_each(items jsonb, keys text[]) RETURNS jsonb
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog, public AS $$
  SELECT CASE WHEN jsonb_typeof(items) = 'array'
    THEN coalesce((SELECT jsonb_agg(myllo_public_api.pick(a.v, keys) ORDER BY a.i)
                     FROM jsonb_array_elements(items) WITH ORDINALITY AS a(v, i) WHERE jsonb_typeof(a.v) = 'object'), '[]'::jsonb)
  END
$$;

-- Documento mostrato al cliente: ciò che il PDF stampa, niente di più. Fuori: note interne, note per il
-- cliente non confermate (#80), foto e rendering, indirizzo del lavoro, identificativi tecnici.
CREATE OR REPLACE FUNCTION myllo_public_api.public_document(snapshot jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog, public AS $$
  SELECT jsonb_strip_nulls(
    myllo_public_api.pick(snapshot, ARRAY['quoteNumber', 'date', 'type', 'subject', 'discount', 'totalCost', 'externalArea',
                                          'pdfLanguage', 'notes', 'pricing'])
    || jsonb_build_object(
      'customModules', myllo_public_api.pick_each(snapshot -> 'customModules', ARRAY['title', 'content']),
      'workItems', myllo_public_api.pick_each(snapshot -> 'workItems', ARRAY['id', 'name', 'title', 'price', 'billing', 'qty', 'optional']),
      'rooms', CASE WHEN jsonb_typeof(snapshot -> 'rooms') = 'array' THEN coalesce((
        SELECT jsonb_agg(
          myllo_public_api.pick(r.v, ARRAY['id', 'name', 'surfaceType', 'priceMode', 'paintType', 'paintCostPerSqm', 'ceilingPaintType',
                                           'ceilingPaintCost', 'areaWalls', 'areaCeiling', 'totalArea', 'roomTotalCost'])
          || jsonb_build_object(
            'dimensions', myllo_public_api.pick(r.v -> 'dimensions', ARRAY['length', 'width', 'height', 'openings']),
            'extras', coalesce(myllo_public_api.pick_each(r.v -> 'extras',
                                 ARRAY['id', 'name', 'kind', 'price', 'type', 'appliedSurface', 'manualArea', 'quantity', 'optional']), '[]'::jsonb),
            'clientNotes', CASE WHEN r.v -> 'clientNotesReviewed' = 'true'::jsonb THEN r.v -> 'clientNotes' END,
            'clientNotesReviewed', CASE WHEN r.v -> 'clientNotesReviewed' = 'true'::jsonb THEN 'true'::jsonb END)
          ORDER BY r.i)
          FROM jsonb_array_elements(snapshot -> 'rooms') WITH ORDINALITY AS r(v, i) WHERE jsonb_typeof(r.v) = 'object'), '[]'::jsonb) END))
$$;

-- Un colpo sul contatore della finestra corrente; false se il limite è superato.
CREATE OR REPLACE FUNCTION myllo_public_api.hit(p_key text, p_limit integer, p_window_seconds integer) RETURNS boolean
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, public AS $$
DECLARE
  win timestamptz := to_timestamp(floor(extract(epoch FROM now()) / p_window_seconds) * p_window_seconds);
  n integer;
BEGIN
  INSERT INTO public.public_throttle AS t (key, window_start, hits) VALUES (p_key, win, 1)
    ON CONFLICT (key, window_start) DO UPDATE SET hits = t.hits + 1
    RETURNING t.hits INTO n;
  RETURN n <= p_limit;
END
$$;

-- Limiti per IP (se la funzione Vercel ne passa l'HMAC) e per token. true = si può procedere.
CREATE OR REPLACE FUNCTION myllo_public_api.allowed(p_op text, p_token_hash bytea, p_ip_hmac text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, public AS $$
DECLARE
  ok boolean := true;
BEGIN
  IF p_ip_hmac IS NOT NULL THEN
    ok := myllo_public_api.hit('i:' || p_op || ':' || left(p_ip_hmac, 32), CASE p_op WHEN 'view' THEN 120 ELSE 30 END, 600);
  END IF;
  IF ok AND p_token_hash IS NOT NULL THEN
    ok := myllo_public_api.hit('t:' || p_op || ':' || left(encode(p_token_hash, 'hex'), 32), CASE p_op WHEN 'view' THEN 60 ELSE 20 END, 600);
  END IF;
  RETURN ok;
END
$$;

-- Token ben formato (43 caratteri base64url = 32 byte) → hash; altrimenti null.
CREATE OR REPLACE FUNCTION myllo_public_api.token_hash(p_token text) RETURNS bytea
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog, public AS $$
  SELECT CASE WHEN p_token ~ '^[A-Za-z0-9_-]{43}$' THEN sha256(convert_to(p_token, 'UTF8')) END
$$;

CREATE OR REPLACE FUNCTION myllo_public_api.valid_ip(p_ip_hmac text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog, public AS $$
  SELECT CASE WHEN p_ip_hmac ~ '^[0-9a-f]{64}$' THEN p_ip_hmac END
$$;

REVOKE ALL ON FUNCTION myllo_public_api.pick(jsonb, text[]), myllo_public_api.pick_each(jsonb, text[]),
  myllo_public_api.public_document(jsonb), myllo_public_api.hit(text, integer, integer),
  myllo_public_api.allowed(text, bytea, text), myllo_public_api.token_hash(text), myllo_public_api.valid_ip(text)
  FROM PUBLIC, authenticated, anonymous, myllo_public;

-- ---------------------------------------------------------------------------
-- Funzioni pubbliche (solo myllo_public). SECURITY DEFINER, search_path fisso, nessun SQL dinamico.
-- ---------------------------------------------------------------------------

-- Il preventivo dietro un token. Non segna l'apertura (vedi mark_opened).
CREATE OR REPLACE FUNCTION myllo_public_api.get_quote(p_token text, p_ip_hmac text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  h bytea := myllo_public_api.token_hash(p_token);
  s public.quote_shares%ROWTYPE;
  r public.quote_revisions%ROWTYPE;
  st public.quote_status%ROWTYPE;
  trashed boolean;
  logo text;
  decision record;
BEGIN
  IF NOT myllo_public_api.allowed('view', h, myllo_public_api.valid_ip(p_ip_hmac)) THEN
    RETURN jsonb_build_object('status', 'rate_limited');
  END IF;
  IF h IS NULL THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;
  SELECT * INTO s FROM public.quote_shares WHERE token_hash = h;
  IF NOT FOUND OR s.revoked_at IS NOT NULL OR s.expires_at <= now() THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;
  SELECT q.deleted_at IS NOT NULL INTO trashed FROM public.quotes q WHERE q.id = s.quote_id;
  IF trashed IS DISTINCT FROM false THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;
  SELECT * INTO st FROM public.quote_status WHERE quote_id = s.quote_id;
  IF st.last_sent_revision_id IS DISTINCT FROM s.revision_id THEN
    -- Nessun contenuto della vecchia versione, nessun pulsante: solo l'avviso.
    RETURN jsonb_build_object('status', 'superseded');
  END IF;
  SELECT * INTO r FROM public.quote_revisions WHERE id = s.revision_id;

  -- Logo attuale dell'impresa, solo se il documento inviato ne aveva uno (lo snapshot non contiene byte).
  IF jsonb_typeof(r.company_snapshot -> 'logo') = 'object' THEN
    SELECT cs.settings #>> '{logo,dataUrl}' INTO logo FROM public.company_settings cs WHERE cs.workspace_id = s.workspace_id LIMIT 1;
    IF logo IS NULL OR length(logo) > 300000 OR logo !~ '^data:image/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$' THEN
      logo := NULL;
    END IF;
  END IF;

  SELECT qr.kind, qr.created_at INTO decision FROM public.quote_responses qr
   WHERE qr.revision_id = s.revision_id AND qr.kind IN ('accept', 'reject') LIMIT 1;

  RETURN jsonb_build_object(
    'status', 'ok',
    'lang', left(coalesce(nullif(r.quote_snapshot ->> 'pdfLanguage', ''), nullif(r.client_snapshot ->> 'pdfLanguage', ''),
                          nullif(r.company_snapshot ->> 'pdfLanguage', ''), 'it'), 8),
    'company', jsonb_strip_nulls(myllo_public_api.pick(r.company_snapshot,
                 ARRAY['name', 'address', 'city', 'vat', 'cf', 'email', 'phone', 'website', 'disclaimer', 'footnote', 'bankInfo'])
               || jsonb_build_object('logo', logo)),
    'client', jsonb_strip_nulls(jsonb_build_object('name', left(r.client_snapshot ->> 'name', 200))),
    'quote', myllo_public_api.public_document(r.quote_snapshot),
    'revision', jsonb_build_object('no', r.revision_no, 'printedRef', r.printed_ref, 'sentAt', r.sent_at, 'validUntil', r.valid_until),
    'totals', r.totals,
    'state', jsonb_build_object('status', CASE WHEN st.status IN ('accepted', 'rejected') THEN st.status ELSE 'sent' END,
                                'at', CASE WHEN st.status IN ('accepted', 'rejected') THEN st.status_changed_at END),
    'response', CASE WHEN decision.kind IS NOT NULL THEN jsonb_build_object('kind', decision.kind, 'at', decision.created_at) END,
    'expiresAt', s.expires_at);
END
$$;

-- «Aperto il»: chiamata solo dal JavaScript della pagina dopo il rendering, mai dal GET dell'HTML,
-- così le anteprime dei link (WhatsApp, client di posta) non contano. Le aperture nei primi 60 secondi
-- dalla creazione non contano (chi ha creato il link lo prova subito, R-30).
CREATE OR REPLACE FUNCTION myllo_public_api.mark_opened(p_token text, p_ip_hmac text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  h bytea := myllo_public_api.token_hash(p_token);
  s public.quote_shares%ROWTYPE;
  counted boolean := false;
BEGIN
  IF NOT myllo_public_api.allowed('open', h, myllo_public_api.valid_ip(p_ip_hmac)) THEN
    RETURN jsonb_build_object('status', 'rate_limited');
  END IF;
  IF h IS NULL THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;
  SELECT * INTO s FROM public.quote_shares WHERE token_hash = h FOR UPDATE;
  IF NOT FOUND OR s.revoked_at IS NOT NULL OR s.expires_at <= now()
     OR NOT EXISTS (SELECT 1 FROM public.quotes q WHERE q.id = s.quote_id AND q.deleted_at IS NULL) THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;
  IF now() - s.created_at >= interval '60 seconds'
     AND EXISTS (SELECT 1 FROM public.quote_status st WHERE st.quote_id = s.quote_id AND st.last_sent_revision_id = s.revision_id) THEN
    UPDATE public.quote_shares SET first_opened_at = coalesce(first_opened_at, now()), last_opened_at = now(),
      open_count = least(open_count, 2147483646) + 1
     WHERE id = s.id;
    counted := true;
  END IF;
  RETURN jsonb_build_object('status', 'ok', 'counted', counted);
END
$$;

-- Risposta del cliente: accept | reject | question. Accetto/Rifiuto passano da myllo_apply_transition con
-- attore 'client' (aggiorna quote_status, mai la riga quotes). La doppia accettazione è un replay.
CREATE OR REPLACE FUNCTION myllo_public_api.respond(
  p_token text,
  p_kind text,
  p_name text DEFAULT NULL,
  p_message text DEFAULT NULL,
  p_reason text DEFAULT NULL,
  p_terms_accepted boolean DEFAULT false,
  p_consent_version text DEFAULT NULL,
  p_ip_hmac text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  h bytea := myllo_public_api.token_hash(p_token);
  ip text := myllo_public_api.valid_ip(p_ip_hmac);
  s public.quote_shares%ROWTYPE;
  st public.quote_status%ROWTYPE;
  existing record;
  response_id uuid := gen_random_uuid();
  v_name text := nullif(btrim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]+', ' ', 'g')), '');
  v_msg text := nullif(btrim(regexp_replace(coalesce(p_message, ''), '[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]+', '', 'g')), '');
  target text;
BEGIN
  IF NOT myllo_public_api.allowed('respond', h, ip) THEN
    RETURN jsonb_build_object('status', 'rate_limited');
  END IF;
  IF h IS NULL THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;
  SELECT * INTO s FROM public.quote_shares WHERE token_hash = h;
  IF NOT FOUND OR s.revoked_at IS NOT NULL OR s.expires_at <= now()
     OR NOT EXISTS (SELECT 1 FROM public.quotes q WHERE q.id = s.quote_id AND q.deleted_at IS NULL) THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  IF p_kind IS NULL OR p_kind NOT IN ('accept', 'reject', 'question')
     OR (v_msg IS NOT NULL AND char_length(v_msg) > 2000)
     OR (p_kind = 'accept' AND (v_name IS NULL OR char_length(v_name) NOT BETWEEN 2 AND 120 OR p_terms_accepted IS NOT TRUE
                                OR p_consent_version IS NULL OR p_consent_version !~ '^[A-Za-z0-9._-]{1,32}$'))
     OR (p_kind <> 'accept' AND v_name IS NOT NULL AND char_length(v_name) NOT BETWEEN 2 AND 120)
     OR (p_reason IS NOT NULL AND (p_kind <> 'reject' OR p_reason NOT IN ('price', 'timing', 'competitor', 'postponed', 'other'))) THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  -- Serializza le risposte dello stesso preventivo (e con le transizioni dall'app) sulla riga di stato.
  SELECT * INTO st FROM public.quote_status WHERE quote_id = s.quote_id FOR UPDATE;
  IF NOT FOUND OR st.last_sent_revision_id IS DISTINCT FROM s.revision_id THEN
    RETURN jsonb_build_object('status', 'superseded');
  END IF;

  IF p_kind = 'question' THEN
    -- Le domande sono poche per natura: al massimo 10 al giorno per link.
    IF NOT myllo_public_api.hit('q:' || left(encode(h, 'hex'), 32), 10, 86400) THEN
      RETURN jsonb_build_object('status', 'rate_limited');
    END IF;
    INSERT INTO public.quote_responses (id, share_id, workspace_id, quote_id, revision_id, kind, signer_name, message, ip_hmac)
    VALUES (response_id, s.id, s.workspace_id, s.quote_id, s.revision_id, 'question', v_name, v_msg, ip);
    RETURN jsonb_build_object('status', 'ok', 'kind', 'question', 'replayed', false);
  END IF;

  SELECT qr.kind, qr.created_at INTO existing FROM public.quote_responses qr
   WHERE qr.revision_id = s.revision_id AND qr.kind IN ('accept', 'reject') LIMIT 1;
  IF existing.kind IS NOT NULL THEN
    RETURN jsonb_build_object('status', CASE WHEN existing.kind = p_kind THEN 'ok' ELSE 'already_decided' END,
      'kind', existing.kind, 'at', existing.created_at, 'replayed', true);
  END IF;

  target := CASE p_kind WHEN 'accept' THEN 'accepted' ELSE 'rejected' END;
  BEGIN
    PERFORM public.myllo_apply_transition(s.quote_id, p_kind, 'client', s.revision_id, p_reason, response_id);
  EXCEPTION WHEN SQLSTATE 'MY409' THEN
    -- Il Titolare l'ha già segnato con l'altro esito dall'app: la decisione resta la sua.
    RETURN jsonb_build_object('status', 'already_decided', 'kind', CASE st.status WHEN 'accepted' THEN 'accept' WHEN 'rejected' THEN 'reject' END,
      'at', st.status_changed_at, 'replayed', true);
  END;

  INSERT INTO public.quote_responses (id, share_id, workspace_id, quote_id, revision_id, kind, signer_name, message, reject_reason,
    terms_accepted, consent_version, ip_hmac)
  VALUES (response_id, s.id, s.workspace_id, s.quote_id, s.revision_id, p_kind, v_name, v_msg, p_reason,
    coalesce(p_terms_accepted, false) AND p_kind = 'accept', CASE WHEN p_kind = 'accept' THEN p_consent_version END, ip);
  RETURN jsonb_build_object('status', 'ok', 'kind', p_kind, 'at', now(), 'replayed', false);
END
$$;

REVOKE ALL ON FUNCTION myllo_public_api.get_quote(text, text), myllo_public_api.mark_opened(text, text),
  myllo_public_api.respond(text, text, text, text, text, boolean, text, text)
  FROM PUBLIC, authenticated, anonymous;
GRANT EXECUTE ON FUNCTION myllo_public_api.get_quote(text, text), myllo_public_api.mark_opened(text, text),
  myllo_public_api.respond(text, text, text, text, text, boolean, text, text) TO myllo_public;

-- ---------------------------------------------------------------------------
-- RPC del professionista (Data API, authenticated).
-- ---------------------------------------------------------------------------

-- Crea il link per una revisione. Due modi:
--   * p_token_hash assente: il server genera il token e lo restituisce UNA volta sola;
--   * p_token_hash presente (hex di SHA-256): il token l'ha generato il dispositivo, anche offline, e il
--     server non lo vede mai; la chiamata è idempotente per p_share_id (outbox).
-- Scadenza predefinita: fine della giornata di validità (Europe/Rome), mai oltre 90 giorni.
CREATE OR REPLACE FUNCTION public.myllo_create_share(
  p_revision_id uuid,
  p_share_id uuid DEFAULT NULL,
  p_token_hash text DEFAULT NULL,
  p_expires_at timestamptz DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  r public.quote_revisions%ROWTYPE;
  st public.quote_status%ROWTYPE;
  existing public.quote_shares%ROWTYPE;
  uid text;
  sid uuid := coalesce(p_share_id, gen_random_uuid());
  token text;
  v_hash bytea;
  expires timestamptz;
  max_expires timestamptz := now() + interval '90 days';
BEGIN
  IF p_revision_id IS NULL OR (p_token_hash IS NOT NULL AND p_token_hash !~ '^[0-9a-f]{64}$') THEN
    RAISE EXCEPTION 'MYLLO_INVALID_SHARE' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO r FROM public.quote_revisions WHERE id = p_revision_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'MYLLO_REVISION_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  uid := public.myllo_rev_require_role(r.workspace_id, ARRAY['owner', 'member']);

  IF p_share_id IS NOT NULL THEN
    SELECT * INTO existing FROM public.quote_shares WHERE id = p_share_id;
    IF FOUND THEN
      IF existing.revision_id <> p_revision_id OR p_token_hash IS NULL OR existing.token_hash <> decode(p_token_hash, 'hex') THEN
        RAISE EXCEPTION 'MYLLO_SHARE_ID_IN_USE' USING ERRCODE = '23505';
      END IF;
      RETURN jsonb_build_object('id', existing.id, 'revision_id', existing.revision_id, 'quote_id', existing.quote_id,
        'expires_at', existing.expires_at, 'revoked_at', existing.revoked_at, 'replayed', true);
    END IF;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.quotes q WHERE q.id = r.quote_id AND q.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'MYLLO_QUOTE_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO st FROM public.quote_status WHERE quote_id = r.quote_id;
  IF st.last_sent_revision_id IS DISTINCT FROM r.id THEN
    RAISE EXCEPTION 'MYLLO_REVISION_SUPERSEDED' USING ERRCODE = 'MY409', DETAIL = 'only the last sent revision can be shared';
  END IF;
  -- Limite persistente per impresa (link creati per errore in serie, script).
  IF (SELECT count(*) FROM public.quote_shares qs WHERE qs.workspace_id = r.workspace_id AND qs.created_at > now() - interval '1 hour') >= 200 THEN
    RAISE EXCEPTION 'MYLLO_RATE_LIMITED' USING ERRCODE = 'P0001';
  END IF;

  IF p_expires_at IS NOT NULL THEN
    expires := least(greatest(p_expires_at, now() + interval '1 hour'), max_expires);
  ELSIF coalesce(r.valid_until, st.valid_until) IS NOT NULL THEN
    expires := least(((coalesce(r.valid_until, st.valid_until) + 1)::timestamp AT TIME ZONE 'Europe/Rome'), max_expires);
    IF expires <= now() THEN
      RAISE EXCEPTION 'MYLLO_OFFER_EXPIRED' USING ERRCODE = 'MY409', DETAIL = 'the offer validity has passed: choose an expiry';
    END IF;
  ELSE
    expires := now() + interval '30 days';
  END IF;

  IF p_token_hash IS NULL THEN
    -- 32 byte da due UUID v4 (pg_strong_random, 244 bit casuali): nessuna estensione richiesta.
    token := rtrim(translate(encode(decode(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex'), 'base64'), '+/', '-_'), '=');
    v_hash := sha256(convert_to(token, 'UTF8'));
  ELSE
    v_hash := decode(p_token_hash, 'hex');
  END IF;

  INSERT INTO public.quote_shares (id, workspace_id, quote_id, revision_id, token_hash, expires_at, created_by)
  VALUES (sid, r.workspace_id, r.quote_id, r.id, v_hash, expires, uid);

  RETURN jsonb_strip_nulls(jsonb_build_object('id', sid, 'revision_id', r.id, 'quote_id', r.quote_id, 'expires_at', expires,
    'token', token, 'replayed', false));
END
$$;
REVOKE ALL ON FUNCTION public.myllo_create_share(uuid, uuid, text, timestamptz) FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.myllo_create_share(uuid, uuid, text, timestamptz) TO authenticated;

-- Revoca: il link smette subito di funzionare (risposta uniforme). Idempotente.
CREATE OR REPLACE FUNCTION public.myllo_revoke_share(p_share_id uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  s public.quote_shares%ROWTYPE;
BEGIN
  SELECT * INTO s FROM public.quote_shares WHERE id = p_share_id FOR UPDATE;
  IF NOT FOUND THEN
    IF coalesce(auth.user_id()::text, '') = '' THEN
      RAISE EXCEPTION 'MYLLO_NOT_AUTHENTICATED' USING ERRCODE = '42501';
    END IF;
    RAISE EXCEPTION 'MYLLO_SHARE_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  PERFORM public.myllo_rev_require_role(s.workspace_id, ARRAY['owner', 'member']);
  UPDATE public.quote_shares SET revoked_at = coalesce(revoked_at, now()) WHERE id = s.id RETURNING * INTO s;
  RETURN jsonb_build_object('id', s.id, 'revoked_at', s.revoked_at);
END
$$;
REVOKE ALL ON FUNCTION public.myllo_revoke_share(uuid) FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.myllo_revoke_share(uuid) TO authenticated;

-- Link e risposte di un preventivo, per la scheda del professionista. SECURITY INVOKER: decide la RLS.
CREATE OR REPLACE FUNCTION public.myllo_quote_client_activity(p_quote_id text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public AS $$
  SELECT jsonb_build_object(
    'shares', coalesce((SELECT jsonb_agg(jsonb_build_object('id', s.id, 'revision_id', s.revision_id, 'expires_at', s.expires_at,
        'revoked_at', s.revoked_at, 'created_by', s.created_by, 'created_at', s.created_at, 'first_opened_at', s.first_opened_at,
        'last_opened_at', s.last_opened_at, 'open_count', s.open_count) ORDER BY s.created_at DESC)
      FROM public.quote_shares s WHERE s.quote_id = p_quote_id), '[]'::jsonb),
    'responses', coalesce((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'share_id', x.share_id, 'revision_id', x.revision_id,
        'kind', x.kind, 'signer_name', x.signer_name, 'message', x.message, 'reject_reason', x.reject_reason,
        'consent_version', x.consent_version, 'created_at', x.created_at) ORDER BY x.created_at DESC)
      FROM public.quote_responses x WHERE x.quote_id = p_quote_id), '[]'::jsonb))
$$;
REVOKE ALL ON FUNCTION public.myllo_quote_client_activity(text) FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.myllo_quote_client_activity(text) TO authenticated;

-- ---------------------------------------------------------------------------
-- Manutenzione giornaliera (api/cron/maintenance.ts, ruolo myllo_maintenance): contatori del limite di
-- frequenza scaduti e HMAC degli IP oltre 90 giorni (ADR 0013 §6, retention).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.myllo_public_maintenance() RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  throttle_rows bigint;
  ip_rows bigint;
BEGIN
  DELETE FROM public.public_throttle WHERE window_start < now() - interval '2 days';
  GET DIAGNOSTICS throttle_rows = ROW_COUNT;
  UPDATE public.quote_responses SET ip_hmac = NULL WHERE ip_hmac IS NOT NULL AND created_at < now() - interval '90 days';
  GET DIAGNOSTICS ip_rows = ROW_COUNT;
  RETURN jsonb_build_object('throttle_deleted', throttle_rows, 'ip_cleared', ip_rows);
END
$$;
REVOKE ALL ON FUNCTION public.myllo_public_maintenance() FROM PUBLIC, authenticated, anonymous;
GRANT EXECUTE ON FUNCTION public.myllo_public_maintenance() TO myllo_maintenance;

INSERT INTO public.myllo_migrations (version, name) VALUES ('0008', 'client_area_delivery') ON CONFLICT (version) DO NOTHING;

COMMIT;
