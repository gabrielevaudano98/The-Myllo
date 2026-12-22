// Templates for «Nuovo preventivo › Da modello» and «Salva come modello» (#54). null = not
// available (no 0007, no session) or none saved yet: nothing new is shown.
import { useCallback, useContext, useEffect, useState } from 'react';
import type { QuoteTemplate } from '../../types';
import { SessionContext } from '../contexts/SessionContext';
import { loadTemplates, stageQuoteTemplate } from '../services/outbox/catalogOps';
import { scheduleSync } from '../services/offline';
import { logger } from '../services/logger';

export function useQuoteTemplates(enabled: boolean) {
  const session = useContext(SessionContext);
  const userId = session?.userId ?? null;
  const [state, setState] = useState<'ready' | 'unavailable' | 'unknown'>('unknown');
  const [templates, setTemplates] = useState<QuoteTemplate[]>([]);
  useEffect(() => {
    if (!enabled || !userId) return;
    let active = true;
    loadTemplates(userId).then(loaded => { if (active) { setState(loaded.state); setTemplates(loaded.items); } },
      error => logger.warn('templates.load_failed', { error }));
    return () => { active = false; };
  }, [enabled, userId]);

  const save = useCallback(async (template: QuoteTemplate) => {
    if (!userId) throw new Error('Sessione non disponibile.');
    await stageQuoteTemplate(template, userId, { isNew: true });
    setTemplates(list => [...list, template]);
    if (navigator.onLine) scheduleSync(userId);
  }, [userId]);

  return { available: state === 'ready', templates: state === 'ready' && templates.length ? templates : null, save };
}
