// Templates for «Nuovo preventivo › Da modello», «Salva come modello» and the «Modelli» list in
// «I miei prezzi» (#54). null = not available (no 0007, no session) or none saved yet.
import { useCallback, useContext, useEffect, useState } from 'react';
import type { QuoteTemplate } from '../../types';
import { SessionContext } from '../contexts/SessionContext';
import { loadTemplates, removeQuoteTemplate, stageQuoteTemplate, type Loaded } from '../services/outbox/catalogOps';
import { scheduleSync } from '../services/offline';
import { activeRole } from '../services/workspace';
import { renamedTemplate } from '../domain/templates';
import { logger } from '../services/logger';

export function useQuoteTemplates(enabled: boolean) {
  const session = useContext(SessionContext);
  const userId = session?.userId ?? null;
  const [state, setState] = useState<'ready' | 'unavailable' | 'unknown' | 'loading'>('loading');
  const [fresh, setFresh] = useState(true);
  const [templates, setTemplates] = useState<QuoteTemplate[]>([]);
  useEffect(() => {
    if (!enabled || !userId) return;
    let active = true;
    loadTemplates(userId).then((loaded: Loaded<QuoteTemplate>) => { if (active) { setState(loaded.state); setFresh(loaded.fresh); setTemplates(loaded.items); } },
      error => { logger.warn('templates.load_failed', { error }); if (active) setState('unknown'); });
    return () => { active = false; };
  }, [enabled, userId]);

  const sync = useCallback(() => { if (userId && navigator.onLine) scheduleSync(userId); }, [userId]);

  const save = useCallback(async (template: QuoteTemplate) => {
    if (!userId) throw new Error('Sessione non disponibile.');
    await stageQuoteTemplate(template, userId, { isNew: true });
    setTemplates(list => [...list, template]);
    sync();
  }, [userId, sync]);

  // Rename and delete: only the Titolare (the server refuses a delete from anyone else).
  const canManage = !!userId && activeRole(userId) === 'owner';

  const rename = useCallback(async (template: QuoteTemplate, name: string) => {
    if (!userId) throw new Error('Sessione non disponibile.');
    const next = renamedTemplate(template, name);
    await stageQuoteTemplate(next, userId, { isNew: false });
    setTemplates(list => list.map(item => item.id === next.id ? next : item));
    sync();
    return next;
  }, [userId, sync]);

  const remove = useCallback(async (template: QuoteTemplate) => {
    if (!userId) throw new Error('Sessione non disponibile.');
    await removeQuoteTemplate(template, userId);
    setTemplates(list => list.filter(item => item.id !== template.id));
    sync();
  }, [userId, sync]);

  return {
    available: state === 'ready',
    /** For the new quote dialog: null when there is nothing to show. */
    templates: state === 'ready' && templates.length ? templates : null,
    /** For the management list: every saved template, with the loading state. */
    all: templates,
    state,
    fresh,
    canManage,
    save,
    rename: canManage ? rename : undefined,
    remove: canManage ? remove : undefined,
  };
}
