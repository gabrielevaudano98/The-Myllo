import type React from 'react';
import { MapPin, Pencil } from 'lucide-react';
import { Button, Menu, type MenuItem } from '../../components/ui';
import { BackLink } from './BackLink';
import { HeroArt } from './HeroArt';
import '../styles/clients.css';

interface Props {
  backLabel: string;
  onBack: () => void;
  backDisabled?: boolean;
  /** The job title: the document is recognised by the work, not by its number. */
  title: string;
  clientName: string;
  /** «Preventivo 42 del 18/12/2026». */
  reference: string;
  /** Where the work is; empty when nobody wrote it. */
  place: string;
  /** «Dati del lavoro»: title, place and contacts, edited on the work step. */
  onEditJob: () => void;
  editingJob: boolean;
  /** Slot `quote-status`. */
  status?: React.ReactNode;
  /** The notes of the impresa about this quote. */
  notes?: React.ReactNode;
  actions: MenuItem[];
  /** Notice about a sent quote being edited. */
  children?: React.ReactNode;
}

/** The panel shared by the three steps (#134), in the language of the client sheet: where Back goes, which job, whose, where, its state, the rest in one menu. */
export function QuoteEditorHeader({ backLabel, onBack, backDisabled, title, clientName, reference, place, onEditJob, editingJob, status, notes, actions, children }: Props) {
  return (
    <header className="quote-editor-header">
      <div className="quote-hero">
        <HeroArt />
        <div className="quote-editor-header__bar">
          <BackLink className="quote-editor-back" label={backLabel} onClick={onBack} disabled={backDisabled} />
          <div className="quote-editor-header__actions">
            {status}
            {notes}
            <Menu label="Altre azioni" items={actions} />
          </div>
        </div>
        <h1 className="quote-editor-title" title={title || undefined}>{title || 'Lavoro senza titolo'}</h1>
        <p className="quote-editor-subject spaced"><strong>{clientName}</strong>{' '}<span>{reference}</span></p>
        <div className="quote-job">
          <p className="quote-job__line"><MapPin size={16} aria-hidden /><span>{place || 'Indirizzo del lavoro non indicato'}</span></p>
          <Button id="quote-job-edit" variant="ghost" iconStart={<Pencil size={16} aria-hidden />} aria-expanded={editingJob} onClick={onEditJob}>
            Modifica<span className="sr-only"> i dati del lavoro</span>
          </Button>
        </div>
      </div>
      {children}
    </header>
  );
}

export default QuoteEditorHeader;
