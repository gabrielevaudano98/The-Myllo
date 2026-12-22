import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { IconButton, TextField } from '../../components/ui';
import { TemplatePreview } from './TemplatePreview';
import { normalizeText } from '../domain/catalog';
import { summarizeContent } from '../domain/templates';
import type { QuoteTemplate } from '../../types';
import '../styles/catalog.css';

/**
 * «Nuovo preventivo da modello» (#54), for the new quote dialog. Choosing a template shows what it
 * holds before creating anything (quoteFromTemplate). No templates, or feature unavailable: nothing.
 */
export interface TemplatePickerProps {
  templates: QuoteTemplate[] | 'loading' | null;
  onUse: (template: QuoteTemplate) => void;
  /** Absent: no delete action (only the Titolare can delete). */
  onRemove?: (template: QuoteTemplate) => void;
}

export function TemplatePicker({ templates, onUse, onRemove }: TemplatePickerProps) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  if (templates === null) return null;
  if (templates === 'loading') return <p className="catalog__muted" role="status">Carico i modelli…</p>;
  if (!templates.length) return null;
  const chosen = templates.find(template => template.id === selected);
  if (chosen) {
    return (
      <section className="catalog__preview" aria-label={`Modello ${chosen.name}`}>
        <h3>{chosen.name}</h3>
        <TemplatePreview content={chosen.content} confirmLabel="Usa questo modello" onConfirm={() => onUse(chosen)} onCancel={() => setSelected(null)} />
      </section>
    );
  }
  const needle = normalizeText(query);
  const visible = templates.filter(template => normalizeText(template.name).includes(needle)).sort((a, b) => a.name.localeCompare(b.name, 'it'));
  return (
    <section className="catalog__preview" aria-label="Modelli">
      {templates.length > 5 && <TextField label="Cerca tra i modelli" type="search" value={query} onChange={event => setQuery(event.target.value)} />}
      <ul className="catalog__list">
        {visible.map(template => {
          const summary = summarizeContent(template.content);
          return (
            <li key={template.id} style={{ display: 'flex' }}>
              <button type="button" className="catalog-row" onClick={() => setSelected(template.id)}>
                <span className="catalog-row__text">
                  <span>{template.name}</span>
                  <span className="catalog-row__meta">{[...summary.rooms, ...summary.works].slice(0, 3).join(', ')}</span>
                </span>
              </button>
              {onRemove && <IconButton variant="ghost" label={`Elimina il modello ${template.name}`} icon={<Trash2 size={18} aria-hidden="true" />} onClick={() => onRemove(template)} />}
            </li>
          );
        })}
      </ul>
      {!visible.length && <p className="catalog__muted" role="status">Nessun modello con questo nome.</p>}
    </section>
  );
}

export default TemplatePicker;
