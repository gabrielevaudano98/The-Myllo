import React from 'react';
import { createRoot } from 'react-dom/client';
import { FeatureErrorBoundary } from '../../src/components/ErrorBoundary';
import '../../src/index.css';

// Synthetic: the feature crashes while `?crash=always` or until window.__fix().
const mode = new URLSearchParams(location.search).get('crash');
// The test calls window.__fix() (the "cause" goes away) before pressing «Riprova».
let fixed = false;
(window as unknown as { __fix: () => void }).__fix = () => { fixed = true; };
const Feature: React.FC = () => {
  if (mode === 'always' || !fixed) throw new Error('synthetic render crash');
  return <p>Preventivi funzionanti</p>;
};

const App = () => {
  const [home, setHome] = React.useState(false);
  return <div>
    <nav aria-label="Navigazione"><span>Shell sempre visibile</span></nav>
    {home ? <h1>Home</h1> : <FeatureErrorBoundary feature="Preventivi" onHome={() => setHome(true)}><Feature /></FeatureErrorBoundary>}
  </div>;
};
createRoot(document.getElementById('root')!).render(<App />);
