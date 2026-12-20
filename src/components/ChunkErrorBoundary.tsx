import React from 'react';
import { isChunkLoadError, reloadAlreadyTried, reloadForNewVersion } from '../services/chunkRecovery';

interface State { error: unknown; failedAgain: boolean }

/** Shows a contextual recovery message when a lazy screen fails to load after a new deploy. */
export class ChunkErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { error: null, failedAgain: false };
  static getDerivedStateFromError(error: unknown): State { return { error, failedAgain: false }; }
  private reload = () => {
    if (!reloadForNewVersion()) this.setState({ failedAgain: true });
  };
  render() {
    const { error, failedAgain } = this.state;
    if (error === null) return this.props.children;
    if (!isChunkLoadError(error)) throw error;
    return <div role="alert" className="min-h-screen flex flex-col gap-4 items-center justify-center p-6 text-center">
      <h1 className="text-2xl">È disponibile una nuova versione</h1>
      <p>Myllo è stato aggiornato mentre questa scheda era aperta. Le bozze sono salvate sul dispositivo: aggiorna per continuare.</p>
      {(failedAgain || reloadAlreadyTried()) && <p>Se il problema continua, controlla la connessione e chiudi e riapri Myllo.</p>}
      <button className="action" onClick={this.reload}>Aggiorna</button>
    </div>;
  }
}
