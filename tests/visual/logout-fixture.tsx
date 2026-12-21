// Real SessionProvider + Login with a synthetic auth client (see tests/browser/logout.spec.ts). Used for the sign-in -> sign-out E2E (#35).
import { createRoot } from 'react-dom/client';
import { SessionProvider, useSession } from '../../src/contexts/SessionContext';
import { Login } from '../../src/pages/Login';
import '../../src/index.css';

function Gate() {
  const { isLoading, userId, signOut } = useSession();
  if (isLoading) return <p>Attendi…</p>;
  return userId
    ? <main><h1>Sessione {userId}</h1><button type="button" onClick={() => void signOut()}>Esci dall’account</button></main>
    : <Login />;
}

createRoot(document.getElementById('root')!).render(<SessionProvider><Gate /></SessionProvider>);
