-- P4-A revisione di sicurezza 0.0.4 (docs/SECURITY-REVIEW-004.md): controlli sul catalogo, validi anche
-- per le tabelle e funzioni che arriveranno dopo. Eseguito da neondb_owner in una transazione annullata.
-- scripts/verify-migrations.sh simula il caso peggiore dei privilegi di default del provider: ALL su
-- tabelle, sequenze e funzioni nuove di public per authenticated e anonymous. Qui si prova che ogni
-- migrazione si è ripresa ciò che un ruolo del Data API non deve avere.

-- Autoverifica: un controllo che non può fallire non prova niente. Una sonda con tutti i difetti cercati.
CREATE TABLE public.p4a_probe (id int);
GRANT TRUNCATE ON public.p4a_probe TO authenticated;
CREATE FUNCTION public.p4a_probe_fn() RETURNS int LANGUAGE plpgsql SECURITY DEFINER AS $f$
BEGIN
  EXECUTE 'SELECT 1';
  RETURN (SELECT count(*) FROM p4a_probe);
END $f$;
DO $$
DECLARE f regprocedure := 'public.p4a_probe_fn()'::regprocedure;
BEGIN
  ASSERT has_table_privilege('authenticated', 'public.p4a_probe', 'TRUNCATE, REFERENCES, TRIGGER'), 'sonda TRUNCATE';
  ASSERT NOT EXISTS (SELECT 1 FROM pg_proc p, unnest(coalesce(p.proconfig, '{}')) c WHERE p.oid = f AND c LIKE 'search_path=pg_catalog%'), 'sonda search_path';
  ASSERT (SELECT prosrc ~* '\mEXECUTE\s' FROM pg_proc WHERE oid = f), 'sonda EXECUTE';
  ASSERT (SELECT prosrc ~* ('(^|[^.\w])(from|join|update|into|table)\s+' || 'p4a_probe' || '(\M|$)') FROM pg_proc WHERE oid = f), 'sonda non qualificata';
  ASSERT NOT (SELECT 'SELECT count(*) FROM public.p4a_probe' ~* ('(^|[^.\w])(from|join|update|into|table)\s+' || 'p4a_probe' || '(\M|$)')), 'falso positivo su public.';
END $$;
DROP FUNCTION public.p4a_probe_fn();
DROP TABLE public.p4a_probe;

DO $$
DECLARE
  r record;
  bad text := '';
  -- Tabelle in cui authenticated può scrivere direttamente (RLS + trigger decidono le righe).
  writable text[] := ARRAY['clients', 'quotes', 'company_settings', 'quote_deliveries', 'attachments',
                           'catalog_items', 'quote_templates', 'work_sites', 'client_notes'];
