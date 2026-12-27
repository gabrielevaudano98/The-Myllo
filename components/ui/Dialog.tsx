import React, { useEffect, useId, useLayoutEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { IconButton } from './IconButton';
import { openDialogLayer } from '../../src/navigation/dialogHistory';
import '../../src/styles/ui.css';

const FOCUSABLE = 'a[href],area[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),iframe:not([tabindex="-1"]),[contenteditable="true"],[tabindex]:not([tabindex="-1"])';

export interface DialogProps {
  open: boolean;
  /** Called on Escape, backdrop tap and the close button (when `dismissible`). */
  onClose: () => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  children?: React.ReactNode;
  /** Actions row. Order in markup: secondary first, primary last (primary ends up rightmost/top on mobile). */
  footer?: React.ReactNode;
  /** `sheet` docks to the bottom edge under 600px (thumb reach); centred above.
   *  `side` takes the whole height at the end edge: it moves the page aside where there is room, covers it on tablets, fills the screen of a phone. */
  variant?: 'dialog' | 'sheet' | 'side';
  size?: 'md' | 'wide';
  /** `alertdialog` for confirmations of destructive or irreversible actions. */
  role?: 'dialog' | 'alertdialog';
  /** Element to focus on open. Default: first [data-autofocus], else first control in the body, else the title. */
  initialFocus?: React.RefObject<HTMLElement | null>;
  /** When false, Escape/backdrop do nothing (e.g. while saving). Default true. */
  dismissible?: boolean;
  hideCloseButton?: boolean;
  closeLabel?: string;
  className?: string;
  /** Optional id for the dialog element. */
  id?: string;
}

/**
 * The single accessible modal primitive (#36). Native <dialog> + showModal():
 * top layer, inert background, aria-modal; explicit Tab wrap, Escape, and focus
 * return to the opener (APG dialog pattern).
 */
export const Dialog: React.FC<DialogProps> = ({
  open, onClose, title, description, children, footer, variant = 'dialog', size = 'md', role = 'dialog',
  initialFocus, dismissible = true, hideCloseButton = false, closeLabel = 'Chiudi', className = '', id,
}) => {
  const ref = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const dismissibleRef = useRef(dismissible);
  dismissibleRef.current = dismissible;
  const titleId = useId();
  const descriptionId = useId();

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.open) {
      try { dialog.showModal(); } catch { dialog.setAttribute('open', ''); }
    }
    const target = initialFocus?.current
      || dialog.querySelector<HTMLElement>('[data-autofocus]')
      || bodyRef.current?.querySelector<HTMLElement>(FOCUSABLE)
      || dialog.querySelector<HTMLElement>('.ui-dialog__footer button:not([disabled])')
      || titleRef.current;
    target?.focus();
    return () => {
      if (dialog.open) dialog.close();
      if (opener && opener.isConnected) opener.focus();
    };
    // Runs once per opening: parent re-renders must not move focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Back (hardware, browser, swipe) closes this dialog instead of the screen underneath.
  useEffect(() => {
    if (!open) return;
    return openDialogLayer(() => {
      if (!dismissibleRef.current) return false;
      onCloseRef.current();
      return true;
    });
  }, [open]);

  useEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    const onCancel = (event: Event) => {
      event.preventDefault();
      if (dismissibleRef.current) onCloseRef.current();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (dismissibleRef.current) onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(item => item.offsetParent !== null || item === document.activeElement);
      if (!items.length) { event.preventDefault(); return; }
      const index = items.indexOf(document.activeElement as HTMLElement);
      if (event.shiftKey && index <= 0) { event.preventDefault(); items[items.length - 1].focus(); }
      else if (!event.shiftKey && (index === items.length - 1 || index < 0)) { event.preventDefault(); items[0].focus(); }
    };
    const onClick = (event: MouseEvent) => {
      if (event.target !== dialog || !dismissibleRef.current) return;
      const box = dialog.getBoundingClientRect();
      const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
      if (!inside) onCloseRef.current();
    };
    dialog.addEventListener('cancel', onCancel);
    dialog.addEventListener('keydown', onKeyDown);
    dialog.addEventListener('click', onClick);
    return () => {
      dialog.removeEventListener('cancel', onCancel);
      dialog.removeEventListener('keydown', onKeyDown);
      dialog.removeEventListener('click', onClick);
    };
  }, [open]);

  if (!open) return null;
  const classes = ['ui-dialog', variant !== 'dialog' && `ui-dialog--${variant}`, size === 'wide' && 'ui-dialog--wide', className].filter(Boolean).join(' ');
  return (
    <dialog ref={ref} id={id} role={role === 'alertdialog' ? 'alertdialog' : undefined} aria-modal="true"
      aria-labelledby={titleId} aria-describedby={description ? descriptionId : undefined} className={classes}>
      <header className="ui-dialog__header">
        <div>
          <h2 ref={titleRef} id={titleId} tabIndex={-1} className="ui-dialog__title">{title}</h2>
          {description && <p id={descriptionId} className="ui-dialog__description">{description}</p>}
        </div>
        {!hideCloseButton && <IconButton label={closeLabel} icon={<X size={20} />} className="ui-dialog__close" disabled={!dismissible} onClick={() => onCloseRef.current()} />}
      </header>
      {children && <div ref={bodyRef} className="ui-dialog__body">{children}</div>}
      {footer && <footer className="ui-dialog__footer">{footer}</footer>}
    </dialog>
  );
};

export default Dialog;
