import { useEffect, useRef, useState, type RefObject } from 'react';
import { readView, writeView } from '../domain/quoteArchive';

export const LIST_PAGE = 50;

/**
 * Only the first LIST_PAGE matching rows are mounted (#49); search and filters still see every one.
 * Coming back to the list finds as many rows as before, or the saved scroll would point past the end.
 */
export function useShownRows(viewKey: string, listKey: string, count: number, list: RefObject<HTMLElement | null>) {
  const [shown, setShown] = useState(() => readView(viewKey).shown ?? LIST_PAGE);
  const [focusFrom, setFocusFrom] = useState<number | null>(null);
  const lastKey = useRef(listKey);
  useEffect(() => {
    if (lastKey.current === listKey) return;
    lastKey.current = listKey;
    setShown(LIST_PAGE);
    setFocusFrom(null);
  }, [listKey]);
  useEffect(() => { writeView(viewKey, { shown }); }, [viewKey, shown]);
  useEffect(() => {
    if (focusFrom === null) return;
    list.current?.querySelectorAll<HTMLElement>('.arch-row__main')[focusFrom]?.focus();
    setFocusFrom(null);
  }, [focusFrom, list]);
  const mounted = Math.min(shown, count);
  const hidden = count - mounted;
  const showMore = () => { setFocusFrom(mounted); setShown(n => n + LIST_PAGE); };
  return { shown, mounted, hidden, showMore };
}
