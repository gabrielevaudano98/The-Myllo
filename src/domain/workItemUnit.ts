import type { WorkItem } from '../../types';

export type UnitChangeDecision =
  | { action: 'apply'; item: WorkItem }
  | { action: 'confirm'; item: WorkItem; from: number; to: number };

export const NEGATIVE_QTY_MESSAGE = 'La quantità non può essere negativa.';

export const qtyError = (item: Pick<WorkItem, 'qty'>): string | undefined =>
  typeof item.qty === 'number' && item.qty < 0 ? NEGATIVE_QTY_MESSAGE : undefined;

export type Billing = WorkItem['billing'];

/** Short unit shown next to quantities: m², pz, h, m (linear metres, #59), cad. (each, #59). */
export const UNIT_SHORT: Record<Billing, string> = { per_sqm: 'm²', fixed: 'pz', per_hour: 'h', per_m: 'm', per_piece: 'cad.' };
/** Unit in words, for sentences and accessible names. */
export const UNIT_WORDS: Record<Billing, string> = { per_sqm: 'metri quadrati', fixed: 'pezzi', per_hour: 'ore', per_m: 'metri lineari', per_piece: 'pezzi (cadauno)' };

/** Every billing unit the pricing domain accepts (#59 adds `per_m` and `per_piece`). */
export const BILLINGS: readonly Billing[] = ['per_sqm', 'per_m', 'per_piece', 'fixed', 'per_hour'];

/**
 * Quantity proposed when a row changes unit. Area-based rows take the linked area when
 * there is one; leaving m² starts from 1 (80 m² are not 80 pieces or 80 hours);
 * pieces ↔ hours keep the typed number for the user to confirm.
 */
export function suggestedQty(item: Pick<WorkItem, 'billing' | 'qty'>, to: Billing, area?: number): number {
  const current = item.qty ?? 1;
  if (to === 'per_sqm') return area !== undefined && area > 0 ? area : current;
  // Leaving m² starts from 1: 80 m² are not 80 linear metres, pieces or hours.
  if (item.billing === 'per_sqm') return 1;
  return current;
}

/**
 * A row with nothing at stake yet: no price and the quantity it was created with
 * (1, or the linked area for a per-m² row). Its unit changes apply without asking.
 */
const untouched = (item: WorkItem, area?: number) => {
  const qty = item.qty ?? 1;
  return !(item.price > 0) && (qty === 1 || (item.billing === 'per_sqm' && area !== undefined && area > 0 && qty === area));
};

/**
 * Decide how to apply a patch (#43). A unit change that would change the quantity of a row
 * the user has already filled asks first, with the proposed quantity, so the price is never
 * applied to a quantity the user has not seen. Other patches apply as typed; negative
 * quantities are never rewritten (see qtyError).
 */
export const decideItemUpdate = (item: WorkItem, patch: Partial<WorkItem>, area?: number): UnitChangeDecision => {
  const next = { ...item, ...patch };
  if (patch.billing && patch.billing !== item.billing && patch.qty === undefined) {
    const current = item.qty ?? 1;
    const to = suggestedQty(item, patch.billing, area);
    const proposed = { ...next, qty: to };
    if (current !== to && !untouched(item, area)) return { action: 'confirm', item: proposed, from: current, to };
    return { action: 'apply', item: proposed };
  }
  return { action: 'apply', item: next };
};

/**
 * Rows that follow the external area when it changes: per-m² rows whose quantity still equals
 * the previous area. A per-m² row with a different, typed quantity (e.g. one façade only) keeps it.
 */
export function relinkAreaItems(items: readonly WorkItem[], previousArea: number | undefined, nextArea: number): WorkItem[] {
  const hadArea = previousArea !== undefined && Number.isFinite(previousArea) && previousArea > 0;
  const follows = (item: WorkItem) => item.billing === 'per_sqm' && (hadArea
    ? item.qty === previousArea
    // No area yet: rows still on the default quantity (added before the area was typed) follow it.
    : item.qty === undefined || item.qty === 0 || item.qty === 1);
  return items.map(item => follows(item) ? { ...item, qty: nextArea } : item);
}

/** Whether a per-m² row is following the external area. */
export const isLinkedToArea = (item: Pick<WorkItem, 'billing' | 'qty'>, area: number | undefined) =>
  item.billing === 'per_sqm' && area !== undefined && area > 0 && (item.qty ?? 0) === area;
