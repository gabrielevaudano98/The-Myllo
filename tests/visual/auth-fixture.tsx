import { createRoot } from 'react-dom/client';
import { SessionProvider, useSession } from '../../src/contexts/SessionContext';
import { Login } from '../../src/pages/Login';
import '../../src/index.css';

function Gate() {
  const { isLoading, userId } = useSession();
  if (isLoading) return <p>Attendi…</p>;
  return userId ? <h1>Sessione {userId}</h1> : <Login />;
}

createRoot(document.getElementById('root')!).render(<SessionProvider><Gate /></SessionProvider>);
