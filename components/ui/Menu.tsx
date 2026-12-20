import React, { useEffect, useId, useRef, useState } from 'react';
import { MoreVertical } from 'lucide-react';
import { buttonClass } from './Button';
import '../../src/styles/ui.css';

export interface MenuItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  onSelect: () => void;
  tone?: 'default' | 'danger';
  disabled?: boolean;
  /** Draws a separator before this item (put destructive items last, after a separator). */
  separated?: boolean;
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
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const menuId = useId();
  const enabled = () => itemRefs.current.filter((node): node is HTMLButtonElement => !!node && !node.disabled);

  useEffect(() => {
    if (!open) return;
    const list = enabled();
    (start === 'last' ? list[list.length - 1] : list[0])?.focus();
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
    const index = list.indexOf(document.activeElement as HTMLButtonElement);
    const go = (next: number) => { event.preventDefault(); list[(next + list.length) % list.length]?.focus(); };
    if (event.key === 'ArrowDown') go(index + 1);
    else if (event.key === 'ArrowUp') go(index - 1);
    else if (event.key === 'Home') go(0);
    else if (event.key === 'End') go(list.length - 1);
    else if (event.key === 'Escape') { event.preventDefault(); close(); }
    else if (event.key === 'Tab') close(false);
  };

  return (
    <div ref={root} className={`ui-menu ${align === 'start' ? 'ui-menu--start' : ''} ${className}`}>
      <button ref={button} type="button" aria-label={trigger ? undefined : label} aria-haspopup="menu" aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        className={buttonClass('ghost', 'md', false, trigger ? '' : 'myllo-button--icon')}
        onClick={() => { setStart('first'); setOpen(value => !value); }} onKeyDown={onTriggerKey}>
        {trigger ?? <MoreVertical aria-hidden="true" size={20} />}
      </button>
      {open && (
        <div id={menuId} role="menu" aria-label={label} className="ui-menu__list" onKeyDown={onListKey}>
          {items.map((item, index) => (
            <React.Fragment key={item.id}>
              {item.separated && index > 0 && <div role="separator" className="ui-menu__separator" />}
              <button ref={node => { itemRefs.current[index] = node; }} type="button" role="menuitem" tabIndex={-1}
                disabled={item.disabled} className={`ui-menu__item ${item.tone === 'danger' ? 'ui-menu__item--danger' : ''}`}
                onClick={() => { close(); item.onSelect(); }}>
                {item.icon && <span aria-hidden="true" className="contents">{item.icon}</span>}
                {item.label}
              </button>
            </React.Fragment>
          ))}
        </div>
      )}
    </div>
  );
};

export default Menu;
