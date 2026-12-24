import React, { useEffect } from 'react';
import toast from 'react-hot-toast';
import { Loader2 } from 'lucide-react';
import { hasKnownIdentity, useSession } from './contexts/SessionContext';
import { InlineStatus, Button } from '../components/ui';
import { Login } from './pages/Login';
import { errorMessage } from './services/errors';
import { importWithRetry } from './services/chunkRecovery';

const loadWorkspace = () => importWithRetry(() => import('./Workspace'));
const Workspace = React.lazy(loadWorkspace);
// Rare screen, and it needs the offline engine: kept out of the first download too.
const WorkspaceLostNotice = React.lazy(() => importWithRetry(() => import('./components/WorkspaceLostNotice')).then(m => ({ default: m.WorkspaceLostNotice })));
/** Starts the workspace download without waiting for the session (#58 C2); errors surface on use. */
export const preloadWorkspace = () => { void loadWorkspace().catch(() => undefined); };

/**
 * While the first session read is in flight there is nothing to wait for when this device has no
 * verified identity and the address is not a sign-in callback: the sign-in screen paints at once
 * (#58 C2) and gives way to the workspace if the read finds a session. A known identity opens its
 * own local archive meanwhile (SessionContext) or waits; a callback still waits for its answer.
 */
const awaitsSessionRead = () => new URLSearchParams(location.search).has('auth') || hasKnownIdentity();

export const App: React.FC = () => {
  const { userId, workspaceId, lostWorkspaceId, isLoading, sessionError, refreshSession } = useSession();
  // Nothing of the previous account stays outside its workspace: tab title and notifications (#4).
  useEffect(() => userId ? () => { toast.remove(); document.title = 'Myllo · Preventivi'; } : undefined, [userId]);
  const reset = new URLSearchParams(location.search).get('auth') === 'reset';
  if (reset) return <Login />;
  if (isLoading && !userId && awaitsSessionRead()) return <Waiting label="Verifica dell’accesso…" />;
  if (!userId && !sessionError) return <Login />;
  return <>
    {sessionError && <div className="session-banner">
      <InlineStatus tone="warning" live="assertive"
        action={<Button variant="outline" onClick={() => void refreshSession().catch(e => toast.error(errorMessage(e)))}>Riprova</Button>}>
        Non riesco a verificare la sessione. Controlla la connessione.
      </InlineStatus>
    </div>}
    {userId && <React.Suspense fallback={<Waiting label="Apertura dell’archivio…" />}>
      {lostWorkspaceId
        ? <WorkspaceLostNotice key={lostWorkspaceId} userId={userId} workspaceId={lostWorkspaceId} />
        : <Workspace key={`${userId}:${workspaceId}`} />}
    </React.Suspense>}
  </>;
};

export function Waiting({ label }: { label: string }) {
  return <div role="status" className="min-h-screen flex flex-col gap-3 items-center justify-center">
    <Loader2 aria-hidden className="w-8 h-8 animate-spin text-brand-600" />{label}
  </div>;
}

