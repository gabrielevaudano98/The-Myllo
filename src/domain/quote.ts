import { QuoteType, SurfaceType, type CalculatedRoom, type ExtraItem, type Quote, type WorkItem, type WorkKind } from '../../types.ts';
import { formatMoney } from './format.ts';
import { getExtraAppliedArea } from '../utils/roomMeasures.ts';
import { computePricing, firstPricingError, type PricingBreakdown, type PricingInput } from './pricing.ts';

/**
 * Money policy (#28), the single source for every screen, list, PDF and email:
 * - Amounts are integer euro cents. A line amount is `price × quantity` rounded ONCE, half away
 *   from zero, to the cent (`cents`); subtotals, discount and total only add/subtract integers.
 * - Quantities (m², hours, pieces) are never rounded here: 1,25 h × 40 €/h = 50,00 €.
 *   A missing quantity defaults to 1, an explicit 0 stays 0; non-finite values count as 0.
 * - Non-finite or oversized inputs yield 0 cents instead of NaN; negative discounts are rejected
 *   by `discountError`; screens show euros only through `money`/`fromCents`.
 * - Stored historical totals are never rewritten on read.
 * - Optional rows (#59, `optional: true`) are priced like any row but never enter a subtotal:
 *   they are summed apart (`optionalCents`). VAT, discount %, «arrotonda a», deposit and balance
 *   are computed once by src/domain/pricing.ts on these integer subtotals.
 */
export const cents = (amount: number) => {
  const scaled = Math.abs(amount) * 100;
  if (!Number.isFinite(scaled) || scaled > Number.MAX_SAFE_INTEGER) return 0;
  return Math.sign(amount) * Math.round(scaled + scaled * Number.EPSILON);
};

/** Euros of an integer cent amount. */
export const fromCents = (amountCents: number) => amountCents / 100;

/** Cent-safe sum of euro amounts (non-finite values count as 0). */
export const sumMoney = (amounts: readonly number[]) => fromCents(amounts.reduce((sum, amount) => sum + cents(amount), 0));

export const quoteDiscount = (discount: number | undefined) =>
  Number.isFinite(discount) ? Math.max(0, discount ?? 0) : 0;

const quantity = (value: number | undefined) => {
  const resolved = value ?? 1;
  return Number.isFinite(resolved) ? Math.max(0, resolved) : 0;
};

type RoomPricing = Pick<CalculatedRoom,
  'surfaceType' | 'priceMode' | 'paintCostPerSqm' | 'ceilingPaintCost' |
  'areaWalls' | 'areaCeiling' | 'totalArea' | 'extras'> & { roomTotalCost?: number };

function line(unitPrice: number, units: number, billing: ExtraItem['type'], optional?: boolean) {
  const price = Number.isFinite(unitPrice) ? unitPrice : 0;
  const qty = Number.isFinite(units) ? units : 0;
  return { price, qty, billing, amountCents: cents(price * qty), ...(optional === true ? { optional: true as const } : {}) };
}

export function workLine(item: WorkItem) {
  return line(item.price ?? 0, quantity(item.qty), item.billing, item.optional);
}

/** An optional row (#59) is listed but left out of every total. Only an explicit `true` counts. */
export const isOptionalRow = (row: { optional?: unknown }) => row.optional === true;

function extraQuantity(room: RoomPricing, extra: ExtraItem) {
  if (extra.type !== 'per_sqm') return quantity(extra.quantity);
  return getExtraAppliedArea(extra, room.areaWalls, room.areaCeiling);
}

/** Display name of the painting row when a document has none; also the legacy painting marker. */
export const PAINTING_NAME = 'Tinteggiatura';
const WORK_KINDS: readonly string[] = ['painting', 'custom'];

/**
 * Work code of an extra. A stored code always wins; records saved before #79 have none and are
 * resolved on read only when unambiguous: the exact legacy name "Tinteggiatura" is painting,
 * anything else is a custom work. Never rewrites the stored record.
 */
export function extraKind(extra: Pick<ExtraItem, 'name'> & { kind?: unknown }): WorkKind {
  if (typeof extra.kind === 'string' && WORK_KINDS.includes(extra.kind)) return extra.kind as WorkKind;
  return extra.name === PAINTING_NAME ? 'painting' : 'custom';
}

