// Guided start of «I miei prezzi»: the common works and paints with a suggested price. The user
// ticks what they do and corrects the prices once; rooms then offer that list only.
import type { CatalogItem, CatalogUnit } from '../../types.ts';
import { COMMON_EXTRAS, PAINT_TYPES } from '../constants/rooms.ts';
import { findExisting, normalizeText, type CatalogCategory, type CatalogDraft } from './catalog.ts';
import { PAINTING_NAME } from './quote.ts';

export interface Starter {
  name: string;
  category: CatalogCategory;
  unit: CatalogUnit;
  priceCents: number;
  /** Paints are products of the painting work, listed apart and not ticked at first. */
  paint: boolean;
}

const CATEGORY: Record<string, CatalogCategory> = {
  [PAINTING_NAME]: 'tinteggiatura', 'Pittura a calce': 'decorazione', 'Rasatura a gesso': 'rasatura', 'Copertura mobili': 'protezioni',
  'Rimozione carta da parati': 'preparazione', 'Trattamento antiumidità': 'preparazione', 'Trattamento antimuffa': 'preparazione',
  Raschiatura: 'preparazione', 'Mano di isolante': 'preparazione', Stuccatura: 'preparazione',
};

/** Sold by the piece; the other fixed works are «a corpo». */
const PER_PIECE = new Set(['Verniciatura porta interna', 'Verniciatura serramento']);

export const STARTERS: readonly Starter[] = [
  // The generic «Lavorazione» is the custom row of a room, not an entry of the list.
  ...COMMON_EXTRAS.filter(preset => preset.name !== 'Lavorazione').map(preset => ({
    name: preset.name, category: CATEGORY[preset.name] ?? 'altro' as const, unit: (preset.type === 'per_sqm' ? 'm2' : PER_PIECE.has(preset.name) ? 'pz' : 'corpo') as CatalogUnit,
    priceCents: Math.round(preset.defaultPrice * 100), paint: false,
  })),
  ...PAINT_TYPES.map(paint => ({
    name: paint.name, category: 'tinteggiatura' as const, unit: 'm2' as const, priceCents: Math.round(paint.price * 100), paint: true,
  })),
];

export const starterDraft = (starter: Starter, priceCents: number): CatalogDraft =>
  ({ name: starter.name, category: starter.category, unit: starter.unit, priceCents });

/** Starters not in the list yet (deactivated entries count as present: the user chose to hide them). */
export const missingStarters = (items: readonly CatalogItem[]): Starter[] =>
  STARTERS.filter(starter => !findExisting(items, starter.name, starter.unit));

export interface PaintProduct { name: string; price: number }

const isPaintingName = (name: string) => normalizeText(name) === normalizeText(PAINTING_NAME);

/** Paints offered in a room: the user's own (€/m² entries under Tinteggiatura), else the common ones. */
export function paintProducts(items: readonly CatalogItem[] = []): PaintProduct[] {
  const own = items.filter(item => item.active && item.category === 'tinteggiatura' && item.unit === 'm2' && !isPaintingName(item.name));
  return own.length ? own.map(item => ({ name: item.name, price: item.priceCents / 100 })) : PAINT_TYPES.map(({ name, price }) => ({ name, price }));
}

/** Paint and rate of a new room: the user's own «Tinteggiatura» price wins over the product's. */
export function paintDefault(items: readonly CatalogItem[] = []): { type: string; price: number } {
  const product = paintProducts(items)[0];
  const own = items.find(item => item.active && item.unit === 'm2' && isPaintingName(item.name));
  return { type: product.name, price: own ? own.priceCents / 100 : product.price };
}
