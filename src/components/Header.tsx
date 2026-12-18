import { queueStatus, processQueue } from '../services/offline';
import { useAuth } from '../hooks/useAuth';
import React from 'react';
import { Settings, UsersRound, FileText } from 'lucide-react';

export function Brand() {
  return <div className="brand"><img alt="" width="40" height="40" src="/mark.svg"/>Myllo</div>;
}
export type WorkspaceSection = 'clients' | 'quotes' | 'settings';
const sections = [
  { id: 'clients', label: 'Clienti', Icon: UsersRound },
  { id: 'quotes', label: 'Preventivi', Icon: FileText },
  { id: 'settings', label: 'Impostazioni', Icon: Settings },
] as const;
export function Header({ section, onNavigate }: { section: WorkspaceSection; onNavigate?: (section: WorkspaceSection) => void }) {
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
  return <header className="mast workspace-header"><div className="workspace-header-inner"><Brand/>
    {onNavigate ? <nav className="workspace-nav" aria-label="Navigazione principale">
      {sections.map(({ id, label, Icon }) => <button key={id} type="button" aria-current={section === id ? 'page' : undefined} onClick={() => onNavigate(id)}>
        <Icon size={19} aria-hidden="true"/><span>{label}</span>
      </button>)}
    </nav> : <span className="workspace-section">{sections.find(item => item.id === section)?.label}</span>}
  </div>
  {(!online || pending || queueUnknown) && <div role="status" className="text-center text-sm px-4 py-2 bg-amber-50 text-amber-950">
    {queueUnknown ? 'Stato della coda offline non disponibile. Ricarica la pagina per riprovare.' : unsupported ? 'Alcune modifiche richiedono una versione più recente di Myllo. Sono state conservate sul dispositivo.' : !online ? 'Sei offline. Le modifiche restano su questo dispositivo fino alla riconnessione.' :
      <>Modifiche da sincronizzare. <button className="underline font-semibold" onClick={() => userId && void processQueue(userId).catch(() => setPending(true))}>Riprova</button></>}
  </div>}
  </header>;
}
