// Real SessionProvider + Login with a synthetic auth client (see tests/browser/logout.spec.ts). Used for the sign-in -> sign-out E2E (#35).
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { SignOutButton } from '../../src/components/SignOutButton';
import { SessionProvider, useSession } from '../../src/contexts/SessionContext';
import { LEAVE_DISCARD_EVENT } from '../../src/navigation/useWorkspaceRouter';
import { Login } from '../../src/pages/Login';
import '../../src/index.css';

/** A screen with unsaved work: it blocks leaving and notes when the user gives the work up. */
function Draft() {
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    const giveUp = () => sessionStorage.setItem('draft-given-up', 'yes');
    window.addEventListener('beforeunload', warn);
    window.addEventListener(LEAVE_DISCARD_EVENT, giveUp);
    return () => { window.removeEventListener('beforeunload', warn); window.removeEventListener(LEAVE_DISCARD_EVENT, giveUp); };
  }, [dirty]);
  return <button type="button" onClick={() => setDirty(true)}>Modifica</button>;
}

function Gate() {
  const { isLoading, userId } = useSession();
  if (isLoading) return <p>Attendi…</p>;
  return userId
    ? <main><h1>Sessione {userId}</h1><SignOutButton variant="icon" /><Draft /></main>
    : <Login />;
}

createRoot(document.getElementById('root')!).render(<SessionProvider><Gate /></SessionProvider>);
