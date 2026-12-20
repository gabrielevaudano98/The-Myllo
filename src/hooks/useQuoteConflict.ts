import { useSyncExternalStore } from 'react';

// Quotes whose last save was refused because the stored copy changed after
// the editor loaded it (#30): another tab of the same account saved, deleted
// or refreshed it. useClientData reports conflicts and refuses further saves
// of that quote until the user decides; the editor shows the choice.
// In-memory only: no document data, cleared when the workspace changes owner.

export interface QuoteConflict {
  quoteId: string;
  /** Revision of the copy now stored on the device (null if it was deleted). */
  current: string | null;
  deleted: boolean;
  /** The user chose to overwrite with the version in the editor. */
  overwrite?: boolean;
}

const conflicts = new Map<string, QuoteConflict>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(listener => listener());

export function reportQuoteConflict(conflict: QuoteConflict) {
  conflicts.set(conflict.quoteId, { ...conflict, overwrite: false });
  emit();
}

export function getQuoteConflict(quoteId: string): QuoteConflict | undefined {
  return conflicts.get(quoteId);
}

/** Explicit user choice: the next save replaces the copy that changed elsewhere. */
export function acceptQuoteOverwrite(quoteId: string) {
  const conflict = conflicts.get(quoteId);
  if (!conflict || conflict.deleted) return;
  conflicts.set(quoteId, { ...conflict, overwrite: true });
  emit();
}

export function clearQuoteConflict(quoteId?: string) {
  if (quoteId === undefined ? !conflicts.size : !conflicts.delete(quoteId)) return;
  if (quoteId === undefined) conflicts.clear();
  emit();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export function useQuoteConflict(quoteId: string): QuoteConflict | undefined {
  return useSyncExternalStore(subscribe, () => conflicts.get(quoteId), () => undefined);
}
