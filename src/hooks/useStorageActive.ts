// Whether the private photo storage is active (#61). Until it has answered once on this account the
// screens stay exactly as before; the answer is remembered so that offline they do not change shape.
import { useContext, useEffect, useState } from 'react';
import { SessionContext } from '../contexts/SessionContext';
import { getPreference, setPreference } from '../services/preferences';
import { storageConfigured } from '../services/attachments/migrator';

export const storageKey = (userId: string) => `myllo:storage:${userId}`;

/** `linked`: some photo is already on the storage, so its controls must stay. */
export function useStorageActive(linked: boolean): { active: boolean; userId: string | null } {
  const userId = useContext(SessionContext)?.userId ?? null;
  const [configured, setConfigured] = useState(() => !!userId && getPreference(storageKey(userId)) === 'ready');
  useEffect(() => {
    if (!userId) return;
    setConfigured(getPreference(storageKey(userId)) === 'ready');
    if (navigator.onLine === false) return;
    let alive = true;
    void storageConfigured(userId).then(value => {
      if (value === null) return;
      setPreference(storageKey(userId), value ? 'ready' : 'off');
      if (alive) setConfigured(value);
    }, () => {});
    return () => { alive = false; };
  }, [userId]);
  return { active: !!userId && (configured || linked), userId };
}
