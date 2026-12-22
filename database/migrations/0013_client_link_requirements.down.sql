-- DISTRUTTIVO: elimina gli accordi sul trattamento dei dati accettati dalle imprese (chi, quando, quale testo).
-- Dopo la prima accettazione vera si procede solo in avanti. I link già creati restano; quelli nuovi non
-- hanno più condizioni nel database.
-- Reverts 0013_client_link_requirements.sql.
BEGIN;

DROP TRIGGER IF EXISTS quote_shares_requirements ON public.quote_shares;
DROP FUNCTION IF EXISTS public.myllo_share_requirements();
DROP FUNCTION IF EXISTS public.myllo_accept_agreement(text, text, text, jsonb);
DROP TABLE IF EXISTS public.workspace_agreements;

-- Versione della 0008.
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
REVOKE ALL ON FUNCTION myllo_public_api.public_document(jsonb) FROM PUBLIC, authenticated, anonymous, myllo_public;

DELETE FROM public.myllo_migrations WHERE version = '0013';

COMMIT;
