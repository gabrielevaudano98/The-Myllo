import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import '../styles/home.css';

export interface HomeSection {
  id: string;
  /** Short word on the tab; the panel carries the full heading. */
  label: string;
  /** Shown beside the label when above zero. */
  count?: number;
  /** Something in it is late: the number is in the danger colour. */
  late?: boolean;
  content: React.ReactNode;
}

/** Section to show when the person comes back from something opened in it. Memory only: a new visit starts from the first. */
let returnTo: string | null = null;

const instantly = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const GLIDE_MS = 260;

/**
 * Side by side sections of the home (#220): swipe with a finger, tap a tab, or use the arrow keys.
 * The swipe is the browser's own scroll with snap points. The panels off screen are inert, and the
 * track is as tall as the one in view, so a short section leaves no blank space under it.
 */
export const HomeSections: React.FC<{ label: string; sections: HomeSection[] }> = ({ label, sections }) => {
  const [chosen, setChosen] = useState<string | null>(() => returnTo);
  const tabs = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  /** Running glide after a tap on a tab: the sections crossed on the way are not selected. */
  const glide = useRef<number | null>(null);
  /** Width the panels were last aligned to. */
  const width = useRef(0);
  const index = Math.max(0, sections.findIndex(section => section.id === chosen));
  const keys = sections.map(section => section.id).join(' ');

  useEffect(() => { returnTo = null; }, []);

  const stopGlide = useCallback(() => {
    if (glide.current === null) return;
    cancelAnimationFrame(glide.current);
    glide.current = null;
    if (track.current) track.current.style.scrollSnapType = '';
  }, []);
  useEffect(() => stopGlide, [stopGlide]);

  // Own frames instead of `behavior: 'smooth'`: the browser drops that one when the track changes height on the way.
  const glideTo = (box: HTMLElement, next: number) => {
    stopGlide();
    const from = box.scrollLeft;
    const to = next * box.clientWidth;
    if (instantly() || Math.abs(from - to) <= 1) { box.scrollTo({ left: to, behavior: 'instant' }); return; }
    box.style.scrollSnapType = 'none';
    const start = performance.now();
    const step = (time: number) => {
      const part = Math.min(1, Math.max(0, (time - start) / GLIDE_MS));
      box.scrollLeft = from + (to - from) * (1 - (1 - part) ** 3);
      if (part < 1) glide.current = requestAnimationFrame(step); else stopGlide();
    };
    glide.current = requestAnimationFrame(step);
  };

  const place = useCallback(() => {
    const box = track.current;
    if (!box || glide.current !== null) return;
    const left = index * box.clientWidth;
    if (Math.round(box.scrollLeft / box.clientWidth) !== index) box.scrollTo({ left, behavior: 'instant' });
  }, [index]);

  // Same section in view when the list of sections changes (the states arrive later).
  useLayoutEffect(place, [place, keys]);

  useLayoutEffect(() => {
    const box = track.current;
    const panel = box?.children[index] as HTMLElement | undefined;
    if (!box || !panel) return;
    width.current = box.clientWidth;
    const align = () => {
      stopGlide();
      width.current = box.clientWidth;
      box.scrollTo({ left: index * width.current, behavior: 'instant' });
    };
    const fit = () => {
      // An open menu may reach below the last row: make room for it instead of cutting it.
      const menu = panel.querySelector('.ui-menu__list');
      const below = menu ? menu.getBoundingClientRect().bottom - panel.getBoundingClientRect().top + 12 : 0;
      box.style.height = `${Math.ceil(Math.max(panel.getBoundingClientRect().height, below))}px`;
      if (box.clientWidth !== width.current) align();
    };
    fit();
    // A turned phone or a resized window moves the track by itself: put the same section back before its scroll event.
    window.addEventListener('resize', align);
    const sizes = new ResizeObserver(fit);
    sizes.observe(panel);
    sizes.observe(box);
    const menus = new MutationObserver(fit);
    menus.observe(panel, { childList: true, subtree: true });
    return () => { window.removeEventListener('resize', align); sizes.disconnect(); menus.disconnect(); };
  }, [index, keys, stopGlide]);

  // The tab in use stays in sight when the row of tabs is wider than the screen.
  useEffect(() => {
    const row = tabs.current;
    const tab = row?.children[index] as HTMLElement | undefined;
    if (!row || !tab) return;
    row.scrollTo({ left: tab.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2, behavior: instantly() ? 'instant' : 'smooth' });
  }, [index, keys]);

  const show = (next: number, focus = false) => {
    const box = track.current;
    if (!box) return;
    setChosen(sections[next].id);
    glideTo(box, next);
    if (focus) (tabs.current?.children[next] as HTMLElement | undefined)?.focus({ preventScroll: true });
  };

  const onScroll = () => {
    const box = track.current;
    // Another width than the last one: not a swipe, the observer is about to align it.
    if (!box || !box.clientWidth || box.clientWidth !== width.current || glide.current !== null) return;
    const next = sections[Math.round(box.scrollLeft / box.clientWidth)];
    if (next && next.id !== sections[index].id) setChosen(next.id);
  };

  /** A finger or the wheel on the track while it glides: arrive at once, then the gesture starts from there. */
  const arrive = () => {
    if (glide.current === null || !track.current) return;
    track.current.scrollTo({ left: index * track.current.clientWidth, behavior: 'instant' });
    stopGlide();
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    const last = sections.length - 1;
    const next = event.key === 'ArrowRight' ? (index === last ? 0 : index + 1)
      : event.key === 'ArrowLeft' ? (index === 0 ? last : index - 1)
        : event.key === 'Home' ? 0 : event.key === 'End' ? last : null;
    if (next === null) return;
    event.preventDefault();
    show(next, true);
  };

  return <div className="home-sections">
    <div className="home-tabs" role="tablist" aria-label={label} ref={tabs} onKeyDown={onKeyDown}>
      {sections.map((section, at) => <button key={section.id} type="button" role="tab" id={`home-tab-${section.id}`} className="home-tab"
        aria-selected={at === index} aria-controls={`home-panel-${section.id}`} tabIndex={at === index ? 0 : -1} onClick={() => show(at)}>
        {section.label}{!!section.count && <>{' '}<span className="home-tab__count" data-late={section.late || undefined}>{section.count}</span></>}
      </button>)}
    </div>
    <div className="home-track" ref={track} onScroll={onScroll} onPointerDown={arrive} onWheel={arrive}>
      {sections.map((section, at) => <div key={section.id} role="tabpanel" id={`home-panel-${section.id}`} className="home-panel"
        aria-labelledby={`home-tab-${section.id}`} tabIndex={at === index ? 0 : -1} {...({ inert: at !== index } as object)}
        onClickCapture={() => { returnTo = section.id; }}>
        <div className="home-panel__card">{section.content}</div>
      </div>)}
    </div>
  </div>;
};

export default HomeSections;
