-- 0015: il PDF davvero inviato di una revisione (#56). Il dispositivo carica il PDF (attachments, kind
-- 'revision_pdf', id = id della revisione) dopo l'invio; questa RPC ne scrive la chiave sulla revisione
-- una sola volta. Requires 0005 and 0006. Additiva e idempotente.
--
-- Le revisioni restano immutabili: il trigger accetta un solo UPDATE, quello di questa RPC (variabile
-- locale myllo.attach_pdf), e solo da pdf_object_key/pdf_sha256 vuoti a valorizzati, con ogni altra
-- colonna identica. authenticated non ha comunque UPDATE sulla tabella.
BEGIN;

CREATE OR REPLACE FUNCTION public.myllo_revision_rows_immutable() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF TG_TABLE_NAME = 'quote_revisions' AND current_setting('myllo.attach_pdf', true) = 'on'
       AND OLD.pdf_object_key IS NULL AND NEW.pdf_object_key IS NOT NULL
       AND (to_jsonb(NEW) - 'pdf_object_key' - 'pdf_sha256') = (to_jsonb(OLD) - 'pdf_object_key' - 'pdf_sha256') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'MYLLO_REVISION_IMMUTABLE' USING ERRCODE = '42501', DETAIL = TG_TABLE_NAME || ' rows are never updated';
  END IF;
  IF current_setting('myllo.purge', true) = 'on'
     OR NOT EXISTS (SELECT 1 FROM public.quotes q WHERE q.id = OLD.quote_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'MYLLO_REVISION_IMMUTABLE' USING ERRCODE = '42501', DETAIL = TG_TABLE_NAME || ' rows go only with their quote';
END
$$;

-- Collega il PDF caricato (attachments.id = p_revision_id, pronto, stessa impresa e stesso preventivo).
-- Idempotente: se la revisione ha già un PDF lo restituisce. Owner e member, come myllo_record_revision.
CREATE OR REPLACE FUNCTION public.myllo_attach_revision_pdf(p_revision_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  r public.quote_revisions%ROWTYPE;
  file record;
BEGIN
  IF p_revision_id IS NULL THEN
    RAISE EXCEPTION 'MYLLO_INVALID_REVISION' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO r FROM public.quote_revisions WHERE id = p_revision_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'MYLLO_REVISION_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  PERFORM public.myllo_rev_require_role(r.workspace_id, ARRAY['owner', 'member']);
  IF r.pdf_object_key IS NOT NULL THEN
    RETURN jsonb_build_object('id', r.id, 'pdf_object_key', r.pdf_object_key, 'replayed', true);
  END IF;
  SELECT a.object_key, a.sha256 INTO file FROM public.attachments a
   WHERE a.id = p_revision_id AND a.kind = 'revision_pdf' AND a.status = 'ready' AND a.deleted_at IS NULL
     AND a.workspace_id = r.workspace_id AND a.quote_id = r.quote_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'MYLLO_PDF_NOT_READY' USING ERRCODE = 'P0002';
  END IF;
  PERFORM set_config('myllo.attach_pdf', 'on', true);
  UPDATE public.quote_revisions SET pdf_object_key = file.object_key, pdf_sha256 = file.sha256 WHERE id = r.id;
  PERFORM set_config('myllo.attach_pdf', 'off', true);
  RETURN jsonb_build_object('id', r.id, 'pdf_object_key', file.object_key, 'replayed', false);
END
$$;
REVOKE ALL ON FUNCTION public.myllo_attach_revision_pdf(uuid) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anonymous') THEN
    REVOKE ALL ON FUNCTION public.myllo_attach_revision_pdf(uuid) FROM anonymous;
  END IF;
END $$;
GRANT EXECUTE ON FUNCTION public.myllo_attach_revision_pdf(uuid) TO authenticated;

INSERT INTO public.myllo_migrations (version, name) VALUES ('0015', 'revision_pdf') ON CONFLICT (version) DO NOTHING;

COMMIT;
