import React, { useEffect, useRef, useState } from 'react';
import { Button } from '../../components/ui';

/** A home list that starts short: the first rows, then «Mostra altri». Each row has a `.home-todo__open` control. */
export function HomeRows<T>({ id, items, visible, children }: { id: string; items: T[]; visible: number; children: (item: T) => React.ReactElement }) {
  const [all, setAll] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  // The new rows open above the button: move there, so keyboard and screen reader reach them.
  useEffect(() => { if (all) list.current?.querySelectorAll<HTMLElement>('.home-todo__open')[visible]?.focus(); }, [all, visible]);
  const hidden = items.length - visible;
  return <>
    <ul className="home-list" id={id} ref={list}>{(all ? items : items.slice(0, visible)).map(children)}</ul>
    {hidden > 0 && <Button variant="ghost" className="home-more" aria-expanded={all} aria-controls={id} onClick={() => setAll(!all)}>
      {all ? 'Mostra meno' : hidden === 1 ? 'Mostra un altro' : `Mostra altri ${hidden}`}</Button>}
  </>;
}