export const isPaintingExtra = (extra: Pick<ExtraItem, 'name'> & { kind?: unknown }) => extraKind(extra) === 'painting';

/** Index of the extra priced as the room painting: the first one whose work code is painting. */
export const paintingIndex = (extras: readonly ExtraItem[] = []) => extras.findIndex(isPaintingExtra);

/**
 * Extras with their work code written, for saving. Amounts are unchanged: the extra that is priced
 * as the painting keeps `painting`, every other extra (including a second legacy "Tinteggiatura",
 * already priced as a normal extra) is stored as `custom`, so later renames or reorders cannot
 * move the painting role. Returns the same array when nothing changes.
 */
export function withWorkKinds(extras: readonly ExtraItem[] = []): ExtraItem[] {
  const paint = paintingIndex(extras);
  let changed = false;
  const next = extras.map((extra, index) => {
    const kind: WorkKind = index === paint ? 'painting' : 'custom';
    if (extra.kind === kind) return extra;
    changed = true;
    return { ...extra, kind };
  });
  return changed ? next : (extras as ExtraItem[]);
}

export function roomLines(room: RoomPricing) {
  const extras = room.extras ?? [];
  const paintIndex = paintingIndex(extras);
  const paint = extras[paintIndex];
  const extraLines = extras
    .filter((_, index) => index !== paintIndex)
    .map(extra => ({ ...line(extra.price ?? 0, extraQuantity(room, extra), extra.type, extra.optional), name: extra.name }));
  const paintLines: (ReturnType<typeof line> & { surface?: 'walls' | 'ceiling' })[] = [];
  if (paint?.type === 'per_sqm') {
    const wallPrice = Number.isFinite(room.paintCostPerSqm) ? room.paintCostPerSqm : paint.price ?? 0;
    if (room.priceMode === 'split' && room.surfaceType === SurfaceType.ALL) {
      const ceilingPrice = room.ceilingPaintCost !== undefined && Number.isFinite(room.ceilingPaintCost)
        ? room.ceilingPaintCost : wallPrice;
      if (room.areaWalls > 0) paintLines.push({ ...line(wallPrice, room.areaWalls, paint.type), surface: 'walls' });
      if (room.areaCeiling > 0) paintLines.push({ ...line(ceilingPrice, room.areaCeiling, paint.type), surface: 'ceiling' });
    } else {
      paintLines.push(line(wallPrice, room.totalArea, paint.type));
    }
  } else if (paint) {
    paintLines.push(line(paint.price ?? 0, quantity(paint.quantity), paint.type));
  }
  return { paintLines, extraLines };
}

export function roomTotals(room: RoomPricing) {
  const { paintLines, extraLines } = roomLines(room);
  const baseCents = paintLines.reduce((sum, item) => sum + item.amountCents, 0);
  const extrasCents = extraLines.reduce((sum, item) => sum + (isOptionalRow(item) ? 0 : item.amountCents), 0);
  const legacyCents = paintLines.length + extraLines.length === 0 ? cents(room.roomTotalCost ?? 0) : 0;
  return { baseCents, extrasCents, legacyCents, totalCents: baseCents + extrasCents + legacyCents };
}

/** Σ optional extras of a room (#59), in cents: listed apart, never in the room total. */
export const roomOptionalCents = (room: RoomPricing) =>
  roomLines(room).extraLines.reduce((sum, item) => sum + (isOptionalRow(item) ? item.amountCents : 0), 0);

/** Σ non-optional rows and Σ optional rows of the list the quote type prices, in cents. */
export function quoteLineSums(q: Pick<Quote, 'type' | 'rooms' | 'workItems'>) {
  if (q.type === QuoteType.INTERNI) {
    return (q.rooms ?? []).reduce((sum, room) => ({
      subtotalCents: sum.subtotalCents + roomTotals(room).totalCents,
      optionalCents: sum.optionalCents + roomOptionalCents(room),
    }), { subtotalCents: 0, optionalCents: 0 });
  }
  return (q.workItems ?? []).reduce((sum, item) => {
    const amount = workLine(item).amountCents;
    return isOptionalRow(item)
      ? { ...sum, optionalCents: sum.optionalCents + amount }
      : { ...sum, subtotalCents: sum.subtotalCents + amount };
  }, { subtotalCents: 0, optionalCents: 0 });
}

