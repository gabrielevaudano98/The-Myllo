import { pendingCount, processQueue } from '../services/offline';
import { useAuth } from '../hooks/useAuth';
import React from 'react';
import { Settings } from 'lucide-react';

export function Brand() {
  return <div className="brand"><img alt="" width="40" height="40" src="/mark.svg"/>Myllo</div>;
}
export function Header({onOpenSettings}: {onOpenSettings: () => void}) {
  const { userId } = useAuth();
  const [online, setOnline] = React.useState(navigator.onLine);
  const [pending, setPending] = React.useState(false);
  const [queueUnknown, setQueueUnknown] = React.useState(false);
  React.useEffect(() => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    function refresh() {
      setOnline(navigator.onLine);
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const count = await pendingCount().catch(() => -1);
        if (!disposed) { setQueueUnknown(count < 0); setPending(count > 0); }
      }, 1200);
    }
    const events = ['online','offline','myllo:queue'];
    events.forEach(name => window.addEventListener(name, refresh));
    refresh();
    return () => {
      disposed = true;
      clearTimeout(timer);
      events.forEach(name => window.removeEventListener(name, refresh));
    };
  }, []);
  return <header className="mast"><div className="line"><Brand/>
    <button className="quiet" onClick={onOpenSettings}><Settings size={19}/>Impostazioni</button>
  </div>
  {(!online || pending || queueUnknown) && <div role="status" className="text-center text-sm px-4 py-2 bg-amber-50 text-amber-950">
    {queueUnknown ? 'Stato della coda offline non disponibile. Ricarica la pagina per riprovare.' : !online ? 'Sei offline. Le modifiche restano su questo dispositivo fino alla riconnessione.' :
      <>Modifiche da sincronizzare. <button className="underline font-semibold" onClick={() => userId && void processQueue(userId).catch(() => setPending(true))}>Riprova</button></>}
  </div>}
  </header>;
}
