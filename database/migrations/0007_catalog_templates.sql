-- 0007: listino «I miei prezzi» (#53) e modelli di preventivo (#54).
-- Requires 0003 (public.myllo_bump_revision) and 0004 (workspaces, public.myllo_my_workspaces,
-- public.myllo_workspace_guard). Additive and idempotent: no existing table or value is touched.
--
-- Both tables are workspace data: every member reads; owner and member write; only the owner
-- deletes. Adding a price to a quote copies it into quote_data: nothing references these rows,
-- so changing or deleting one never alters a document.
BEGIN;

CREATE TABLE IF NOT EXISTS public.catalog_items (
  id uuid PRIMARY KEY, -- generated on the device: a replayed create is the same row
  workspace_id text NOT NULL REFERENCES public.workspaces (id),
  user_id text NOT NULL, -- author
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 200),
  category text NOT NULL DEFAULT 'altro' CHECK (category IN ('tinteggiatura', 'rasatura', 'decorazione',
    'facciate', 'preparazione', 'protezioni', 'manodopera', 'altro')),
  unit text NOT NULL CHECK (unit IN ('m2', 'm', 'h', 'pz', 'corpo')),
  price_cents bigint NOT NULL CHECK (price_cents BETWEEN 0 AND 100000000000),
  cost_cents bigint CHECK (cost_cents BETWEEN 0 AND 100000000000), -- internal, never printed
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  active boolean NOT NULL DEFAULT true,
  used_count integer NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  last_used_at timestamptz,
  revision bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS catalog_items_workspace_idx ON public.catalog_items (workspace_id, category, name);

CREATE TABLE IF NOT EXISTS public.quote_templates (
  id uuid PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES public.workspaces (id),
  user_id text NOT NULL,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  quote_type text NOT NULL CHECK (quote_type IN ('INTERNI', 'ESTERNI', 'GENERICA')),
  -- Quote body only. The key list is closed: no customer, number, date, photos or work site
  -- can be stored here, whatever the client sends.
  payload jsonb NOT NULL CHECK (
    jsonb_typeof(payload) = 'object'
    AND payload - ARRAY['subject', 'rooms', 'workItems', 'externalArea', 'customModules', 'notes', 'pricing'] = '{}'::jsonb
    AND octet_length(payload::text) <= 1048576),
  revision bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS quote_templates_workspace_idx ON public.quote_templates (workspace_id, name);

CREATE OR REPLACE FUNCTION public.myllo_touch_updated_at() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := now();
  ELSE
    NEW.created_at := OLD.created_at;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS myllo_catalog_workspace ON public.catalog_items;
CREATE TRIGGER myllo_catalog_workspace BEFORE INSERT OR UPDATE ON public.catalog_items
  FOR EACH ROW EXECUTE FUNCTION public.myllo_workspace_guard('member');
DROP TRIGGER IF EXISTS myllo_catalog_revision ON public.catalog_items;
CREATE TRIGGER myllo_catalog_revision BEFORE INSERT OR UPDATE ON public.catalog_items
  FOR EACH ROW EXECUTE FUNCTION public.myllo_bump_revision();
DROP TRIGGER IF EXISTS myllo_catalog_touch ON public.catalog_items;
CREATE TRIGGER myllo_catalog_touch BEFORE INSERT OR UPDATE ON public.catalog_items
  FOR EACH ROW EXECUTE FUNCTION public.myllo_touch_updated_at();
DROP TRIGGER IF EXISTS myllo_templates_workspace ON public.quote_templates;
CREATE TRIGGER myllo_templates_workspace BEFORE INSERT OR UPDATE ON public.quote_templates
  FOR EACH ROW EXECUTE FUNCTION public.myllo_workspace_guard('member');
DROP TRIGGER IF EXISTS myllo_templates_revision ON public.quote_templates;
CREATE TRIGGER myllo_templates_revision BEFORE INSERT OR UPDATE ON public.quote_templates
  FOR EACH ROW EXECUTE FUNCTION public.myllo_bump_revision();
DROP TRIGGER IF EXISTS myllo_templates_touch ON public.quote_templates;
CREATE TRIGGER myllo_templates_touch BEFORE INSERT OR UPDATE ON public.quote_templates
  FOR EACH ROW EXECUTE FUNCTION public.myllo_touch_updated_at();

-- «Usato»: counted without rewriting the entry (an offline price edit of another device is not
-- overwritten). SECURITY INVOKER: the update policy decides who may call it on which row.
CREATE OR REPLACE FUNCTION public.myllo_catalog_mark_used(p_id uuid, p_at timestamptz DEFAULT now()) RETURNS void
LANGUAGE sql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
  UPDATE public.catalog_items
     SET used_count = used_count + 1,
         last_used_at = greatest(coalesce(last_used_at, '-infinity'), least(coalesce(p_at, now()), now()))
   WHERE id = p_id
$$;
REVOKE ALL ON FUNCTION public.myllo_catalog_mark_used(uuid, timestamptz) FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.myllo_catalog_mark_used(uuid, timestamptz) TO authenticated;

ALTER TABLE public.catalog_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quote_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS catalog_items_select ON public.catalog_items;
CREATE POLICY catalog_items_select ON public.catalog_items FOR SELECT TO authenticated
  USING (workspace_id = ANY ((SELECT public.myllo_my_workspaces('viewer'))::text[]));
DROP POLICY IF EXISTS catalog_items_insert ON public.catalog_items;
CREATE POLICY catalog_items_insert ON public.catalog_items FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.user_id()) AND workspace_id = ANY ((SELECT public.myllo_my_workspaces('member'))::text[]));
DROP POLICY IF EXISTS catalog_items_update ON public.catalog_items;
CREATE POLICY catalog_items_update ON public.catalog_items FOR UPDATE TO authenticated
  USING (workspace_id = ANY ((SELECT public.myllo_my_workspaces('member'))::text[]))
  WITH CHECK (workspace_id = ANY ((SELECT public.myllo_my_workspaces('member'))::text[]));
