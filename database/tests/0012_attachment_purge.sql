-- 0012: pulizia dei file (#61, #63; ADR 0013 §4). Dati sintetici con id t012p-.
\set ON_ERROR_STOP on
GRANT myllo_maintenance TO neondb_owner WITH INHERIT FALSE, SET TRUE;
SET ROLE authenticated;
SET app.uid = 't012p-a';
INSERT INTO public.clients (id, user_id, name) VALUES ('t012p-c1', 't012p-a', 'Cliente');
INSERT INTO public.quotes (id, client_id, user_id, quote_data) VALUES
  ('t012p-q1', 't012p-c1', 't012p-a', '{}'), ('t012p-q2', 't012p-c1', 't012p-a', '{}');
INSERT INTO public.attachments (id, quote_id, kind, mime, bytes, sha256)
  SELECT ('00000000-0000-4000-8000-0000000120' || n)::uuid, CASE WHEN n = '06' THEN 't012p-q2' ELSE 't012p-q1' END,
         'site', 'image/jpeg', 10, repeat('a', 64)
    FROM unnest(ARRAY['01', '02', '03', '04', '05', '06', '07']) AS n;
RESET ROLE;
-- 01 live · 02 trashed 31 days · 03 trashed 29 days · 04 pending 25 h · 05 pinned, trashed and old · 06 quote purged · 07 pending 23 h
UPDATE public.attachments SET status = 'ready' WHERE id::text ~ '0120(01|02|03|05|06)$';
-- The trash stamp is set by the trigger on update: disable it to build old dates.
ALTER TABLE public.attachments DISABLE TRIGGER myllo_attachments_update;
UPDATE public.attachments SET deleted_at = now() - interval '31 days' WHERE id::text ~ '0120(02|05)$';
UPDATE public.attachments SET deleted_at = now() - interval '29 days' WHERE id::text ~ '012003$';
UPDATE public.attachments SET created_at = now() - interval '25 hours' WHERE id::text ~ '012004$';
UPDATE public.attachments SET created_at = now() - interval '23 hours' WHERE id::text ~ '012007$';
UPDATE public.attachments SET pinned = true WHERE id::text ~ '012005$';
ALTER TABLE public.attachments ENABLE TRIGGER myllo_attachments_update;
DELETE FROM public.quotes WHERE id = 't012p-q2';
CREATE TEMP TABLE t012p_keys AS SELECT right(id::text, 2) AS n, object_key FROM public.attachments WHERE id::text ~ '0120..$';
GRANT SELECT ON t012p_keys TO myllo_maintenance;
DELETE FROM public.attachment_purge_queue;

DO $$
DECLARE fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY['public.myllo_attachment_purge_claim(integer)', 'public.myllo_attachment_purge_done(jsonb, jsonb)'] LOOP
    ASSERT NOT has_function_privilege('authenticated', fn, 'EXECUTE'), fn || ' authenticated';
    ASSERT NOT has_function_privilege('anonymous', fn, 'EXECUTE'), fn || ' anonymous';
    ASSERT has_function_privilege('myllo_maintenance', fn, 'EXECUTE'), fn || ' maintenance';
  END LOOP;
END $$;

SET ROLE myllo_maintenance;
DO $$
DECLARE got jsonb; want jsonb; first text;
BEGIN
  got := public.myllo_attachment_purge_claim(500);
  SELECT jsonb_agg(object_key) INTO want FROM t012p_keys WHERE n IN ('02', '04', '06');
  ASSERT got @> want AND want @> got, format('claimed %s, expected %s', got, want);
  -- Idempotent: nothing confirmed yet, the same batch comes back; the limit bounds it.
  ASSERT public.myllo_attachment_purge_claim(500) @> want, 'second claim';
  ASSERT jsonb_array_length(public.myllo_attachment_purge_claim(1)) = 1, 'limit';
  first := want ->> 0;
  ASSERT public.myllo_attachment_purge_done(jsonb_build_array(first), jsonb_build_array(want ->> 1)) = 1, 'done';
  ASSERT public.myllo_attachment_purge_done(jsonb_build_array(first)) = 0, 'done twice';
  ASSERT jsonb_array_length(public.myllo_attachment_purge_claim(500)) = 2, 'queue after done';
END $$;
RESET ROLE;

DO $$
BEGIN
  ASSERT (SELECT string_agg(right(id::text, 2), ',' ORDER BY id) FROM public.attachments WHERE id::text ~ '0120..$') = '01,03,05,07', 'wrong rows removed';
END $$;
