/**
 * Quick counters for doors and windows of the usual size. They edit the same openings list
 * the calculation reads (roomMeasurements is unchanged); other sizes are typed one by one.
 */
import type { Opening } from '../../types.ts';
import { newOpening, OPENING_DEFAULTS } from './roomMeasurements.ts';

type Kind = Opening['kind'];

export const isUsualSize = (opening: Opening) =>
  opening.width === OPENING_DEFAULTS[opening.kind].width && opening.height === OPENING_DEFAULTS[opening.kind].height;

export const openingCount = (openings: readonly Opening[], kind: Kind) =>
  openings.reduce((sum, item) => sum + (item.kind === kind && Number.isFinite(item.count) ? item.count : 0), 0);

export function addOneOpening(openings: readonly Opening[], kind: Kind, id: string): Opening[] {
  const usual = openings.find(item => item.kind === kind && isUsualSize(item));
  if (!usual) return [...openings, newOpening(kind, id)];
  return openings.map(item => item === usual ? { ...item, count: (Number.isFinite(item.count) ? item.count : 0) + 1 } : item);
}

export function removeOneOpening(openings: readonly Opening[], kind: Kind): Opening[] {
  const same = openings.filter(item => item.kind === kind);
  const target = same.find(isUsualSize) ?? same[same.length - 1];
  if (!target) return [...openings];
  if (!(target.count > 1)) return openings.filter(item => item !== target);
  return openings.map(item => item === target ? { ...item, count: item.count - 1 } : item);
}
