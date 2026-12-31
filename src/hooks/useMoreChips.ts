import { useEffect, useRef, useState } from 'react';

/** Buttons that run off the edge of a bar (situations, names, text tools): an arrow says so and shows them. */
export function useMoreChips(counts?: unknown, data?: unknown, selector = '.archive__chips') {
  const bar = useRef<HTMLDivElement>(null);
  const [moreChips, setMoreChips] = useState(false);
  const chipRow = () => bar.current?.querySelector<HTMLElement>(selector);
  useEffect(() => {
    const row = chipRow();
    if (!row) { setMoreChips(false); return; }
    const measure = () => setMoreChips(row.scrollLeft + row.clientWidth < row.scrollWidth - 4);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    row.addEventListener('scroll', measure, { passive: true });
    return () => { observer.disconnect(); row.removeEventListener('scroll', measure); };
  }, [counts, data, selector]);
  const showMoreChips = () => { const row = chipRow(); row?.scrollBy({ left: row.clientWidth * .8, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); };
  return { bar, moreChips, showMoreChips };
}
