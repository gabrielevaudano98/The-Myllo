import type { Quote } from '../../types.ts';
import type { ModuleDraft } from './moduleEditor.ts';
import { quoteRevision } from './quoteRevision.ts';

/** What an open quote editor would lose when the session ends (#4). */
export interface QuoteRecovery {
  /** Full quote with edits not yet accepted by the local archive. */
  quote?: Quote;
  /** Revisions the archive may hold if nobody else changed it: the acknowledged copy and the write in flight. */
  bases?: string[];
  /** Module open and not confirmed. */
  module?: ModuleDraft;
  /** Discount text that is not a number yet. */
  discountText?: string;
}

/**
 * How to give a recovered quote back: `stored` when the archive already has it, `apply` when the
 * archive still holds the copy it was derived from, `conflict` when it changed meanwhile (the
 * user chooses, nothing is overwritten).
 */
export function recoveryVerdict(recovery: QuoteRecovery, stored: Quote): 'none' | 'stored' | 'apply' | 'conflict' {
  if (!recovery.quote || recovery.quote.id !== stored.id) return 'none';
  const current = quoteRevision(stored);
  if (current === quoteRevision(recovery.quote)) return 'stored';
  return current && recovery.bases?.includes(current) ? 'apply' : 'conflict';
}
