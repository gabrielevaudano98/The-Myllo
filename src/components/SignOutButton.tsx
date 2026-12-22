import { useState } from 'react';
import { LogOut } from 'lucide-react';
import { Button, Dialog, IconButton } from '../../components/ui';
import { useSession } from '../contexts/SessionContext';
import { announceDiscard, isLeaveBlocked } from '../navigation/useWorkspaceRouter';

const LABEL = 'Esci dall’account';

interface SignOutButtonProps {
  /** `icon`: end of the header; `button`: Account section of Settings. */
  variant: 'icon' | 'button';
  disabled?: boolean;
  className?: string;
}

/** Sign-out, the same everywhere: at once, or after a question when a screen has unsaved changes. */
export function SignOutButton({ variant, disabled, className }: SignOutButtonProps) {
  const { signOut } = useSession();
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<'unsaved' | 'failed' | null>(null);

  const run = async () => {
    setAsk(null);
    setBusy(true);
    // On success the app reloads on the sign-in page.
    try { await signOut(); } catch { setBusy(false); setAsk('failed'); }
  };
  const start = () => { if (isLeaveBlocked()) setAsk('unsaved'); else void run(); };
  const close = () => setAsk(null);

  return (
    <>
      {variant === 'icon'
        ? <IconButton label={LABEL} title="Esci" icon={<LogOut size={18} />} className={className} disabled={disabled || busy} aria-busy={busy || undefined} onClick={start} />
        : <Button variant="outline" className={className} disabled={disabled} loading={busy} iconStart={<LogOut size={18} aria-hidden="true" />} onClick={start}>{LABEL}</Button>}
      <Dialog open={ask === 'unsaved'} onClose={close} role="alertdialog" variant="sheet" title="Uscire senza salvare?"
        description="Le modifiche non salvate in questa schermata andranno perse."
        footer={<>
          <Button variant="outline" data-autofocus onClick={close}>Continua a modificare</Button>
          <Button variant="danger-solid" onClick={() => { announceDiscard(); void run(); }}>Esci senza salvare</Button>
        </>} />
      <Dialog open={ask === 'failed'} onClose={close} role="alertdialog" variant="sheet" title="Non è stato possibile uscire"
        description="Sei ancora dentro il tuo account. Controlla la connessione e riprova."
        footer={<>
          <Button variant="outline" data-autofocus onClick={close}>Chiudi</Button>
          <Button onClick={() => void run()}>Riprova</Button>
        </>} />
    </>
  );
}

export default SignOutButton;
