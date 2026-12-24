-- 0016: cantieri (#62 C2). Un cliente può avere più cantieri (indirizzo, note, stato attivo/archiviato);
-- un preventivo si collega a un cantiere con `workSite.siteId` dentro quote_data (nessuna colonna nuova
-- su quotes: i documenti esistenti non cambiano e una build 0.0.3 riscrive il campo com'è).
-- Requires 0003 (myllo_bump_revision), 0004 (workspaces, myllo_my_workspaces, myllo_workspace_guard),
-- 0007 (myllo_touch_updated_at). Additiva e idempotente.
--
-- Permessi come i clienti: tutti i membri leggono; Titolare e Collaboratore creano e modificano
-- (anche archiviano); solo il Titolare elimina. Il cantiere appartiene all'impresa del suo cliente.
--
-- Dati esistenti: al primo avvio, per ogni indirizzo del lavoro già scritto in un preventivo (diverso da
-- quello del cliente) nasce un cantiere con id deterministico, uno per cliente e indirizzo. quote_data
-- non si tocca: l'app collega quei preventivi al cantiere confrontando l'indirizzo (domain/workSites.ts).
-- La prima foto «prima/dopo» (#61) non ha bisogno di colonne: sta nei metadati della foto (quote_data).
BEGIN;

CREATE TABLE IF NOT EXISTS public.work_sites (
  id uuid PRIMARY KEY, -- generato sul dispositivo: un create ripetuto è la stessa riga
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  user_id text NOT NULL, -- autore
  client_id text NOT NULL REFERENCES public.clients (id) ON DELETE CASCADE,
  name text NOT NULL DEFAULT '' CHECK (char_length(name) <= 120),
  address text NOT NULL DEFAULT '' CHECK (char_length(address) <= 300),
  zip text NOT NULL DEFAULT '' CHECK (char_length(zip) <= 20),
  city text NOT NULL DEFAULT '' CHECK (char_length(city) <= 120),
  province text NOT NULL DEFAULT '' CHECK (char_length(province) <= 10),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 4000),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  revision bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (char_length(btrim(name)) > 0 OR char_length(btrim(address)) > 0)
);
CREATE INDEX IF NOT EXISTS work_sites_client_idx ON public.work_sites (workspace_id, client_id, status);

-- Backfill una sola volta (alla prima applicazione), prima dei trigger: chi esegue la migrazione non ha
-- un'identità del Data API. Indirizzi dei preventivi non nel cestino, diversi da quello del cliente.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.myllo_migrations WHERE version = '0016') THEN
    INSERT INTO public.work_sites (id, workspace_id, user_id, client_id, address, zip, city, province, created_at, updated_at)
    SELECT DISTINCT ON (s.workspace_id, s.client_id, s.key)
           md5('myllo-work-site:' || s.workspace_id || ':' || s.client_id || ':' || s.key)::uuid,
           s.workspace_id, s.user_id, s.client_id, s.address, s.zip, s.city, s.province, s.created_at, s.created_at
      FROM (
        SELECT q.workspace_id, q.user_id, q.client_id, q.created_at,
               left(btrim(coalesce(q.quote_data #>> '{workSite,address}', '')), 300) AS address,
               left(btrim(coalesce(q.quote_data #>> '{workSite,zip}', '')), 20) AS zip,
               left(btrim(coalesce(q.quote_data #>> '{workSite,city}', '')), 120) AS city,
               left(upper(btrim(coalesce(q.quote_data #>> '{workSite,province}', ''))), 10) AS province,
               lower(regexp_replace(coalesce(q.quote_data #>> '{workSite,address}', '') || '|' || coalesce(q.quote_data #>> '{workSite,city}', ''), '[^[:alnum:]|]+', '', 'g')) AS key
          FROM public.quotes q JOIN public.clients c ON c.id = q.client_id
         WHERE q.deleted_at IS NULL AND c.deleted_at IS NULL AND q.workspace_id IS NOT NULL
           AND jsonb_typeof(q.quote_data -> 'workSite') = 'object'
           AND coalesce(q.quote_data #>> '{workSite,sameAsClient}', '') <> 'true'
           AND btrim(coalesce(q.quote_data #>> '{workSite,address}', '')) <> ''
      ) s
     ORDER BY s.workspace_id, s.client_id, s.key, s.created_at
    ON CONFLICT (id) DO NOTHING;
  END IF;
END
$$;

-- Il cantiere sta nell'impresa del suo cliente (scritto dal server, mai dal chiamante).
CREATE OR REPLACE FUNCTION public.myllo_work_sites_parent() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
DECLARE parent_workspace text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.client_id IS DISTINCT FROM OLD.client_id THEN
    RAISE EXCEPTION 'myllo: client_id is immutable' USING ERRCODE = '42501';
  END IF;
  SELECT c.workspace_id INTO parent_workspace FROM public.clients c WHERE c.id = NEW.client_id;
  IF NOT FOUND OR (NEW.workspace_id IS NOT NULL AND NEW.workspace_id <> parent_workspace) THEN
    RAISE EXCEPTION 'myllo_parent_not_found' USING ERRCODE = '23503';
  END IF;
  NEW.workspace_id := parent_workspace;
  NEW.province := upper(NEW.province);
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS myllo_work_sites_parent ON public.work_sites;
CREATE TRIGGER myllo_work_sites_parent BEFORE INSERT OR UPDATE ON public.work_sites
  FOR EACH ROW EXECUTE FUNCTION public.myllo_work_sites_parent();
-- Ordine alfabetico dei trigger BEFORE: _parent, poi _revision, _touch, _workspace (guard sul ruolo).
DROP TRIGGER IF EXISTS myllo_work_sites_revision ON public.work_sites;
CREATE TRIGGER myllo_work_sites_revision BEFORE INSERT OR UPDATE ON public.work_sites
  FOR EACH ROW EXECUTE FUNCTION public.myllo_bump_revision();
DROP TRIGGER IF EXISTS myllo_work_sites_touch ON public.work_sites;
CREATE TRIGGER myllo_work_sites_touch BEFORE INSERT OR UPDATE ON public.work_sites
  FOR EACH ROW EXECUTE FUNCTION public.myllo_touch_updated_at();
DROP TRIGGER IF EXISTS myllo_work_sites_workspace ON public.work_sites;
CREATE TRIGGER myllo_work_sites_workspace BEFORE INSERT OR UPDATE ON public.work_sites
  FOR EACH ROW EXECUTE FUNCTION public.myllo_workspace_guard('member');

ALTER TABLE public.work_sites ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS work_sites_select ON public.work_sites;
CREATE POLICY work_sites_select ON public.work_sites FOR SELECT TO authenticated
  USING (workspace_id = ANY ((SELECT public.myllo_my_workspaces('viewer'))::text[]));
DROP POLICY IF EXISTS work_sites_insert ON public.work_sites;
CREATE POLICY work_sites_insert ON public.work_sites FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.user_id()) AND workspace_id = ANY ((SELECT public.myllo_my_workspaces('member'))::text[]));
DROP POLICY IF EXISTS work_sites_update ON public.work_sites;
CREATE POLICY work_sites_update ON public.work_sites FOR UPDATE TO authenticated
  USING (workspace_id = ANY ((SELECT public.myllo_my_workspaces('member'))::text[]))
  WITH CHECK (workspace_id = ANY ((SELECT public.myllo_my_workspaces('member'))::text[]));
DROP POLICY IF EXISTS work_sites_delete ON public.work_sites;
CREATE POLICY work_sites_delete ON public.work_sites FOR DELETE TO authenticated
  USING (workspace_id = ANY ((SELECT public.myllo_my_workspaces('owner'))::text[]));

-- Prima si revoca: i privilegi di default possono aver dato tutto sulle tabelle nuove.
REVOKE ALL ON public.work_sites FROM PUBLIC, authenticated, anonymous;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.work_sites TO authenticated;
REVOKE ALL ON FUNCTION public.myllo_work_sites_parent() FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anonymous') THEN
    REVOKE ALL ON FUNCTION public.myllo_work_sites_parent() FROM anonymous;
  END IF;
END $$;

INSERT INTO public.myllo_migrations (version, name) VALUES ('0016', 'work_sites') ON CONFLICT (version) DO NOTHING;

COMMIT;
