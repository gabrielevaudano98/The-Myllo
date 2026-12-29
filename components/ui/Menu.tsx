import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Check, MoreVertical } from 'lucide-react';
import { buttonClass } from './Button';
import '../../src/styles/ui.css';

export interface MenuItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  onSelect?: () => void;
  /** A link instead of an action (tel:, mailto:, a map). */
  href?: string;
  tone?: 'default' | 'danger';
  disabled?: boolean;
  /** Draws a separator before this item (put destructive items last, after a separator). */
  separated?: boolean;
  /** Consecutive items with the same group stand together under this name. */
  group?: string;
  /** One of a set of choices; true = the one in use, shown with a check. */
  checked?: boolean;
}

export interface MenuProps {
  /** Accessible name of the trigger, e.g. "Altre azioni per Maria Rossi". */
  label: string;
  items: MenuItem[];
  /** Visible trigger content; default is a vertical-dots icon only. */
  trigger?: React.ReactNode;
  align?: 'end' | 'start';
  className?: string;
}

/**
 * Overflow/actions menu (APG menu button): Enter/Space/ArrowDown open on the first item,
 * ArrowUp opens on the last, arrows/Home/End move, Escape closes and refocuses the trigger,
 * Tab and outside taps close.
 */
export const Menu: React.FC<MenuProps> = ({ label, items, trigger, align = 'end', className = '' }) => {
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState<'first' | 'last'>('first');
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLElement | null)[]>([]);
  const list = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const enabled = () => itemRefs.current.filter((node): node is HTMLElement => !!node && !(node as HTMLButtonElement).disabled);

  // Opens upwards where there is more room, and scrolls inside when neither side is enough.
  useLayoutEffect(() => {
    const node = list.current;
    const box = button.current?.getBoundingClientRect();
    if (!open || !node || !box) return;
    const nav = parseFloat(getComputedStyle(node).scrollPaddingBottom) || 0;
    const below = window.innerHeight - nav - box.bottom - 12;
    const above = box.top - 12;
    const up = node.scrollHeight > below && above > below;
    node.toggleAttribute('data-up', up);
    node.style.maxBlockSize = `${Math.max(up ? above : below, 160)}px`;
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const list = enabled();
    (start === 'last' ? list[list.length - 1] : list[0])?.focus({ preventScroll: true });
    const onPointer = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [open, start]);

  const close = (refocus = true) => { setOpen(false); if (refocus) button.current?.focus(); };
  const onTriggerKey = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setStart(event.key === 'ArrowUp' ? 'last' : 'first');
      setOpen(true);
    }
  };
  const onListKey = (event: React.KeyboardEvent) => {
    const list = enabled();
    const index = list.indexOf(document.activeElement as HTMLElement);
    const go = (next: number) => { event.preventDefault(); list[(next + list.length) % list.length]?.focus(); };
    if (event.key === 'ArrowDown') go(index + 1);
    else if (event.key === 'ArrowUp') go(index - 1);
    else if (event.key === 'Home') go(0);
    else if (event.key === 'End') go(list.length - 1);
    else if (event.key === 'Escape') { event.preventDefault(); close(); }
    else if (event.key === 'Tab') close(false);
  };

  const entry = (item: MenuItem, index: number) => {
    const props = {
      ref: (node: HTMLElement | null) => { itemRefs.current[index] = node; }, role: item.checked === undefined ? 'menuitem' : 'menuitemradio', 'aria-checked': item.checked, tabIndex: -1,
      className: `ui-menu__item ${item.tone === 'danger' ? 'ui-menu__item--danger' : ''}`,
      onClick: () => { close(); item.onSelect?.(); },
    };
    const content = <>{item.icon && <span aria-hidden="true" className="contents">{item.icon}</span>}{item.label}{item.checked && <Check aria-hidden="true" size={18} className="ui-menu__check" />}</>;
    return <React.Fragment key={item.id}>
      {item.separated && index > 0 && <div role="separator" className="ui-menu__separator" />}
      {item.href ? <a {...props} href={item.href}>{content}</a> : <button {...props} type="button" disabled={item.disabled}>{content}</button>}
    </React.Fragment>;
  };
  const groups: { name?: string; from: number; items: MenuItem[] }[] = [];
  items.forEach((item, index) => {
    const last = groups[groups.length - 1];
    if (last && last.name === item.group) last.items.push(item);
    else groups.push({ name: item.group, from: index, items: [item] });
  });

  return (
    <div ref={root} className={`ui-menu ${align === 'start' ? 'ui-menu--start' : ''} ${className}`}>
      <button ref={button} type="button" aria-label={trigger ? undefined : label} aria-haspopup="menu" aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        className={buttonClass('ghost', 'md', false, trigger ? '' : 'myllo-button--icon')}
        onClick={() => { setStart('first'); setOpen(value => !value); }} onKeyDown={onTriggerKey}>
        {trigger ?? <MoreVertical aria-hidden="true" size={20} />}
      </button>
      {open && (
        <div ref={list} id={menuId} role="menu" aria-label={label} className="ui-menu__list" onKeyDown={onListKey}>
          {groups.map(group => {
            const entries = group.items.map((item, index) => entry(item, group.from + index));
            return group.name ? <div key={group.from} role="group" aria-label={group.name} className="ui-menu__group">
              <div aria-hidden="true" className="ui-menu__heading">{group.name}</div>{entries}
            </div> : <React.Fragment key={group.from}>{entries}</React.Fragment>;
          })}
        </div>
      )}
    </div>
  );
};

export default Menu;
