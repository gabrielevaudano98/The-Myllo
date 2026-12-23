-- 0014: la pagina del cliente riceve l'aspetto scelto dall'impresa per i suoi documenti.
-- Richiede la 0008.
--
--   * myllo_public_api.get_quote: in «company» anche pdfStyle (modello, colore, carattere, grandezza del logo),
--     letto dalla revisione inviata come gli altri dati dell'impresa. Nessun altro dato in più.
--     La pagina accetta solo valori conosciuti (src/domain/pdfStyle.ts); senza pdfStyle resta l'aspetto Myllo.
-- Nessuna tabella e nessun dato cambiano. Idempotente. Applicabile dal proprietario non superuser.
BEGIN;

DO $$
BEGIN
  IF to_regprocedure('myllo_public_api.get_quote(text, text)') IS NULL OR to_regprocedure('myllo_public_api.pick(jsonb, text[])') IS NULL THEN
    RAISE EXCEPTION '0014 richiede la migrazione 0008';
  END IF;
END $$;

-- Come nella 0008, con pdfStyle in più. CREATE OR REPLACE conserva proprietario e permessi (solo myllo_public).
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
               || jsonb_build_object('logo', logo,
                    'pdfStyle', myllo_public_api.pick(r.company_snapshot -> 'pdfStyle', ARRAY['template', 'color', 'font', 'logoSize']))),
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

INSERT INTO public.myllo_migrations (version, name) VALUES ('0014', 'client_pdf_style') ON CONFLICT (version) DO NOTHING;

COMMIT;
