import type { WorkItem } from '../../types';

export type UnitChangeDecision =
  | { action: 'apply'; item: WorkItem }
  | { action: 'confirm'; item: WorkItem; from: number; to: number };

export const NEGATIVE_QTY_MESSAGE = 'La quantità non può essere negativa.';

export const qtyError = (item: Pick<WorkItem, 'qty'>): string | undefined =>
  typeof item.qty === 'number' && item.qty < 0 ? NEGATIVE_QTY_MESSAGE : undefined;

/**
 * Decide how to apply a patch. Switching to "per m²" copies the external area into the
 * quantity: when that would change the current quantity the caller must ask first.
 * Negative quantities are never rewritten; see qtyError.
 */
export const decideItemUpdate = (item: WorkItem, patch: Partial<WorkItem>, area: number): UnitChangeDecision => {
  const next = { ...item, ...patch };
  const switchingToArea = patch.billing === 'per_sqm' && item.billing !== 'per_sqm';
  if (switchingToArea) {
    const current = item.qty ?? 1;
    if (current !== area) return { action: 'confirm', item: { ...next, qty: area }, from: current, to: area };
    return { action: 'apply', item: { ...next, qty: area } };
  }
  return { action: 'apply', item: next };
};
