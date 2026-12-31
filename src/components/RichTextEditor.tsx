import React, { useEffect, useId, useState } from 'react';
import { Button } from '../../components/ui';
import { importWithRetry } from '../services/chunkRecovery';
import { logger } from '../services/logger';
import type { RichTextAreaProps } from './richtext/RichTextArea';
import '../styles/rich-text.css';

const DEFAULT_LABEL = 'Descrizione del lavoro';

export interface RichTextEditorProps {
  content: string;
  onChange: (html: string) => void;
  id?: string;
  /** Accessible name of the editing area, e.g. "Contenuto del modulo". */
  label?: string;
  /** Optional instructions, shown under the label and read with the text. */
  hint?: React.ReactNode;
  optional?: boolean;
  placeholder?: string;
  minHeight?: string;
  /** Images this text may hold. 0 = none, and no button. */
  maxImages?: number;
  /** False where the text becomes lines of notes, which have no rule. */
  divider?: boolean;
}

/**
 * The one editor of formatted texts: clauses, reusable texts, final notes and room notes.
 * The engine is loaded on demand; the label and the space it takes are there from the start.
 */
export const RichTextEditor: React.FC<RichTextEditorProps> = ({
  content, onChange, id, label = DEFAULT_LABEL, hint, optional, placeholder, minHeight = '200px', maxImages = 0, divider = true,
}) => {
  const labelId = useId();
  const hintId = useId();
  const [Area, setArea] = useState<React.ComponentType<RichTextAreaProps> | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (Area || failed) return;
    let active = true;
    importWithRetry(() => import('./richtext/RichTextArea')).then(module => { if (active) setArea(() => module.RichTextArea); })
      .catch(error => { logger.warn('rich_text.editor_failed', { error: (error as Error)?.name }); if (active) setFailed(true); });
    return () => { active = false; };
  }, [Area, failed]);
  return (
    <div className="ui-field rich-text">
      {/* A contenteditable element cannot be labelled with htmlFor: a visible label, referenced by its id. */}
      <p className="ui-field__label"><span id={labelId}>{label}</span>{optional && <span className="ui-field__optional">(facoltativo)</span>}</p>
      {hint && <p id={hintId} className="ui-field__hint">{hint}</p>}
      {Area ? <Area id={id} content={content} onChange={onChange} label={label} labelId={labelId} hintId={hint ? hintId : undefined}
        placeholder={placeholder} minHeight={minHeight} maxImages={maxImages} divider={divider} />
        : <div className="rich-text__surface rich-text__surface--waiting" style={{ minHeight }} role="status">
          {failed ? <><span>Per scrivere questo testo serve la rete.</span><Button variant="outline" onClick={() => setFailed(false)}>Riprova</Button></> : <span className="sr-only">Carico il testo…</span>}
        </div>}
    </div>
  );
};
