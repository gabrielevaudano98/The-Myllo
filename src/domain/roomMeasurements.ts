import { SurfaceType, type CalculatedRoom, type Opening } from '../../types.ts';
import { getRoomMeasures, openingArea } from '../utils/roomMeasures.ts';

/**
 * Presentation helpers for room measurements (#43): the formulas shown next to the
 * fields, opening defaults and room duplication. Areas always come from
 * getRoomMeasures, the same values stored on the room and used by totals and PDF.
 */

const measure = new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Italian measure with two decimals and its unit: `12,50 m²`. */
export const formatMeasure = (value: number, unit: 'm' | 'm²') => `${measure.format(Number.isFinite(value) ? value : 0)} ${unit}`;

export const OPENING_DEFAULTS: Record<Opening['kind'], { label: string; width: number; height: number }> = {
  door: { label: 'Porta', width: 0.8, height: 2.1 },
  window: { label: 'Finestra', width: 1.2, height: 1.4 },
  other: { label: 'Apertura', width: 1, height: 1 },
};

export const newOpening = (kind: Opening['kind'], id: string): Opening =>
  ({ id, kind, width: OPENING_DEFAULTS[kind].width, height: OPENING_DEFAULTS[kind].height, count: 1 });

export interface FormulaLine {
  id: 'perimeter' | 'walls' | 'openings' | 'ceiling' | 'manualWalls' | 'manualCeiling';
  label: string;
  /** How the value is obtained, e.g. `2 × (4,00 + 3,50) × 2,70`; absent for typed values. */
  formula?: string;
  value: string;
  /** Deductions are shown with a minus sign. */
  deduction?: boolean;
}

type MeasureInput = Pick<CalculatedRoom, 'surfaceType' | 'dimensions'> & { mode: 'auto' | 'manual'; manualWalls: number; manualCeiling: number };

/** Lines explaining the live calculation; empty while the needed measures are missing. */
export function measureBreakdown({ mode, surfaceType, dimensions, manualWalls, manualCeiling }: MeasureInput) {
  const result = getRoomMeasures(mode, surfaceType, dimensions, manualWalls, manualCeiling);
  const hasWalls = surfaceType !== SurfaceType.CEILING;
  const hasCeiling = surfaceType !== SurfaceType.WALLS;
  const lines: FormulaLine[] = [];
  const n = (value: number) => measure.format(value);
  if (mode === 'auto') {
    const { length, width, height } = dimensions;
    if (result.perimeter > 0) {
      lines.push({ id: 'perimeter', label: 'Perimetro', formula: `2 × (${n(length)} + ${n(width)})`, value: formatMeasure(result.perimeter, 'm') });
      if (hasWalls && result.grossWalls > 0) {
        lines.push({ id: 'walls', label: 'Pareti', formula: `${n(result.perimeter)} × ${n(height)}`, value: formatMeasure(result.grossWalls, 'm²') });
      }
      const openings = (dimensions.openings ?? []).filter(item => openingArea(item) > 0);
      if (hasWalls && result.grossWalls > 0 && openings.length) {
        const count = openings.reduce((sum, item) => sum + item.count, 0);
        lines.push({ id: 'openings', label: count === 1 ? 'Meno 1 apertura' : `Meno ${count} aperture`,
          formula: openings.map(item => `${item.count > 1 ? `${item.count} × ` : ''}${n(item.width)} × ${n(item.height)}`).join(' + '),
          value: `−${formatMeasure(result.openingsArea, 'm²')}`, deduction: true });
      }
      if (hasCeiling && result.areaCeiling > 0) {
        lines.push({ id: 'ceiling', label: 'Soffitto', formula: `${n(length)} × ${n(width)}`, value: formatMeasure(result.areaCeiling, 'm²') });
      }
    }
  } else {
    if (hasWalls && result.areaWalls > 0) lines.push({ id: 'manualWalls', label: 'Pareti', value: formatMeasure(result.areaWalls, 'm²') });
    if (hasCeiling && result.areaCeiling > 0) lines.push({ id: 'manualCeiling', label: 'Soffitto', value: formatMeasure(result.areaCeiling, 'm²') });
  }
  const complete = Object.keys(result.errors).length === 0 && result.totalArea > 0;
  return { ...result, lines, complete };
}

/** Next free copy name: «Cucina» → «Cucina 2», «Cucina 2» → «Cucina 3», skipping names in use. */
export function copyName(name: string, existing: readonly string[]) {
  const trimmed = name.trim() || 'Stanza';
  const match = /^(.*?)(?:\s+(\d+))?$/.exec(trimmed);
  const base = match?.[1] || trimmed;
  const taken = new Set(existing.map(item => item.trim().toLocaleLowerCase('it-IT')));
  let index = match?.[2] ? Number(match[2]) + 1 : 2;
  while (taken.has(`${base} ${index}`.toLocaleLowerCase('it-IT'))) index++;
  return `${base} ${index}`;
}

/**
 * Copy of a room as a new room: same measures, surfaces, paint and works with new ids.
 * Notes and photos stay with the original (they describe that specific room).
 * Amounts are not recomputed here: the copy carries the same stored areas and rows.
 */
export function duplicateRoom(room: CalculatedRoom, name: string, newId: () => string): CalculatedRoom {
  const { internalNotes: _internal, clientNotes: _client, internalNotesHtml: _internalHtml, clientNotesHtml: _clientHtml, clientNotesReviewed: _reviewed, referencePhotos: _photos, ...rest } = room;
  return {
    ...rest,
    id: newId(),
    name,
    dimensions: { ...room.dimensions, ...(room.dimensions.openings ? { openings: room.dimensions.openings.map(item => ({ ...item, id: newId() })) } : {}) },
    extras: room.extras.map(extra => ({ ...extra, id: newId() })),
  };
}
