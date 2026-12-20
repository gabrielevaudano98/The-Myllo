import React from 'react';
import { createRoot } from 'react-dom/client';
import { ChunkErrorBoundary } from '../../src/components/ChunkErrorBoundary';
import { importWithRetry } from '../../src/services/chunkRecovery';
import '../../src/index.css';

// Synthetic: the module URL does not exist, as after a deploy that removed old chunks.
const Missing = React.lazy(() => importWithRetry(() => import(/* @vite-ignore */ '/assets/removed-chunk.js?' + Date.now())) as Promise<{ default: React.ComponentType }>);

createRoot(document.getElementById('root')!).render(
  <ChunkErrorBoundary><React.Suspense fallback={<p>Caricamento…</p>}><Missing /></React.Suspense></ChunkErrorBoundary>);
