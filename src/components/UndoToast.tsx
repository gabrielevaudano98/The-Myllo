import { useEffect, useRef } from 'react';
import toast from 'react-hot-toast';
import { Button } from '../../components/ui';

/** Last input modality, tracked once for the page: focus is only moved for keyboard users (#51). */
let keyboardDriven = false;
let tracking = false;
function trackModality() {
  if (tracking || typeof document === 'undefined') return;
  tracking = true;
  document.addEventListener('keydown', () => { keyboardDriven = true; }, true);
  document.addEventListener('pointerdown', () => { keyboardDriven = false; }, true);
}
trackModality();

const focusPage = () => (document.getElementById('workspace-main') ?? document.body).focus({ preventScroll: true });
/** True when focus is ours to move: on the toast button, or lost to <body> because the row it was on is gone. */
const focusIsFree = (button: HTMLElement | null) => {
  const active = document.activeElement;
  return !active || active === document.body || active === button;
};

interface UndoToastProps { id: string; message: string; visible: boolean; onUndo: () => void; returnFocusLabel?: string }

function UndoToastBody({ id, message, visible, onUndo, returnFocusLabel }: UndoToastProps) {
  const button = useRef<HTMLButtonElement>(null);
  const undone = useRef(false);
  useEffect(() => {
    if (!keyboardDriven) return; // pointer/touch: leave focus alone, a later Space/Enter must not hit Annulla
    // Next frame: the confirmation dialog has just closed and restores focus to a row that is now hidden.
    const frame = requestAnimationFrame(() => button.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, []);
  // The toast stays mounted (invisible) while it fades out: hand focus back at once and make the button inert,
  // so a late Enter cannot call onUndo after the window has ended.
  useEffect(() => {
    if (visible || !focusIsFree(button.current)) return;
    // After Annulla the row is back: land on its menu trigger (it may need a frame or two to re-render).
    // After expiry the row is gone: land on the page.
    if (!undone.current || !returnFocusLabel) { focusPage(); return; }
    let tries = 0;
    let frame = 0;
    const land = () => {
      if (!focusIsFree(button.current)) return; // the user moved on while we waited
      const row = Array.from(document.querySelectorAll<HTMLElement>('[aria-label]')).find(el => el.getAttribute('aria-label') === returnFocusLabel);
      // On a phone the row menu is not shown: the row itself takes the focus.
      const target = row && !row.getClientRects().length ? row.closest('li')?.querySelector<HTMLElement>('button') : row;
      if (target) target.focus({ preventScroll: true });
      else if (++tries < 15) frame = requestAnimationFrame(land);
      else focusPage();
    };
    land();
    return () => cancelAnimationFrame(frame);
  }, [visible, returnFocusLabel]);
  return (
    <div role="status" className="myllo-toast flex items-center gap-3 px-3 py-1"
      style={{ opacity: visible ? 1 : 0, transition: 'opacity .2s' }}>
      <span className="min-w-0 break-words" id={`${id}-msg`}>{message}</span>
      <Button ref={button} variant="ghost" disabled={!visible} aria-describedby={`${id}-msg`} className="shrink-0 font-semibold"
        onClick={() => { undone.current = true; onUndo(); toast.dismiss(id); }}>Annulla</Button>
    </div>
  );
}

/**
 * Toast with an "Annulla" action for the undo window of a deletion (#50). For keyboard users focus moves to Annulla
 * and, when the toast ends, returns to the restored row's menu trigger (`returnFocusLabel`) or to the page (#51).
 */
export function showUndoToast(id: string, message: string, onUndo: () => void, duration: number, returnFocusLabel?: string) {
  toast.custom(t => <UndoToastBody id={id} message={message} visible={t.visible} onUndo={onUndo} returnFocusLabel={returnFocusLabel} />, { id, duration });
}
