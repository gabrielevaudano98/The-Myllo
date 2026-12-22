-- 0013: condizioni per creare il link del cliente (#57, #63; fase 1 legale: pagina di sola lettura).
-- Richiede la 0004, la 0005 e la 0008.
--
--   * public.workspace_agreements: accordo sul trattamento dei dati accettato dal Titolare (GDPR art. 28).
--     Una riga per impresa e versione del testo: utente, momento, impronta del testo, dati dell'impresa.
--     In lettura per i membri; si scrive solo con myllo_accept_agreement (solo Titolare, idempotente).
--   * Un link nuovo richiede: un accordo accettato; nome, indirizzo, P. IVA ed email dell'impresa nella
--     revisione inviata (servono all'informativa); cliente privato o azienda (clientKind). Trigger su
--     quote_shares: vale anche per una versione vecchia dell'app. I link già creati non cambiano.
--     Quale versione dell'accordo serve lo decide l'app; il database pretende che ne esista una.
--   * La pagina del cliente riceve anche clientKind, per stampare il diritto di recesso nel PDF.
-- Idempotente. Applicabile dal proprietario non superuser.
BEGIN;

DO $$
BEGIN
  IF to_regclass('public.quote_shares') IS NULL OR to_regprocedure('public.myllo_rev_require_role(text, text[])') IS NULL THEN
    RAISE EXCEPTION '0013 richiede le migrazioni 0004, 0005 e 0008';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.workspace_agreements (
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  version text NOT NULL CHECK (version ~ '^[A-Za-z0-9._-]{1,40}$'),
  -- SHA-256 del testo mostrato: dimostra che cosa è stato accettato
  text_sha256 text NOT NULL CHECK (text_sha256 ~ '^[0-9a-f]{64}$'),
  accepted_by text NOT NULL,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  -- impresa (titolare del trattamento) come risultava dal profilo: name, address, vat, email
  controller jsonb NOT NULL CHECK (jsonb_typeof(controller) = 'object'),
  PRIMARY KEY (workspace_id, version)
);
ALTER TABLE public.workspace_agreements ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_agreements_member_select ON public.workspace_agreements;
CREATE POLICY workspace_agreements_member_select ON public.workspace_agreements FOR SELECT TO authenticated
  USING (workspace_id = ANY ((SELECT public.myllo_my_workspaces('viewer'))::text[]));
REVOKE ALL ON public.workspace_agreements FROM PUBLIC, authenticated, anonymous, myllo_public;
GRANT SELECT ON public.workspace_agreements TO authenticated;

-- Accettazione: solo il Titolare. La prima resta: una seconda della stessa versione la restituisce.
CREATE OR REPLACE FUNCTION public.myllo_accept_agreement(
  p_workspace_id text,
  p_version text,
  p_text_sha256 text,
  p_controller jsonb
) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  uid text := public.myllo_rev_require_role(p_workspace_id, ARRAY['owner']);
  v_controller jsonb;
  a public.workspace_agreements%ROWTYPE;
BEGIN
  SELECT coalesce(jsonb_object_agg(k, left(btrim(p_controller ->> k), 300)), '{}'::jsonb) INTO v_controller
    FROM unnest(ARRAY['name', 'address', 'vat', 'email']) AS k
   WHERE nullif(btrim(p_controller ->> k), '') IS NOT NULL;
  IF p_version IS NULL OR p_version !~ '^[A-Za-z0-9._-]{1,40}$'
     OR p_text_sha256 IS NULL OR p_text_sha256 !~ '^[0-9a-f]{64}$'
     OR (SELECT count(*) FROM jsonb_object_keys(v_controller)) <> 4 THEN
    RAISE EXCEPTION 'MYLLO_INVALID_AGREEMENT' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.workspace_agreements (workspace_id, version, text_sha256, accepted_by, controller)
    VALUES (p_workspace_id, p_version, p_text_sha256, uid, v_controller)
    ON CONFLICT (workspace_id, version) DO NOTHING;
  SELECT * INTO a FROM public.workspace_agreements WHERE workspace_id = p_workspace_id AND version = p_version;
  RETURN jsonb_build_object('version', a.version, 'accepted_at', a.accepted_at, 'accepted_by', a.accepted_by,
    'text_sha256', a.text_sha256, 'controller', a.controller);
END
$$;
REVOKE ALL ON FUNCTION public.myllo_accept_agreement(text, text, text, jsonb) FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.myllo_accept_agreement(text, text, text, jsonb) TO authenticated;

-- Condizioni del link, controllate a ogni inserimento (myllo_create_share, 0008).
CREATE OR REPLACE FUNCTION public.myllo_share_requirements() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  r public.quote_revisions%ROWTYPE;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.workspace_agreements a WHERE a.workspace_id = NEW.workspace_id) THEN
    RAISE EXCEPTION 'MYLLO_AGREEMENT_REQUIRED' USING ERRCODE = 'MY409', DETAIL = 'the owner has not accepted the data agreement';
  END IF;
  SELECT * INTO r FROM public.quote_revisions WHERE id = NEW.revision_id;
  IF EXISTS (SELECT 1 FROM unnest(ARRAY['name', 'address', 'vat', 'email']) AS k
              WHERE nullif(btrim(r.company_snapshot ->> k), '') IS NULL) THEN
    RAISE EXCEPTION 'MYLLO_COMPANY_INCOMPLETE' USING ERRCODE = 'MY409', DETAIL = 'name, address, vat and email are required by the privacy notice';
  END IF;
  IF (r.quote_snapshot ->> 'clientKind') IS NULL OR r.quote_snapshot ->> 'clientKind' NOT IN ('consumer', 'business') THEN
    RAISE EXCEPTION 'MYLLO_CLIENT_KIND_REQUIRED' USING ERRCODE = 'MY409', DETAIL = 'private customer or company not chosen';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.myllo_share_requirements() FROM PUBLIC, authenticated, anonymous;
DROP TRIGGER IF EXISTS quote_shares_requirements ON public.quote_shares;
CREATE TRIGGER quote_shares_requirements BEFORE INSERT ON public.quote_shares
  FOR EACH ROW EXECUTE FUNCTION public.myllo_share_requirements();

-- Come nella 0008, con clientKind in più.
CREATE OR REPLACE FUNCTION myllo_public_api.public_document(snapshot jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog, public AS $$
  SELECT jsonb_strip_nulls(
    myllo_public_api.pick(snapshot, ARRAY['quoteNumber', 'date', 'type', 'subject', 'discount', 'totalCost', 'externalArea',
                                          'pdfLanguage', 'notes', 'pricing', 'clientKind'])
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
REVOKE ALL ON FUNCTION myllo_public_api.public_document(jsonb) FROM PUBLIC, authenticated, anonymous, myllo_public;

INSERT INTO public.myllo_migrations (version, name) VALUES ('0013', 'client_link_requirements') ON CONFLICT (version) DO NOTHING;

COMMIT;
