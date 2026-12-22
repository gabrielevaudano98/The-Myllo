-- DISTRUTTIVO: elimina la coda dei file ancora da cancellare dallo storage (resterebbero orfani) e le
-- righe 'workspace_deleted' del registro. Le imprese già eliminate non tornano.
-- Reverts 0012_export_delete.sql.
BEGIN;

DROP FUNCTION IF EXISTS public.myllo_delete_workspace(text, text);
DROP FUNCTION IF EXISTS public.myllo_attachment_purge_claim(integer);
DROP FUNCTION IF EXISTS public.myllo_attachment_purge_done(jsonb, jsonb);
DROP TABLE IF EXISTS public.attachment_purge_queue;

DO $$
BEGIN
  IF to_regclass('public.workspace_audit') IS NOT NULL THEN
    DELETE FROM public.workspace_audit WHERE action = 'workspace_deleted';
    ALTER TABLE public.workspace_audit DROP CONSTRAINT IF EXISTS workspace_audit_action_check;
    ALTER TABLE public.workspace_audit ADD CONSTRAINT workspace_audit_action_check CHECK (action IN (
      'workspace_created', 'workspace_renamed', 'invite_created', 'invite_revoked', 'invite_accepted',
      'member_removed', 'member_left', 'role_changed', 'export'));
  END IF;
  IF to_regclass('public.myllo_migrations') IS NOT NULL THEN
    DELETE FROM public.myllo_migrations WHERE version = '0012';
  END IF;
END $$;

COMMIT;
