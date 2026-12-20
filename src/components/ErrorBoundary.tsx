import React from 'react';
import { RotateCw, Home as HomeIcon } from 'lucide-react';
import { Button, InlineStatus } from '../../components/ui';
import { ChunkErrorBoundary } from './ChunkErrorBoundary';
import { classifyError } from '../services/errors';
import { logger } from '../services/logger';

const log = logger.child({ area: 'feature-boundary' });

interface Props {
  /** Name of the feature, in the title: «Preventivi non disponibile». */
  feature: string;
  /** Called by «Torna alla Home»; the boundary also resets itself. */
  onHome: () => void;
  children: React.ReactNode;
}
interface State { error: unknown; attempt: number }

/**
 * Per-feature boundary (#47): a crash in one screen never blanks the app. The shell and navigation
 * stay outside it; «Riprova» remounts the feature, «Torna alla Home» leaves it. Drafts live in
 * IndexedDB, so the message says nothing is lost. Lazy-chunk failures are handled by the inner
 * ChunkErrorBoundary (new-version recovery) and never reach this one.
 */
export class FeatureErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null, attempt: 0 };
  static getDerivedStateFromError(error: unknown): Partial<State> { return { error: error ?? new Error('unknown') }; }
  componentDidCatch(error: unknown) {
    // Diagnostics stay local and go through the redacting logger: no raw error objects or stacks.
    log.error('feature_crashed', { feature: this.props.feature, error });
  }
  private retry = () => this.setState(s => ({ error: null, attempt: s.attempt + 1 }));
  private home = () => { this.setState({ error: null, attempt: this.state.attempt + 1 }); this.props.onHome(); };
  render() {
    if (this.state.error === null) {
      return <ChunkErrorBoundary key={this.state.attempt}>{this.props.children}</ChunkErrorBoundary>;
    }
    const { message } = classifyError(this.state.error, true);
    return <div className="max-w-xl mx-auto py-8" data-testid="feature-error">
      <h1 className="text-2xl mb-4" tabIndex={-1}>{this.props.feature}</h1>
      <InlineStatus tone="danger" title={`${this.props.feature} non disponibile`} live="assertive">
        {message} Le bozze salvate sul dispositivo sono al sicuro.
      </InlineStatus>
      <div className="flex flex-wrap gap-2 mt-4">
        <Button iconStart={<RotateCw size={16} aria-hidden />} onClick={this.retry}>Riprova</Button>
        <Button variant="outline" iconStart={<HomeIcon size={16} aria-hidden />} onClick={this.home}>Torna alla Home</Button>
      </div>
    </div>;
  }
}

export default FeatureErrorBoundary;