const subtotalCents = (q: Quote) => quoteLineSums(q).subtotalCents;

/** Input of the shared pricing computation for a quote. */
export function pricingInput(q: Quote): PricingInput {
  const { subtotalCents: subtotal, optionalCents } = quoteLineSums(q);
  return { subtotalCents: subtotal, optionalCents, legacyDiscount: quoteDiscount(q.discount), pricing: q.pricing, date: q.date };
}

/** Full breakdown (imponibile, IVA, totale, acconto, saldo, validità) of a quote, in cents. */
export const quotePricing = (q: Quote): PricingBreakdown => computePricing(pricingInput(q));

function discountValidation(discount: number | undefined, amount: number): string | null {
  const raw = discount === undefined ? 0 : discount;
  if (!Number.isFinite(raw) || raw * 100 > Number.MAX_SAFE_INTEGER || !Number.isSafeInteger(cents(raw))) {
    return 'Inserisci uno sconto valido in euro.';
  }
  if (raw < 0) return 'Lo sconto non può essere negativo.';
  if (!Number.isSafeInteger(amount) || amount < 0) return 'Controlla il subtotale prima di applicare lo sconto.';
  if (cents(raw) > amount) return `Lo sconto non può superare il subtotale (${money(amount / 100)}).`;
  return null;
}

/**
 * Validate the entered value; a bounded preview never grants export permission. With `pricing`
 * (#59) the whole pricing (discount, «arrotonda a», VAT, deposit, validity) is validated instead.
 */
export const discountError = (q: Quote) => q.pricing
  ? firstPricingError(pricingInput(q))
  : discountValidation(q.discount, subtotalCents(q));

/**
 * Totals in euros for screens. `totalCost` is the document total: the net total for 0.0.3 documents
 * and «IVA esclusa», the VAT-inclusive total when a rate applies. `quotePricing` has every amount in cents.
 */
export function totals(q: Quote) {
  // Invalid values are displayed as bounded provisional totals only. Preserve the
  // entered value on the quote and block finalization until it passes validation.
  const breakdown = quotePricing(q);
  return {
    subtotal: breakdown.subtotalCents / 100,
    discount: breakdown.discountCents / 100,
    totalCost: breakdown.grossCents / 100,
  };
}

export function requiresPricingReview(q: Quote) {
  return discountError(q) !== null || cents(q.totalCost) !== cents(totals(q).totalCost);
}

export function priced(q: Quote): Quote {
  const { discount, totalCost } = totals(q);
  // With `pricing` the legacy euro discount is not a source any more: it is left as stored.
  return { ...q, discount: q.pricing || discountError(q) ? q.discount : discount, totalCost };
}

export const money = (amount: number, locale?: string) => formatMoney(amount, locale);

export const matchKey = (s: string) => s.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const quoteLabel = (q: Quote) => q.quoteNumber || '#' + q.id.slice(0, 6).toUpperCase();
export const quoteKey = (q: Quote) => matchKey([quoteLabel(q), q.subject, q.type].join(' '));

export function dateKey(s: string) {
  const parts = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  return parts ? Date.UTC(+parts[3], +parts[2]-1, +parts[1]) : Date.parse(s) || 0;
}

/** Technical creation stamp for new quotes; legacy quotes without it are never given an invented one on read. */
export const creationStamp = (now: Date = new Date()) => ({
  date: now.toLocaleDateString('it-IT'),
  createdAt: now.toISOString(),
});

/** Newest-first comparator: document day, then technical timestamp (missing = 0), then ID (descending). */
export function compareQuotesNewest(a: Pick<Quote, 'id' | 'date' | 'createdAt'>, b: Pick<Quote, 'id' | 'date' | 'createdAt'>) {
  const t = (q: Pick<Quote, 'createdAt'>) => Date.parse(q.createdAt || '') || 0;
  const diff = dateKey(b.date) - dateKey(a.date) || t(b) - t(a);
  if (diff) return diff;
  return a.id === b.id ? 0 : a.id < b.id ? 1 : -1;
}
/** Exact reverse of compareQuotesNewest, so oldest-first is the mirror of newest-first. */
export const compareQuotesOldest: typeof compareQuotesNewest = (a, b) => compareQuotesNewest(b, a);
