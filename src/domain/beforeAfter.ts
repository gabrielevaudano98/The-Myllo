// Galleria «prima e dopo» (#61 C4). Pure. A photo of a room (or a rendering/allegato) is marked
// `phase: 'before' | 'after'` in its metadata inside quote_data: no column, no migration, kept by a
// 0.0.3 build (unknown photo fields are written back) and by revision snapshots.
//
// PDF (for src/services/pdfService.ts, owned by another thread): `beforeAfterPdfPage(quote)` returns
// null unless the user asked for the page (`quote.beforeAfterInPdf`) and there is at least one pair
// visible to the customer. Each row is one comparison: `before` left, `after` right, same group.
// The bytes are resolved exactly like the other images (resolvePdfImages: dataUrl, else attachmentId).
import { QuoteType, type Quote } from '../../types.ts';
import { RENDERING_GROUP_ID, visibleToClient } from './pdfImages.ts';

export type PhotoPhase = 'before' | 'after';
export const PHASE_LABELS: Record<PhotoPhase | 'none', string> = { none: 'Nessuna', before: 'Prima', after: 'Dopo' };

export interface GalleryPhoto {
  /** Same key as the PDF image picker: `room:<roomId>:<photoId>` or `render:<photoId>`. */
  key: string;
  quoteId: string;
  groupId: string;
  /** Room name, or «Rendering e allegati». */
  groupLabel: string;
  label: string;
  dataUrl: string;
  attachmentId?: string;
  phase?: PhotoPhase;
  visibleToClient: boolean;
}

const isPhase = (value: unknown): value is PhotoPhase => value === 'before' || value === 'after';

/** Every photo of the quote, internal ones included (the gallery is for the impresa). */
export function galleryPhotos(quote: Pick<Quote, 'id' | 'type' | 'rooms' | 'renderingPhotos'>): GalleryPhoto[] {
  const out: GalleryPhoto[] = [];
  if (quote.type === QuoteType.INTERNI) {
    for (const room of quote.rooms ?? []) {
      (room.referencePhotos ?? []).forEach((photo, i) => out.push({
        key: `room:${room.id}:${photo.id}`, quoteId: quote.id, groupId: `room:${room.id}`, groupLabel: room.name || 'Stanza',
        label: photo.caption || photo.name || `Foto ${i + 1}`, dataUrl: photo.dataUrl ?? '', attachmentId: photo.attachmentId,
        ...(isPhase(photo.phase) ? { phase: photo.phase } : {}), visibleToClient: visibleToClient(photo),
      }));
    }
  }
  (quote.renderingPhotos ?? []).forEach((photo, i) => out.push({
    key: `render:${photo.id}`, quoteId: quote.id, groupId: RENDERING_GROUP_ID, groupLabel: 'Rendering e allegati',
    label: photo.description || `Immagine ${i + 1}`, dataUrl: photo.dataUrl ?? '', attachmentId: photo.attachmentId,
    ...(isPhase(photo.phase) ? { phase: photo.phase } : {}), visibleToClient: visibleToClient(photo),
  }));
  return out;
}

/** Copy of one photo marked (null = unmarked: the field is removed). */
export function withPhase<P extends { phase?: PhotoPhase }>(photo: P, phase: PhotoPhase | null): P {
  if (phase) return { ...photo, phase };
  const { phase: _drop, ...rest } = photo;
  return rest as P;
}

/** Copy of the quote with one photo marked (null = unmarked). Unknown key: the same quote. */
export function setPhotoPhase<Q extends Quote>(quote: Q, key: string, phase: PhotoPhase | null): Q {
  const apply = <P extends { phase?: PhotoPhase }>(photo: P): P => withPhase(photo, phase);
  if (key.startsWith('render:')) {
    const id = key.slice('render:'.length);
    if (!(quote.renderingPhotos ?? []).some(photo => photo.id === id)) return quote;
    return { ...quote, renderingPhotos: quote.renderingPhotos!.map(photo => photo.id === id ? apply(photo) : photo) };
  }
  const match = /^room:([^:]+):(.+)$/.exec(key);
  if (!match) return quote;
  const [, roomId, photoId] = match;
  const room = quote.rooms?.find(r => r.id === roomId);
  if (!room?.referencePhotos?.some(photo => photo.id === photoId)) return quote;
  return {
    ...quote,
    rooms: quote.rooms.map(r => r.id === roomId ? { ...r, referencePhotos: r.referencePhotos!.map(photo => photo.id === photoId ? apply(photo) : photo) } : r),
  };
}

export interface BeforeAfterPair {
  groupId: string;
  groupLabel: string;
  before?: GalleryPhoto;
  after?: GalleryPhoto;
}

/** Comparisons per group (room): the n-th «prima» beside the n-th «dopo»; a photo without a partner stands alone. */
export function beforeAfterPairs(photos: readonly GalleryPhoto[]): BeforeAfterPair[] {
  const groups = new Map<string, { label: string; before: GalleryPhoto[]; after: GalleryPhoto[] }>();
  for (const photo of photos) {
    if (!photo.phase) continue;
    const group = groups.get(photo.groupId) ?? { label: photo.groupLabel, before: [], after: [] };
    group[photo.phase].push(photo);
    groups.set(photo.groupId, group);
  }
  const pairs: BeforeAfterPair[] = [];
  for (const [groupId, group] of groups) {
    for (let i = 0; i < Math.max(group.before.length, group.after.length); i++) {
      pairs.push({ groupId, groupLabel: group.label, ...(group.before[i] ? { before: group.before[i] } : {}), ...(group.after[i] ? { after: group.after[i] } : {}) });
    }
  }
  return pairs;
}

export interface BeforeAfterPdfPage {
  /** Printed heading (the PDF service translates it like the other headings). */
  title: 'PRIMA E DOPO';
  labels: { before: 'Prima'; after: 'Dopo' };
  /** Complete pairs only, customer-visible photos only, in room order. */
  rows: { groupLabel: string; before: GalleryPhoto; after: GalleryPhoto }[];
}

/** Data of the optional «Prima e dopo» page of the PDF; null = do not print it. */
export function beforeAfterPdfPage(quote: Pick<Quote, 'id' | 'type' | 'rooms' | 'renderingPhotos' | 'beforeAfterInPdf'>): BeforeAfterPdfPage | null {
  if (quote.beforeAfterInPdf !== true) return null;
  const rows = beforeAfterPairs(galleryPhotos(quote).filter(photo => photo.visibleToClient))
    .flatMap(pair => pair.before && pair.after ? [{ groupLabel: pair.groupLabel, before: pair.before, after: pair.after }] : []);
  return rows.length ? { title: 'PRIMA E DOPO', labels: { before: 'Prima', after: 'Dopo' }, rows } : null;
}

/** «2 confronti pronti»; what the PDF switch says under it. */
export function pairSummary(photos: readonly GalleryPhoto[]): { complete: number; marked: number } {
  const pairs = beforeAfterPairs(photos.filter(photo => photo.visibleToClient));
  return { complete: pairs.filter(pair => pair.before && pair.after).length, marked: photos.filter(photo => photo.phase).length };
}
