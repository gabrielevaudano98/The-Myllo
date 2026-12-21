import { useEffect, useRef } from 'react';
import toast from 'react-hot-toast';
import { Button } from '../../components/ui';

/** Where focus lands when the undo toast goes away and it still held focus (#51). */
const focusFallback = () => document.getElementById('workspace-main') ?? document.body;

function UndoToastBody({ id, message, visible, onUndo }: { id: string; message: string; visible: boolean; onUndo: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // Next frame: the confirmation dialog has just closed and restores focus to a row that is now hidden.
    const frame = requestAnimationFrame(() => button.current?.focus({ preventScroll: true }));
    return () => {
      cancelAnimationFrame(frame);
      // The toast is leaving. Only move focus if it was ours (or lost to <body>): never steal it from where the user went.
      const active = document.activeElement;
      if (!active || active === document.body || active === button.current) focusFallback().focus({ preventScroll: true });
    };
  }, []);
  // The toast stays mounted (invisible) while it fades out: hand focus back now and make the button inert,
  // so a late Enter cannot call onUndo after the window has ended.
  useEffect(() => {
    if (visible) return;
    const active = document.activeElement;
    if (!active || active === document.body || active === button.current) focusFallback().focus({ preventScroll: true });
  }, [visible]);
  return (
    <div role="status" className="myllo-toast flex items-center gap-3 px-3 py-1"
      style={{ opacity: visible ? 1 : 0, transition: 'opacity .2s' }}>
      <span className="min-w-0 break-words">{message}</span>
      <Button ref={button} variant="ghost" disabled={!visible} className="shrink-0 font-semibold" onClick={() => { onUndo(); toast.dismiss(id); }}>Annulla</Button>
    </div>
  );
}

/** Toast with an "Annulla" action for the undo window of a deletion (#50). Keyboard focus moves to Annulla and returns to the page when the toast ends (#51). */
export function showUndoToast(id: string, message: string, onUndo: () => void, duration: number) {
  toast.custom(t => <UndoToastBody id={id} message={message} visible={t.visible} onUndo={onUndo} />, { id, duration });
}
