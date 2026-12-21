import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';

export interface SettingsNavItem { id: string; label: string; icon: LucideIcon; unsaved?: boolean }
export interface SettingsNavGroup { label: string; items: SettingsNavItem[] }

/** Distance from the top of the window at which a section becomes the current one. */
const READING_LINE = 160;

function currentSection(ids: string[]): string {
  const doc = document.documentElement;
  if (window.scrollY > 0 && window.scrollY + window.innerHeight >= doc.scrollHeight - 2) return ids[ids.length - 1];
  let current = ids[0];
  for (const id of ids) {
    const element = document.getElementById(id);
    if (element && element.getBoundingClientRect().top <= READING_LINE) current = id;
  }
  return current;
}

/**
 * Section navigation of Settings (#188): sticky sidebar from 980px, sticky horizontal bar below.
 * It scrolls on its own when it does not fit and always keeps the current section in view.
 * Links move scroll and focus only: the hash belongs to the workspace router.
 */
export const SettingsNav: React.FC<{ groups: SettingsNavGroup[] }> = ({ groups }) => {
  const key = groups.flatMap(group => group.items.map(item => item.id)).join(' ');
  const [active, setActive] = useState(() => key.split(' ')[0]);
  const nav = useRef<HTMLElement>(null);
  // A chosen section stays current even when the page is too short to bring it to the top.
  const chosen = useRef(false);

  useEffect(() => {
    const ids = key.split(' ');
    let frame = 0;
    const update = () => { frame = 0; if (!chosen.current) setActive(currentSection(ids)); };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    const release = (event: Event) => {
      if (event.target instanceof Node && nav.current?.contains(event.target)) return;
      chosen.current = false;
    };
    const releaseOn = ['wheel', 'touchmove', 'pointerdown', 'keydown'] as const;
    schedule();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    for (const type of releaseOn) window.addEventListener(type, release, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      for (const type of releaseOn) window.removeEventListener(type, release);
    };
  }, [key]);

  // Scroll only the navigation, never the page.
  useEffect(() => {
    const box = nav.current;
    const link = box?.querySelector<HTMLElement>('[aria-current]');
    if (!box || !link) return;
    const hidden = link.offsetLeft < box.scrollLeft || link.offsetLeft + link.offsetWidth > box.scrollLeft + box.clientWidth
      || link.offsetTop < box.scrollTop || link.offsetTop + link.offsetHeight > box.scrollTop + box.clientHeight;
    if (hidden) box.scrollTo({ left: link.offsetLeft - (box.clientWidth - link.offsetWidth) / 2, top: link.offsetTop - (box.clientHeight - link.offsetHeight) / 2 });
  }, [active]);

  const open = useCallback((event: React.MouseEvent, id: string) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    const section = document.getElementById(id);
    if (!section) return;
    chosen.current = true;
    setActive(id);
    section.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    // The heading, or the disclosure button of a section titled by it (Sicurezza).
    const target = section.querySelector<HTMLElement>('h2, button') ?? section;
    if (target.tabIndex < 0) target.tabIndex = -1;
    target.focus({ preventScroll: true });
  }, []);

  return (
    <nav ref={nav} className="settings-index" aria-label="Sezioni delle impostazioni">
      {groups.map((group, index) => (
        <div key={group.label} className="settings-index__group">
          <p id={`settings-group-${index}`} className="settings-index__label">{group.label}</p>
          <ul aria-labelledby={`settings-group-${index}`}>
            {group.items.map(({ id, label, icon: Icon, unsaved }) => (
              <li key={id}>
                <a href={`#${id}`} aria-current={active === id ? 'location' : undefined} onClick={event => open(event, id)}>
                  <Icon size={18} aria-hidden="true" />
                  <span>{label}</span>
                  {unsaved && <span className="settings-index__dot"><span className="sr-only">(da salvare)</span></span>}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
};

export default SettingsNav;
