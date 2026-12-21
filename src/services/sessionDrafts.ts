// Work still open in a screen when the session ends (#4): edits not yet accepted by the local
// archive, an unconfirmed module, a half-written customer. Kept in IndexedDB per account (never
// localStorage) and given back only to the same account. Drafts are not quotes: lists, totals
// and PDFs never read them.
import { idbStorage, type KeyedStorage } from './roomDrafts.ts';

export type SessionDraftKind = 'quote' | 'client';
export interface SessionDraft<T = unknown> { key: string; userId: string; savedAt: number; value: T }

const storage = idbStorage as unknown as KeyedStorage<SessionDraft>;
// Four parts: cannot collide with a room draft key (three parts) in the shared store.
export const sessionDraftKey = (userId: string, kind: SessionDraftKind, id: string) => JSON.stringify([userId, 'session', kind, id]);

export async function loadSessionDraft<T>(userId: string, kind: SessionDraftKind, id: string, store = storage): Promise<T | null> {
  const key = sessionDraftKey(userId, kind, id);
  const draft = await store.get(key);
  // Defensive: never surface a record that does not belong to this account.
  return draft && draft.userId === userId && draft.key === key ? draft.value as T : null;
}

export const saveSessionDraft = (userId: string, kind: SessionDraftKind, id: string, value: unknown, store = storage): Promise<void> =>
  store.put({ key: sessionDraftKey(userId, kind, id), userId, savedAt: Date.now(), value });

export const discardSessionDraft = (userId: string, kind: SessionDraftKind, id: string, store = storage): Promise<void> =>
  store.delete(sessionDraftKey(userId, kind, id));
