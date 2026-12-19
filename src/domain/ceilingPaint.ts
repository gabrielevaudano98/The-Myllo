import { SurfaceType, type CalculatedRoom } from '../../types.ts';

/**
 * Ceiling paint state for the room editor.
 *
 * A stored ceiling rate has three distinct meanings that must survive a reopen:
 * - `explicit`: a finite number saved by the user, zero included;
 * - `inherited`: no usable number saved, the wall rate is applied (same rule as `roomLines`);
 * - the product name is kept as saved; an empty type means "same paint as the walls".
 * No catalogue product or price is ever substituted automatically.
 */
export interface PaintState {
  type: string;
  customColor: string;
}

export interface CeilingPaintState extends PaintState {
  /** Explicit ceiling rate, or undefined when the wall rate is inherited. */
  price: number | undefined;
}

export type CeilingRateSource = 'explicit' | 'inherited';

/** Split a stored paint label such as "Finitura B (NCS 0502-Y)" into product and colour code. */
export function parsePaintState(label: string | undefined): PaintState {
  const value = label ?? '';
  if (value.startsWith('Personalizzato: ')) {
    return { type: 'Vernice personalizzata', customColor: value.replace('Personalizzato: ', '') };
  }
  const colorMatch = value.match(/(.*) \((.*)\)$/);
  return colorMatch ? { type: colorMatch[1], customColor: colorMatch[2] } : { type: value, customColor: '' };
}

/** Compose the label saved on the room from product and colour code. */
export function paintLabel(type: string, customColor: string) {
  const color = customColor.trim();
  if (!color || type.includes(`(${color})`)) return type;
  return `${type} (${color})`;
}

export const isExplicitRate = (price: unknown): price is number =>
  typeof price === 'number' && Number.isFinite(price);

/** Ceiling state to show when a room is opened; never replaces the saved product or rate. */
export function initialCeilingPaint(
  room?: Pick<CalculatedRoom, 'ceilingPaintType' | 'ceilingPaintCost'>,
): CeilingPaintState {
  const { type, customColor } = parsePaintState(room?.ceilingPaintType);
  const saved = room?.ceilingPaintCost;
  return { type, customColor, price: isExplicitRate(saved) ? saved : undefined };
}

/** Rate actually applied to the ceiling in split mode, and where it comes from. */
export function ceilingRate(wallPrice: number, ceilingPrice: number | undefined) {
  if (isExplicitRate(ceilingPrice)) return { price: ceilingPrice, source: 'explicit' as CeilingRateSource };
  return { price: Number.isFinite(wallPrice) ? wallPrice : 0, source: 'inherited' as CeilingRateSource };
}

/** Ceiling fields saved on the room: only split rooms with both surfaces carry them. */
export function ceilingPaintFields(
  priceMode: CalculatedRoom['priceMode'],
  surfaceType: SurfaceType,
  ceiling: CeilingPaintState,
): Pick<CalculatedRoom, 'ceilingPaintType' | 'ceilingPaintCost'> {
  if (priceMode !== 'split' || surfaceType !== SurfaceType.ALL) {
    return { ceilingPaintType: undefined, ceilingPaintCost: undefined };
  }
  const label = paintLabel(ceiling.type, ceiling.customColor);
  return {
    ceilingPaintType: label || undefined,
    ceilingPaintCost: isExplicitRate(ceiling.price) ? ceiling.price : undefined,
  };
}
