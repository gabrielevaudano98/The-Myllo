import { QuoteType, type CalculatedRoom, type ExtraItem, type Quote } from '../../types.ts';
import { hasInvalidCustomArea } from '../utils/roomMeasures.ts';
import { isPaintingExtra, PAINTING_NAME, paintingIndex, roomLines, roomTotals } from './quote.ts';

/**
 * Room rows shared by the room editor, the quote preview and the PDF.
 * Amounts come from `roomLines`, so the rows always add up to the room subtotal.
 */
export type RoomRowUnit = 'mq' | 'h' | 'un' | 'm' | 'cad';

export interface RoomRow {
  /** Id of the extra that generated the row, when the stored extra has one. */
  extraId?: string;
  kind: 'paint' | 'extra';
  name: string;
  surface?: 'walls' | 'ceiling';
  billing: ExtraItem['type'];
  unit: RoomRowUnit;
  price: number;
  qty: number;
  amountCents: number;
  /** Set when the row amount cannot be trusted: the room must be completed first. */
  issue?: string;
  /** Optional row (#59): listed apart, not in the room total. */
  optional?: true;
}

type RoomInput = Parameters<typeof roomLines>[0] & Partial<Pick<CalculatedRoom, 'name'>>;

const SUPPORTED_BILLING: readonly string[] = ['per_sqm', 'fixed', 'per_hour', 'per_m', 'per_piece'];

export const isSupportedBilling = (billing: unknown): billing is ExtraItem['type'] =>
  typeof billing === 'string' && SUPPORTED_BILLING.includes(billing);

export const unitFor = (billing: ExtraItem['type']): RoomRowUnit =>
  billing === 'per_sqm' ? 'mq' : billing === 'per_hour' ? 'h' : billing === 'per_m' ? 'm' : billing === 'per_piece' ? 'cad' : 'un';

/**
 * Human-readable problem with one extra, or null when it can be priced unambiguously.
 * `asPainting` says whether the extra is priced as the room painting (only the first painting-coded one is).
 */
export function extraIssue(extra: ExtraItem, asPainting = isPaintingExtra(extra)): string | null {
  const name = extra.name?.trim() || 'Lavorazione';
  if (!isSupportedBilling(extra.type)) {
    return `Scegli come addebitare «${name}» (€/mq, a corpo o €/ora): la modalità salvata non è supportata.`;
  }
  // A per-m² painting row is priced with the room paint rates, not with the extra price.
  const usesExtraPrice = extra.type !== 'per_sqm' || !asPainting;
  if (usesExtraPrice && extra.price !== undefined && !Number.isFinite(extra.price)) {
    return `Inserisci un prezzo valido per «${name}».`;
  }
  if (usesExtraPrice && extra.price !== undefined && extra.price < 0) {
    return `Il prezzo di «${name}» non può essere negativo.`;
  }
  if (extra.type !== 'per_sqm' && extra.quantity !== undefined && !(Number.isFinite(extra.quantity) && extra.quantity >= 0)) {
    return `Inserisci ${extra.type === 'per_hour' ? 'le ore' : 'la quantità'} per «${name}».`;
  }
  if (!asPainting && hasInvalidCustomArea(extra)) {
    return `Inserisci una superficie maggiore di zero per «${name}».`;
  }
  return null;
}

/** Cent-safe sum of row amounts. */
export const rowsCents = (rows: readonly Pick<RoomRow, 'amountCents'>[]) => rows.reduce((sum, row) => sum + row.amountCents, 0);

export function roomRows(room: RoomInput) {
  const extras = room.extras ?? [];
  const paintIndex = paintingIndex(extras);
  const paint = paintIndex >= 0 ? extras[paintIndex] : undefined;
  const others = extras.filter((_, index) => index !== paintIndex);
  const { paintLines, extraLines } = roomLines(room);
  // The per-m² rate falls back to the extra price when the room rate is missing: it must be a number then.
  const fallbackPrice = Number.isFinite(room.paintCostPerSqm) ? room.paintCostPerSqm : paint?.price;
  const paintName = paint?.name?.trim() || PAINTING_NAME;
  const paintIssue = paint
    ? extraIssue(paint, true) ?? (paint.type === 'per_sqm' && fallbackPrice !== undefined && !Number.isFinite(fallbackPrice)
      ? `Inserisci un prezzo valido per «${paintName}».`
      : paint.type === 'per_sqm' && fallbackPrice !== undefined && fallbackPrice < 0
        ? `Il prezzo di «${paintName}» non può essere negativo.` : undefined)
    : undefined;

  const rows: RoomRow[] = [
    ...paintLines.map(line => ({
      extraId: paint?.id,
      kind: 'paint' as const,
      name: paint?.name?.trim() ? paint.name : PAINTING_NAME,
      ...(line.surface ? { surface: line.surface } : {}),
      billing: line.billing,
      unit: unitFor(line.billing),
      price: line.price,
      qty: line.qty,
      amountCents: line.amountCents,
      ...(paintIssue ? { issue: paintIssue } : {}),
    })),
    ...extraLines.map((line, index) => {
      const issue = extraIssue(others[index], false);
      return {
        extraId: others[index]?.id,
        kind: 'extra' as const,
        name: line.name,
        billing: line.billing,
        unit: unitFor(line.billing),
        price: line.price,
        qty: line.qty,
        amountCents: line.amountCents,
        ...(issue ? { issue } : {}),
        ...(line.optional ? { optional: true as const } : {}),
      };
    }),
  ];
  const { legacyCents, totalCents } = roomTotals(room);
  const issues = [...new Set(rows.flatMap(row => (row.issue ? [row.issue] : [])))];
  return { rows, legacyCents, totalCents, issues };
}

export const roomPricingIssues = (room: RoomInput) => roomRows(room).issues;

/** First pricing problem that blocks finalisation (PDF, email) of a quote, or null. */
export function quotePricingIssue(q: Pick<Quote, 'type' | 'rooms'>): string | null {
  if (q.type !== QuoteType.INTERNI) return null;
  for (const room of q.rooms ?? []) {
    const [issue] = roomPricingIssues(room);
    if (issue) return `${room.name ? `${room.name}: ` : ''}${issue}`;
  }
  return null;
}
