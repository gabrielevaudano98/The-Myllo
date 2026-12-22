// The real ClientLinkPanel (#57) with the real Data API adapter; the spec mocks auth and RPC.
//   ?theme=dark
import { createRoot } from 'react-dom/client';
import ClientLinkPanel from '../../src/components/ClientLinkPanel';
import { setUserScope } from '../../src/services/offline';
import '../../src/index.css';

if (new URLSearchParams(location.search).get('theme') === 'dark') document.documentElement.classList.add('dark');
const USER = 'fixture-user';

void setUserScope(USER).then(() => createRoot(document.getElementById('root')!).render(
  <main style={{ padding: 16, maxWidth: 640 }}>
    <h1 className="sr-only">Riepilogo del preventivo</h1>
    <h2 className="sr-only">Invio</h2>
    <ClientLinkPanel quoteId="q1" userId={USER} lastSentRevisionId="r2" />
  </main>));