BEGIN
  -- S-02: TRUNCATE ignora la RLS (svuota le tabelle di tutte le imprese); REFERENCES e TRIGGER non servono
  -- a nessun ruolo applicativo. Nessun ruolo diverso dal proprietario li possiede, PUBLIC compreso.
  FOR r IN
    SELECT c.oid::regclass AS t, g.rolname
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     CROSS JOIN (VALUES ('authenticated'), ('anonymous'), ('myllo_public'), ('myllo_maintenance'), ('myllo_webhook')) AS g(rolname)
     WHERE n.nspname IN ('public', 'myllo_public_api') AND c.relkind IN ('r', 'p', 'v', 'm')
       AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = g.rolname)
       AND has_table_privilege(g.rolname, c.oid, 'TRUNCATE, REFERENCES, TRIGGER')
  LOOP
    bad := bad || format('%s:%s ', r.rolname, r.t);
  END LOOP;
  FOR r IN
    SELECT c.oid::regclass AS t
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace, aclexplode(c.relacl) a
     WHERE n.nspname IN ('public', 'myllo_public_api') AND c.relkind IN ('r', 'p', 'v', 'm') AND a.grantee = 0
  LOOP
    bad := bad || format('PUBLIC:%s ', r.t);
  END LOOP;
  ASSERT bad = '', 'privilegi pericolosi su tabelle (TRUNCATE ignora la RLS): ' || bad;

  -- Il ruolo anonimo del Data API non si può spegnere (SPIKE §4.2): oltre a perdere USAGE su public non deve
  -- avere nessun privilegio di tabella, così un futuro GRANT USAGE sbagliato non apre i dati.
  ASSERT NOT has_schema_privilege('anonymous', 'public', 'USAGE'), 'anonymous usa public';
  FOR r IN
    SELECT c.oid::regclass AS t FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname IN ('public', 'myllo_public_api') AND c.relkind IN ('r', 'p', 'v', 'm')
       AND has_table_privilege('anonymous', c.oid, 'SELECT, INSERT, UPDATE, DELETE')
  LOOP
    bad := bad || r.t || ' ';
  END LOOP;
  ASSERT bad = '', 'anonymous ha privilegi di tabella: ' || bad;

  -- R-09: le tabelle scritte solo da RPC non hanno grant di scrittura per authenticated (anche le future:
  -- una tabella nuova fuori dall'elenco «writable» deve passare da una RPC o essere aggiunta qui di proposito).
  FOR r IN
    SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relname = ANY (writable)
       AND (has_table_privilege('authenticated', c.oid, 'INSERT, UPDATE, DELETE')
            OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
                         AND has_column_privilege('authenticated', c.oid, a.attnum, 'INSERT, UPDATE')))
  LOOP
    bad := bad || r.relname || ' ';
  END LOOP;
  ASSERT bad = '', 'scrittura diretta su tabelle riservate alle RPC: ' || bad;
  -- Invii: solo INSERT; gli esiti li scrive il webhook.
  ASSERT NOT has_table_privilege('authenticated', 'public.quote_deliveries', 'UPDATE, DELETE'), 'quote_deliveries modificabile';
  -- Allegati: colonne del server mai scrivibili (R-14), nessun DELETE.
  ASSERT NOT has_table_privilege('authenticated', 'public.attachments', 'DELETE'), 'DELETE allegati';
  FOR r IN SELECT unnest(ARRAY['object_key', 'status', 'pinned', 'created_by', 'created_at', 'ready_at', 'workspace_id']) AS col LOOP
    IF has_column_privilege('authenticated', 'public.attachments', r.col, 'UPDATE') THEN
      bad := bad || r.col || ' ';
    END IF;
  END LOOP;
  FOR r IN SELECT unnest(ARRAY['object_key', 'status', 'pinned', 'created_by', 'created_at', 'ready_at', 'deleted_at']) AS col LOOP
    IF has_column_privilege('authenticated', 'public.attachments', r.col, 'INSERT') THEN
      bad := bad || 'insert:' || r.col || ' ';
    END IF;
  END LOOP;
  ASSERT bad = '', 'colonne del server scrivibili negli allegati: ' || bad;
  -- Segreti mai leggibili dal Data API.
  ASSERT NOT has_column_privilege('authenticated', 'public.workspace_invites', 'token_sha256', 'SELECT'), 'hash invito';
  ASSERT NOT has_column_privilege('authenticated', 'public.quote_shares', 'token_hash', 'SELECT'), 'hash link';
  ASSERT NOT has_column_privilege('authenticated', 'public.quote_responses', 'ip_hmac', 'SELECT'), 'HMAC IP';

  -- R-15: SECURITY DEFINER con search_path fisso che inizia da pg_catalog, proprietario non superuser,
  -- nessun SQL dinamico (EXECUTE) nel corpo.
  FOR r IN
    SELECT p.oid::regprocedure AS f, p.proconfig, p.prosrc, o.rolsuper
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace JOIN pg_roles o ON o.oid = p.proowner
     WHERE p.prosecdef AND n.nspname IN ('public', 'myllo_public_api')
  LOOP
    IF r.rolsuper THEN bad := bad || 'superuser:' || r.f || ' '; END IF;
    IF NOT EXISTS (SELECT 1 FROM unnest(coalesce(r.proconfig, '{}')) c WHERE c LIKE 'search_path=pg_catalog%') THEN
      bad := bad || 'search_path:' || r.f || ' ';
    END IF;
    IF r.prosrc ~* '\mEXECUTE\s' THEN bad := bad || 'dynamic:' || r.f || ' '; END IF;
  END LOOP;
  ASSERT bad = '', 'funzioni SECURITY DEFINER non conformi: ' || bad;

  -- Sostituzione con pg_temp: con search_path = pg_catalog, public lo schema temporaneo del chiamante è
  -- comunque cercato PER PRIMO per le tabelle. Ogni riferimento a una tabella nostra in una funzione
  -- SECURITY DEFINER deve quindi essere qualificato (public.<tabella>), altrimenti chi può creare tabelle
  -- temporanee (TEMP è concesso a PUBLIC) sostituisce, per esempio, workspace_members.
  FOR r IN
    SELECT p.oid::regprocedure AS f, t.relname
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      JOIN pg_class t ON t.relnamespace = 'public'::regnamespace AND t.relkind IN ('r', 'p')
     WHERE p.prosecdef AND n.nspname IN ('public', 'myllo_public_api')
       AND p.prosrc ~* ('(^|[^.\w])(from|join|update|into|table)\s+' || t.relname || '(\M|$)')
  LOOP
    bad := bad || format('%s→%s ', r.f, r.relname);
  END LOOP;
  ASSERT bad = '', 'tabelle non qualificate in funzioni SECURITY DEFINER: ' || bad;

  -- Area cliente: myllo_public esegue solo le tre funzioni pubbliche e nient'altro; nessun ruolo del
  -- Data API esegue qualcosa nello schema myllo_public_api.
  FOR r IN
    SELECT p.oid::regprocedure AS f, p.proname, n.nspname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname IN ('public', 'myllo_public_api')
  LOOP
    IF r.nspname = 'myllo_public_api' AND (has_function_privilege('authenticated', r.f, 'EXECUTE')
       OR has_function_privilege('anonymous', r.f, 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p2, aclexplode(coalesce(p2.proacl, acldefault('f', p2.proowner))) a
                   WHERE p2.oid = r.f AND a.grantee = 0 AND a.privilege_type = 'EXECUTE')) THEN
      bad := bad || 'esposta:' || r.f || ' ';
    END IF;
    IF has_function_privilege('myllo_public', r.f, 'EXECUTE') AND NOT (r.nspname = 'myllo_public_api'
       AND r.proname IN ('get_quote', 'mark_opened', 'respond')) THEN
      -- Le funzioni SQL pure di public restano eseguibili da PUBLIC ma myllo_public non ha USAGE su public.
      IF r.nspname <> 'public' OR has_schema_privilege('myllo_public', 'public', 'USAGE') THEN
        bad := bad || 'myllo_public:' || r.f || ' ';
      END IF;
    END IF;
  END LOOP;
  ASSERT bad = '', 'privilegi delle funzioni pubbliche: ' || bad;
  ASSERT NOT has_schema_privilege('authenticated', 'myllo_public_api', 'USAGE'), 'authenticated usa myllo_public_api';
  ASSERT NOT has_schema_privilege('myllo_public', 'public', 'USAGE'), 'myllo_public usa public';
  ASSERT NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                      WHERE n.nspname IN ('public', 'myllo_public_api') AND c.relkind IN ('r', 'p', 'v', 'm')
                        AND has_table_privilege('myllo_public', c.oid, 'SELECT, INSERT, UPDATE, DELETE')),
    'myllo_public ha privilegi di tabella';
  -- Le funzioni della manutenzione e del webhook non sono raggiungibili dal Data API.
  ASSERT NOT has_function_privilege('authenticated', 'public.myllo_attachment_ready(uuid,bigint,text)', 'EXECUTE'), 'attachment_ready';
  ASSERT NOT has_function_privilege('authenticated', 'public.myllo_apply_delivery_event(text,text,text,text,timestamptz)', 'EXECUTE'), 'webhook';
  ASSERT NOT has_function_privilege('authenticated', 'public.myllo_public_maintenance()', 'EXECUTE'), 'manutenzione';
  ASSERT NOT has_function_privilege('authenticated', 'public.myllo_apply_transition(text,text,text,uuid,text,uuid)', 'EXECUTE'),
    'transizione con attore arbitrario';
END $$;
