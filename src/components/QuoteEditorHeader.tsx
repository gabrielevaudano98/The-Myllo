import type React from 'react';
import { Menu, type MenuItem } from '../../components/ui';
import { BackLink } from './BackLink';

interface Props {
  backLabel: string;
  onBack: () => void;
  backDisabled?: boolean;
  /** The job title: the document is recognised by the work, not by its number. */
  title: string;
  clientName: string;
  /** «Preventivo 42 del 18/12/2026». */
  reference: string;
  /** Slot `quote-status`. */
  status?: React.ReactNode;
  /** The notes of the impresa about this quote. */
  notes?: React.ReactNode;
  actions: MenuItem[];
  /** Notice about a sent quote being edited. */
  children?: React.ReactNode;
}

/** Compact header shared by the three steps (#134): where Back goes, which job, whose, its state, the rest in one menu. */
export function QuoteEditorHeader({ backLabel, onBack, backDisabled, title, clientName, reference, status, notes, actions, children }: Props) {
  return (
    <header className="quote-editor-header">
      <div className="quote-editor-header__bar">
        <BackLink className="quote-editor-back" label={backLabel} onClick={onBack} disabled={backDisabled} />
        <div className="quote-editor-header__actions">
          {status}
          {notes}
          <Menu label="Altre azioni" items={actions} />
        </div>
      </div>
      <h1 className="quote-editor-title">{title || 'Lavoro senza titolo'}</h1>
      <p className="quote-editor-subject"><strong>{clientName}</strong>{' · '}{reference}</p>
      {children}
    </header>
  );
}

export default QuoteEditorHeader;