DROP POLICY IF EXISTS catalog_items_delete ON public.catalog_items;
CREATE POLICY catalog_items_delete ON public.catalog_items FOR DELETE TO authenticated
  USING (workspace_id = ANY ((SELECT public.myllo_my_workspaces('owner'))::text[]));

DROP POLICY IF EXISTS quote_templates_select ON public.quote_templates;
CREATE POLICY quote_templates_select ON public.quote_templates FOR SELECT TO authenticated
  USING (workspace_id = ANY ((SELECT public.myllo_my_workspaces('viewer'))::text[]));
DROP POLICY IF EXISTS quote_templates_insert ON public.quote_templates;
CREATE POLICY quote_templates_insert ON public.quote_templates FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.user_id()) AND workspace_id = ANY ((SELECT public.myllo_my_workspaces('member'))::text[]));
DROP POLICY IF EXISTS quote_templates_update ON public.quote_templates;
CREATE POLICY quote_templates_update ON public.quote_templates FOR UPDATE TO authenticated
  USING (workspace_id = ANY ((SELECT public.myllo_my_workspaces('member'))::text[]))
  WITH CHECK (workspace_id = ANY ((SELECT public.myllo_my_workspaces('member'))::text[]));
DROP POLICY IF EXISTS quote_templates_delete ON public.quote_templates;
CREATE POLICY quote_templates_delete ON public.quote_templates FOR DELETE TO authenticated
  USING (workspace_id = ANY ((SELECT public.myllo_my_workspaces('owner'))::text[]));

REVOKE ALL ON public.catalog_items, public.quote_templates FROM PUBLIC, authenticated, anonymous;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.catalog_items, public.quote_templates TO authenticated;

INSERT INTO public.myllo_migrations (version, name) VALUES ('0007', 'catalog_templates') ON CONFLICT (version) DO NOTHING;

COMMIT;
