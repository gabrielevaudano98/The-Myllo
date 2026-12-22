import { useState } from 'react';
import { Building2, Check } from 'lucide-react';
import { Button, Dialog } from '../../components/ui';
import '../styles/collaborators.css';

export interface WorkspaceOption { id: string; name: string; active: boolean; pendingChanges: number }

export interface WorkspaceMenuProps {
  /** Renders only with two or more. */
  workspaces: WorkspaceOption[];
  onSwitch: (id: string) => void;
}

/** «Cambia impresa», an entry of the profile menu (never a selector in the top bar). */
export function WorkspaceMenu({ workspaces, onSwitch }: WorkspaceMenuProps) {
  const [open, setOpen] = useState(false);
  const [next, setNext] = useState<WorkspaceOption | null>(null);
  if (workspaces.length < 2) return null;
  const current = workspaces.find(w => w.active);
  const pending = current?.pendingChanges ?? 0;

  const close = () => { setOpen(false); setNext(null); };
  const go = (id: string) => { close(); onSwitch(id); };
  const choose = (option: WorkspaceOption) => {
    if (option.active) close();
    else if (pending > 0) setNext(option);
    else go(option.id);
  };

  return (
    <>
      <Button variant="ghost" iconStart={<Building2 size={18} aria-hidden="true" />} aria-haspopup="dialog" onClick={() => setOpen(true)}>Cambia impresa</Button>
      {open && (
        <Dialog open variant="sheet" title={next ? `Passare a «${next.name}»?` : 'Cambia impresa'} onClose={close}
          footer={next ? <>
            <Button variant="outline" data-autofocus onClick={() => setNext(null)}>Annulla</Button>
            <Button onClick={() => go(next.id)}>Cambia impresa</Button>
          </> : undefined}>
          {next ? (
            <p>{pending === 1 ? 'C’è 1 modifica' : `Ci sono ${pending} modifiche`} di «{current?.name}» non ancora sincronizzat{pending === 1 ? 'a' : 'e'}. {pending === 1 ? 'Resta' : 'Restano'} su questo dispositivo e {pending === 1 ? 'si invia' : 'si inviano'} quando torni in quell’impresa.</p>
          ) : (
            <ul className="collaborators__list">
              {workspaces.map(option => (
                <li key={option.id}>
                  <Button variant="ghost" fullWidth aria-current={option.active ? 'true' : undefined} className="collaborators__choice"
                    onClick={() => choose(option)} iconEnd={option.active ? <Check size={18} aria-hidden="true" /> : undefined}>
                    {option.name}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Dialog>
      )}
    </>
  );
}
