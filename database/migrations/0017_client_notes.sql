-- 0017: note sul cliente. Una pagina libera per cliente, fatta di righe (testo, titoli, elenchi, attività con
-- scadenza e persona facoltative): mai nel preventivo, nel PDF o nella pagina del cliente.
-- Requires 0003 (myllo_bump_revision), 0004 (workspaces, myllo_my_workspaces, myllo_workspace_guard),
-- 0007 (myllo_touch_updated_at). Additiva e idempotente: nessun dato esistente cambia.
--
-- Permessi: tutti i membri leggono; Titolare e Collaboratore scrivono, segnano come fatte ed eliminano.
BEGIN;

CREATE TABLE IF NOT EXISTS public.client_notes (
  id uuid PRIMARY KEY, -- generato sul dispositivo: un create ripetuto è la stessa riga
  workspace_id text NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  user_id text NOT NULL, -- autore
  client_id text NOT NULL REFERENCES public.clients (id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'heading', 'subheading', 'bullet', 'number', 'task', 'callout')),
  body text NOT NULL DEFAULT '' CHECK (char_length(body) <= 2000), -- vuoto = riga bianca
  -- Lo stesso testo con grassetto, collegamenti ecc.; NULL = senza formattazione.
  runs jsonb CHECK (runs IS NULL OR (jsonb_typeof(runs) = 'array' AND octet_length(runs::text) <= 200000)),
  sort_order double precision NOT NULL DEFAULT 0, -- posto nella pagina
  due_on date CHECK (due_on IS NULL OR kind = 'task'), -- giorno di calendario italiano
  due_time time CHECK (due_time IS NULL OR due_on IS NOT NULL), -- ora italiana; NULL = quel giorno
  assignee text CHECK (assignee IS NULL OR kind = 'task'), -- membro dell'impresa che la deve fare
  done_at timestamptz CHECK (done_at IS NULL OR kind = 'task'), -- NULL = da fare
  revision bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS client_notes_client_idx ON public.client_notes (workspace_id, client_id);
-- Attività da ricordare: quelle con una scadenza e ancora da fare.
CREATE INDEX IF NOT EXISTS client_notes_due_idx ON public.client_notes (due_on) WHERE due_on IS NOT NULL AND done_at IS NULL;
CREATE INDEX IF NOT EXISTS client_notes_client_fk_idx ON public.client_notes (client_id);

-- La nota sta nell'impresa del suo cliente (scritto dal server, mai dal chiamante).
CREATE OR REPLACE FUNCTION public.myllo_client_notes_parent() RETURNS trigger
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
  -- Si assegna solo a chi è nell'impresa. Chi nel frattempo ne è uscito non blocca il salvataggio della riga.
  IF NEW.assignee IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.assignee IS DISTINCT FROM OLD.assignee)
    AND NOT EXISTS (SELECT 1 FROM public.workspace_members m WHERE m.workspace_id = parent_workspace AND m.user_id = NEW.assignee) THEN
    NEW.assignee := NULL;
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS myllo_client_notes_parent ON public.client_notes;
CREATE TRIGGER myllo_client_notes_parent BEFORE INSERT OR UPDATE ON public.client_notes
  FOR EACH ROW EXECUTE FUNCTION public.myllo_client_notes_parent();
-- Ordine alfabetico dei trigger BEFORE: _parent, poi _revision, _touch, _workspace (guard sul ruolo).
DROP TRIGGER IF EXISTS myllo_client_notes_revision ON public.client_notes;
CREATE TRIGGER myllo_client_notes_revision BEFORE INSERT OR UPDATE ON public.client_notes
  FOR EACH ROW EXECUTE FUNCTION public.myllo_bump_revision();
DROP TRIGGER IF EXISTS myllo_client_notes_touch ON public.client_notes;
CREATE TRIGGER myllo_client_notes_touch BEFORE INSERT OR UPDATE ON public.client_notes
  FOR EACH ROW EXECUTE FUNCTION public.myllo_touch_updated_at();
DROP TRIGGER IF EXISTS myllo_client_notes_workspace ON public.client_notes;
CREATE TRIGGER myllo_client_notes_workspace BEFORE INSERT OR UPDATE ON public.client_notes
  FOR EACH ROW EXECUTE FUNCTION public.myllo_workspace_guard('member');

ALTER TABLE public.client_notes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS client_notes_select ON public.client_notes;
CREATE POLICY client_notes_select ON public.client_notes FOR SELECT TO authenticated
  USING (workspace_id = ANY ((SELECT public.myllo_my_workspaces('viewer'))::text[]));
DROP POLICY IF EXISTS client_notes_insert ON public.client_notes;
CREATE POLICY client_notes_insert ON public.client_notes FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.user_id()) AND workspace_id = ANY ((SELECT public.myllo_my_workspaces('member'))::text[]));
DROP POLICY IF EXISTS client_notes_update ON public.client_notes;
CREATE POLICY client_notes_update ON public.client_notes FOR UPDATE TO authenticated
  USING (workspace_id = ANY ((SELECT public.myllo_my_workspaces('member'))::text[]))
  WITH CHECK (workspace_id = ANY ((SELECT public.myllo_my_workspaces('member'))::text[]));
DROP POLICY IF EXISTS client_notes_delete ON public.client_notes;
CREATE POLICY client_notes_delete ON public.client_notes FOR DELETE TO authenticated
  USING (workspace_id = ANY ((SELECT public.myllo_my_workspaces('member'))::text[]));

-- Prima si revoca: i privilegi di default possono aver dato tutto sulle tabelle nuove.
REVOKE ALL ON public.client_notes FROM PUBLIC, authenticated, anonymous;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.client_notes TO authenticated;
REVOKE ALL ON FUNCTION public.myllo_client_notes_parent() FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anonymous') THEN
    REVOKE ALL ON FUNCTION public.myllo_client_notes_parent() FROM anonymous;
  END IF;
END $$;

INSERT INTO public.myllo_migrations (version, name) VALUES ('0017', 'client_notes') ON CONFLICT (version) DO NOTHING;

COMMIT;
