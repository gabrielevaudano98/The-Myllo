import React, { useEffect, useRef, useState } from 'react';

export interface SheetSection { /** Id of the heading of the section. */ id: string; label: string; count?: number }

const panelOf = (id: string) => document.getElementById(id)?.closest<HTMLElement>('section') ?? null;

/** The parts of a long client sheet, one tap away on narrow screens. It stays in sight and marks the part being read. */
export const ClientSections: React.FC<{ sections: readonly SheetSection[] }> = ({ sections }) => {
  const bar = useRef<HTMLElement>(null);
  const [current, setCurrent] = useState<string | null>(null);
  // The part that was tapped stays marked until the reader scrolls: near the end of the page it may not reach the top.
  const tapped = useRef(false);
  const ids = sections.map(section => section.id).join(' ');
  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      if (tapped.current) return;
      // At the top the whole sheet is in front of the reader: nothing to mark yet.
      if (window.scrollY < 8) return setCurrent(null);
      const line = (bar.current?.getBoundingClientRect().bottom ?? 0) + 40;
      const atEnd = window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      const list = ids.split(' ').filter(id => panelOf(id));
      const passed = list.filter(id => panelOf(id)!.getBoundingClientRect().top <= line);
      setCurrent((atEnd ? list.at(-1) : passed.at(-1)) ?? null);
    };
    const later = () => { frame ||= requestAnimationFrame(read); };
    const free = () => { tapped.current = false; };
    const byHand = ['wheel', 'touchmove', 'keydown'] as const;
    read();
    byHand.forEach(type => window.addEventListener(type, free, { passive: true }));
    window.addEventListener('scroll', later, { passive: true });
    window.addEventListener('resize', later);
    return () => { byHand.forEach(type => window.removeEventListener(type, free)); cancelAnimationFrame(frame); window.removeEventListener('scroll', later); window.removeEventListener('resize', later); };
  }, [ids]);
  // The marked name is kept in view, sideways only.
  useEffect(() => {
    const item = bar.current?.querySelector<HTMLElement>('[aria-current]');
    if (bar.current && item) bar.current.scrollLeft = item.offsetLeft - (bar.current.clientWidth - item.offsetWidth) / 2;
  }, [current]);
  const go = (id: string) => {
    tapped.current = true;
    setCurrent(id);
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    panelOf(id)?.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' });
    const title = document.getElementById(id);
    title?.setAttribute('tabindex', '-1');
    title?.focus({ preventScroll: true });
  };
  return <nav ref={bar} className="client-sections" aria-label="Parti della scheda">
    {sections.map(({ id, label, count }) => <button key={id} type="button" className="client-sections__item" aria-current={current === id || undefined} onClick={() => go(id)}>
      {label}{count ? <span className="client-sections__count">{count}</span> : null}
    </button>)}
  </nav>;
};
