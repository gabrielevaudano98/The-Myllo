import { Toaster } from 'react-hot-toast';
import ReactDOM from 'react-dom/client';
import './src/index.css';
import { App } from './src/App';
import { SessionProvider } from './src/contexts/SessionContext';
import { readTheme, applyTheme } from './src/utils/theme';
// 0.0.4 outbox operations (P1-C): finalizeQuote / transitionQuote, registered before any replay.
import './src/services/outbox/revisionOps';
// Price list and template operations (#53, #54), also needed before any replay.
import './src/services/outbox/catalogOps';
// «Ricordami di richiamare» (#64).
import './src/services/outbox/followUpOps';
// Customer links queued from «Copia link» / WhatsApp (#57).
import './src/services/outbox/shareOps';
import { registerPwa } from './src/services/pwa';
import { installInviteCapture } from './src/services/inviteToken';

// Before anything reads the address: an invitation token leaves it at once (#55).
installInviteCapture();
applyTheme(readTheme());
// Offline shell and install prompt (#70): production builds only, never in the native app.
if (import.meta.env.PROD) registerPwa();

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <SessionProvider>
    <App />
    <Toaster
      position="bottom-center"
      containerStyle={{ bottom: 'calc(16px + var(--app-toast-bottom, env(safe-area-inset-bottom, 0px)))' }}
      toastOptions={{ className: 'myllo-toast', duration: 4000, success: { iconTheme: { primary: 'var(--color-success)', secondary: 'var(--color-surface)' } }, error: { duration: 6000, iconTheme: { primary: 'var(--color-danger)', secondary: 'var(--color-surface)' } } }}
    />
  </SessionProvider>
);