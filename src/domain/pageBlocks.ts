/** Part of the document on one page, in millimetres from its top. */
export interface PageBlock { id: string; page: number; top: number; bottom: number; /** Last piece of the part. */ last: boolean }

/** First and last line a part can take on a page: below the running header, above the footer. */
export const BODY_TOP = 19;
export const BODY_BOTTOM = 266;
/** Coordinates are baselines: the letters stand above them. */
const ASCENT = 4.4;

/** Turns the marks of the generator into rectangles, one per page the part runs over. */
export function blocksFrom(marks: { id: string; edge: 'start' | 'end'; page: number; y: number }[]): PageBlock[] {
  const blocks: PageBlock[] = [];
  for (const end of marks) {
    if (end.edge !== 'end' || end.id.startsWith('place:')) continue;
    const start = marks.find(mark => mark.id === end.id && mark.edge === 'start') ?? { page: 1, y: 6 + ASCENT };
    for (let page = start.page; page <= end.page; page++) {
      const top = page === start.page ? start.y - ASCENT : BODY_TOP;
      const bottom = page === end.page ? end.y - 2.4 : BODY_BOTTOM;
      if (bottom - top >= 3) blocks.push({ id: end.id, page, top, bottom, last: page === end.page });
    }
  }
  return blocks;
}
