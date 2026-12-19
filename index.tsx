import { Toaster } from 'react-hot-toast';
import ReactDOM from 'react-dom/client';
import './src/index.css';
import { App } from './src/App';
import { SessionProvider } from './src/contexts/SessionContext';
import { readTheme, applyTheme } from './src/utils/theme';

applyTheme(readTheme());

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <SessionProvider>
    <App />
    <Toaster position="bottom-center" />
  </SessionProvider>
);