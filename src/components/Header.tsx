import { queueStatus, processQueue } from '../services/offline';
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
  const [unsupported, setUnsupported] = React.useState(false);
  React.useEffect(() => {
    let disposed = false;
    let revision = 0;
    function refresh() {
      setOnline(navigator.onLine);
      const current = ++revision;
      void (async () => {
        const status = await queueStatus(userId).catch(() => null);
        if (!disposed && current === revision) {
          setQueueUnknown(!status);
          setPending(Boolean(status?.count));
          setUnsupported(Boolean(status?.hasUnsupportedOperation));
        }
      })();
    }
    const events = ['online','offline','myllo:queue'];
    events.forEach(name => window.addEventListener(name, refresh));
    refresh();
    return () => {
      disposed = true;
      events.forEach(name => window.removeEventListener(name, refresh));
    };
  }, [userId]);
  return <header className="mast"><div className="line"><Brand/>
    <button className="quiet" onClick={onOpenSettings}><Settings size={19}/>Impostazioni</button>
  </div>
  {(!online || pending || queueUnknown) && <div role="status" className="text-center text-sm px-4 py-2 bg-amber-50 text-amber-950">
    {queueUnknown ? 'Stato della coda offline non disponibile. Ricarica la pagina per riprovare.' : unsupported ? 'Alcune modifiche richiedono una versione più recente di Myllo. Sono state conservate sul dispositivo.' : !online ? 'Sei offline. Le modifiche restano su questo dispositivo fino alla riconnessione.' :
      <>Modifiche da sincronizzare. <button className="underline font-semibold" onClick={() => userId && void processQueue(userId).catch(() => setPending(true))}>Riprova</button></>}
  </div>}
  </header>;
}
