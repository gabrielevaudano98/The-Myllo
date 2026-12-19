/** Pure selection/order logic for the images printed in the PDF (#118, #81). */
import { QuoteType, type Quote } from '../../types';

export const RENDERING_GROUP_ID = 'rendering';

export interface PdfImageItem {
  key: string;
  groupId: string;
  /** Heading printed above the group (translated by the PDF service). */
  groupTitle: string;
  /** Room name or "Rendering e allegati" for the dialog. */
  groupLabel: string;
  label: string;
  caption: string;
  dataUrl: string;
  /** False when the stored record has metadata only (photo bytes live on another device). */
  available: boolean;
}

export interface PdfImageSelection {
  /** Photos to print, in print order. Consecutive entries of one group share a heading. */
  entries: { key: string; groupId: string }[];
}

export interface PdfImageChoice {
  /** Full order of item keys; keys not listed keep their natural position at the end. */
  order: string[];
  excluded: ReadonlySet<string>;
  /** Keys known to be unreadable (detected by probing). */
  unreadable?: ReadonlySet<string>;
}

export type PhotoStatus = 'included' | 'excluded' | 'missing' | 'unreadable';

export interface GroupCounts { groupId: string; label: string; available: number; excluded: number; missing: number; unreadable: number; included: number; }

const hasData = (url: unknown): url is string => typeof url === 'string' && /^data:[^,]*,.+/s.test(url);

export function buildPdfImageItems(quote: Pick<Quote, 'type' | 'rooms' | 'renderingPhotos'>): PdfImageItem[] {
  const items: PdfImageItem[] = [];
  if (quote.type === QuoteType.INTERNI) {
    for (const room of quote.rooms ?? []) {
      (room.referencePhotos ?? []).forEach((photo, i) => items.push({
        key: `room:${room.id}:${photo.id}`, groupId: `room:${room.id}`, groupTitle: `ALLEGATI: ${room.name}`,
        groupLabel: room.name, label: photo.name || `Foto ${i + 1}`, caption: '',
        dataUrl: photo.dataUrl ?? '', available: hasData(photo.dataUrl),
      }));
    }
  }
  (quote.renderingPhotos ?? []).forEach((photo, i) => items.push({
    key: `render:${photo.id}`, groupId: RENDERING_GROUP_ID, groupTitle: 'ALLEGATI',
    groupLabel: 'Rendering e allegati', label: photo.description || `Immagine ${i + 1}`, caption: photo.description ?? '',
    dataUrl: photo.dataUrl ?? '', available: hasData(photo.dataUrl),
  }));
  return items;
}

/** Items in the user's order; unknown keys are appended in natural order. */
export function orderItems(items: PdfImageItem[], order: readonly string[]): PdfImageItem[] {
  const byKey = new Map(items.map(item => [item.key, item]));
  const seen = new Set<string>();
  const out: PdfImageItem[] = [];
  for (const key of order) { const item = byKey.get(key); if (item && !seen.has(key)) { out.push(item); seen.add(key); } }
  for (const item of items) if (!seen.has(item.key)) out.push(item);
  return out;
}

export function statusOf(item: PdfImageItem, choice: PdfImageChoice): PhotoStatus {
  if (!item.available) return 'missing';
  if (choice.excluded.has(item.key)) return 'excluded';
  if (choice.unreadable?.has(item.key)) return 'unreadable';
  return 'included';
}

/** Move one key one step; returns a new full order. Out-of-range moves are no-ops. */
export function moveKey(items: PdfImageItem[], order: readonly string[], key: string, delta: -1 | 1): string[] {
  const keys = orderItems(items, order).map(item => item.key);
  const from = keys.indexOf(key);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= keys.length) return keys;
  [keys[from], keys[to]] = [keys[to], keys[from]];
  return keys;
}

export function resolveSelection(items: PdfImageItem[], choice: PdfImageChoice): PdfImageSelection {
  return {
    entries: orderItems(items, choice.order)
      .filter(item => statusOf(item, choice) === 'included')
      .map(item => ({ key: item.key, groupId: item.groupId })),
  };
}

export function countByGroup(items: PdfImageItem[], choice: PdfImageChoice): GroupCounts[] {
  const groups = new Map<string, GroupCounts>();
  for (const item of items) {
    const g = groups.get(item.groupId) ?? { groupId: item.groupId, label: item.groupLabel, available: 0, excluded: 0, missing: 0, unreadable: 0, included: 0 };
    const status = statusOf(item, choice);
    if (item.available) g.available++;
    if (status === 'excluded') g.excluded++;
    else if (status === 'missing') g.missing++;
    else if (status === 'unreadable') g.unreadable++;
    else g.included++;
    groups.set(item.groupId, g);
  }
  return [...groups.values()];
}

/** Photos that cannot be printed and need an explicit choice before generating. */
export const problemCount = (items: PdfImageItem[], choice: PdfImageChoice) =>
  items.filter(item => { const s = statusOf(item, choice); return s === 'missing' || s === 'unreadable'; }).length;
