import { useCallback, useEffect, useRef, useState } from 'react';
import type { Quote } from '../../types';
import { isQuoteShell } from '../domain/quoteIndex';

/** Outcome of reading the full document of a quote known only from the index (#58a). */
export type QuoteDetailOutcome = 'ready' | 'offline' | 'missing' | 'unreadable' | 'error';
export type QuoteDetailState = 'idle' | 'loading' | QuoteDetailOutcome;

export type LoadQuoteDetail = (clientId: string, quoteId: string) => Promise<QuoteDetailOutcome>;

/** Message for each state that is not a ready document; null when there is nothing to say. */
export function quoteDetailMessage(state: QuoteDetailState): string | null {
  switch (state) {
    case 'loading': return 'Apertura del preventivo…';
    case 'offline': return 'Questo preventivo non è salvato sul dispositivo. Collegati a internet per aprirlo.';
    case 'missing': return 'Questo preventivo non c’è più: è stato eliminato o spostato negli Eliminati.';
    case 'error': return 'Non è stato possibile aprire il preventivo. Controlla la connessione e riprova.';
    default: return null;
  }
}

/**
 * The editor needs the whole document. A shell (list row) is read on opening; the editor is shown
 * only once `state` is `ready`, so it can never start from (and save) a shell. An offline device
 * retries by itself when the connection comes back.
 */
export function useQuoteDetail(clientId: string | null | undefined, quote: Quote | null | undefined, load: LoadQuoteDetail) {
  const shell = !!quote && isQuoteShell(quote);
  const quoteId = quote?.id ?? null;
  const [outcome, setOutcome] = useState<{ id: string; state: QuoteDetailState } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    if (!shell || !quoteId || !clientId) return;
    let active = true;
    setOutcome({ id: quoteId, state: 'loading' });
    loadRef.current(clientId, quoteId)
      .catch((): QuoteDetailOutcome => 'error')
      .then(result => { if (active) setOutcome({ id: quoteId, state: result }); });
    return () => { active = false; };
  }, [shell, quoteId, clientId, attempt]);

  const retry = useCallback(() => setAttempt(n => n + 1), []);
  const current = outcome?.id === quoteId ? outcome.state : 'loading';
  useEffect(() => {
    if (!shell || current !== 'offline') return;
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [shell, current, retry]);

  const state: QuoteDetailState = !quote ? 'idle' : !shell ? 'ready' : current === 'ready' ? 'loading' : current;
  return { state, message: quoteDetailMessage(state), retry };
}
