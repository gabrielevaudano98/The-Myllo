import { Toaster } from 'react-hot-toast';
import ReactDOM from 'react-dom/client';
import './src/index.css';
import { App, preloadWorkspace } from './src/App';
import { SessionProvider } from './src/contexts/SessionContext';
import { readTheme, applyTheme } from './src/utils/theme';
import { registerPwa } from './src/services/pwa';
import { installTruncationTitles } from './src/utils/truncationTitle';
import { installInviteCapture } from './src/services/inviteToken';

// Before anything reads the address: an invitation token leaves it at once (#55).
installInviteCapture();
applyTheme(readTheme());
installTruncationTitles();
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
// The workspace chunk (#58 C2) comes after the first paint: the sign-in screen does not wait for it,
// a signed-in start finds it already loading while the session is verified.
requestAnimationFrame(() => setTimeout(preloadWorkspace, 0));