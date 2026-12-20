import toast from 'react-hot-toast';
import { Button } from '../../components/ui';

/** Toast with an "Annulla" action for the undo window of a deletion (#50). */
export function showUndoToast(id: string, message: string, onUndo: () => void, duration: number) {
  toast.custom(t => (
    <div role="status" className="myllo-toast flex items-center gap-3 px-3 py-1"
      style={{ opacity: t.visible ? 1 : 0, transition: 'opacity .2s' }}>
      <span className="min-w-0 break-words">{message}</span>
      <Button variant="ghost" className="shrink-0 font-semibold" onClick={() => { onUndo(); toast.dismiss(id); }}>Annulla</Button>
    </div>
  ), { id, duration });
}
