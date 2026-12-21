import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { Button, InlineStatus } from '../../components/ui';
import { useAuth } from '../hooks/useAuth';
import { parseHash } from '../navigation/routes';
import { withOfflineTransaction } from '../services/offline';
import { getPreference, setPreference } from '../services/preferences';
import { getPwaState, isIos, isNativeShell, isStandalone, promptInstall, subscribePwa } from '../services/pwa';

const DISMISSED = 'myllo:install-guide-dismissed';
// Never over a form or the editor: only where the user is looking for the next thing to do.
const CALM = new Set(['home', 'clients', 'quotes', 'client']);
const calmScreen = () => CALM.has(parseHash(window.location.hash)?.name ?? 'home');

async function quoteCount(userId: string): Promise<number> {
  const result = await withOfflineTransaction(userId, ['quotes'], 'readonly', tx => {
    const found = { count: 0 };
    const read = tx.objectStore('quotes').count();
    read.onsuccess = () => { found.count = read.result; };
    return found;
  });
  return result.count;
}

/** «Add to home screen», offered once the first quote exists. */
export const InstallGuide: React.FC = () => {
  const { canPrompt, installed } = useSyncExternalStore(subscribePwa, getPwaState);
  const { userId } = useAuth();
  const [dismissed, setDismissed] = useState(() => getPreference(DISMISSED) === '1');
  const [hasQuote, setHasQuote] = useState(false);
  const ios = isIos();
  const offered = !dismissed && !installed && (ios || canPrompt) && !isStandalone() && !isNativeShell();

  useEffect(() => {
    if (!offered || !userId || hasQuote) return;
    let active = true;
    const check = () => void quoteCount(userId).then(count => { if (active && count > 0) setHasQuote(true); }).catch(() => {});
    check();
    // Local writes and the first download of the archive both pass through these.
    const events = ['myllo:queue', 'myllo:records-changed', 'hashchange'];
    events.forEach(name => window.addEventListener(name, check));
    return () => { active = false; events.forEach(name => window.removeEventListener(name, check)); };
  }, [offered, userId, hasQuote]);

  // The router re-renders the layout on every navigation, so reading the hash here is current.
  if (!offered || !hasQuote || !calmScreen()) return null;
  const dismiss = () => { setPreference(DISMISSED, '1'); setDismissed(true); };

  return <div className="mx-auto w-full max-w-5xl px-4 pt-3" data-pwa="install">
    <InlineStatus tone="info" title="Tieni Myllo sul telefono" live="off"
      action={<div className="flex flex-wrap gap-2">
        {!ios && <Button variant="outline" onClick={() => void promptInstall()}>Installa</Button>}
        <Button variant="ghost" onClick={dismiss}>Non ora</Button>
      </div>}>
      {ios
        ? 'Tocca Condividi e poi «Aggiungi a Home». Dall’icona dovrai accedere di nuovo: prima controlla che tutto sia sincronizzato.'
        : 'Si apre dall’icona, anche in cantiere con poca rete.'}
    </InlineStatus>
  </div>;
};
