import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export type DropState = 'home' | 'away' | 'returning';

/** Scrolled past the first row, «Nuovo …» drops to the thumb; back at the top the drop flies home into the row. */
export function useNewDrop(phone: boolean, empty: boolean) {
  const newRow = useRef<HTMLButtonElement>(null);
  const drop = useRef<HTMLButtonElement>(null);
  const [dropState, setDropState] = useState<DropState>('home');
  useEffect(() => {
    const node = newRow.current;
    if (!phone || !node) { setDropState('home'); return; }
    const observer = new IntersectionObserver(([entry]) => setDropState(now =>
      !entry.isIntersecting && entry.boundingClientRect.top < 0 ? 'away' : now === 'away' ? 'returning' : now));
    observer.observe(node);
    return () => observer.disconnect();
  }, [phone, empty]);
  // The row keeps moving under the finger: the drop follows its «+» until it lands.
  useLayoutEffect(() => {
    if (dropState !== 'returning') return;
    const aim = () => {
      const mark = newRow.current?.firstElementChild?.getBoundingClientRect();
      const node = drop.current;
      if (!mark || !node) return;
      node.style.setProperty('--home-x', `${mark.x + mark.width / 2 - (node.offsetLeft + node.offsetWidth / 2)}px`);
      node.style.setProperty('--home-y', `${mark.y + mark.height / 2 - (node.offsetTop + node.offsetHeight / 2)}px`);
    };
    aim();
    window.addEventListener('scroll', aim, { passive: true });
    return () => window.removeEventListener('scroll', aim);
  }, [dropState]);
  const landed = () => setDropState(now => now === 'returning' ? 'home' : now);
  return { newRow, drop, dropState, landed };
}
