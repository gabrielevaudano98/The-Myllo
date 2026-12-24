// «Modelli» in «I miei prezzi» (#54): the saved templates, renamed or deleted by the Titolare.
// Presentational: data and permissions come from useQuoteTemplates (see CatalogScreen).
import { useState } from 'react';
import { Button, Dialog, InlineStatus, TextField } from '../../components/ui';
import { summarizeContent, templateNameError, TEMPLATE_NAME_MAX } from '../domain/templates';
import { logger } from '../services/logger';
import { TemplateStarters } from './TemplateStarters';
import { QuoteType, type QuoteTemplate } from '../../types';
import '../styles/catalog.css';

export interface TemplateManagerProps {
  templates: QuoteTemplate[];
  state: 'loading' | 'ready' | 'unavailable' | 'unknown';
  fresh: boolean;
  /** Absent: the role does not allow it (only the Titolare renames and deletes). */
  onRename?: (template: QuoteTemplate, name: string) => Promise<unknown>;
  onRemove?: (template: QuoteTemplate) => Promise<void>;
  /** «Modelli pronti per mestiere» (#54 C2), offered while there are no templates. Absent: not offered. */
  onAddStarter?: (template: QuoteTemplate) => Promise<void>;
}

const TYPE_LABEL: Record<QuoteType, string> = { [QuoteType.INTERNI]: 'Interni', [QuoteType.ESTERNI]: 'Esterni', [QuoteType.GENERICA]: 'Lavori' };

function TemplateForm({ template, others, onRename, onRemove, onClose }: {
  template: QuoteTemplate; others: QuoteTemplate[];
  onRename: NonNullable<TemplateManagerProps['onRename']>; onRemove?: TemplateManagerProps['onRemove']; onClose: () => void;
}) {
  const [name, setName] = useState(template.name);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true); setFailed(false);
    try { await action(); onClose(); } catch (cause) { logger.warn('TEMPLATE_CHANGE_FAILED', { error: (cause as Error)?.name }); setFailed(true); setBusy(false); }
  };
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (name.trim() === template.name) { onClose(); return; }
    const found = templateNameError(name, others);
    setError(found);
    if (!found) void run(() => onRename(template, name));
  };
  return (
    <form className="catalog__form" onSubmit={submit} noValidate>
      <TextField label="Nome del modello" value={name} maxLength={TEMPLATE_NAME_MAX} error={error ?? undefined}
        onChange={event => { setName(event.target.value); setError(null); }} />
      <p className="catalog__muted">I preventivi già creati da questo modello non cambiano.</p>
      {failed && <InlineStatus tone="danger">Non è stato possibile salvare su questo dispositivo. Riprova.</InlineStatus>}
      <div className="catalog__actions">
        <Button type="submit" loading={busy}>Salva</Button>
        <Button variant="outline" onClick={onClose}>Annulla</Button>
        {onRemove && (confirming
          ? <Button variant="danger-solid" disabled={busy} onClick={() => { void run(() => onRemove(template)); }}>Sì, elimina</Button>
          : <Button variant="danger" disabled={busy} onClick={() => setConfirming(true)}>Elimina modello</Button>)}
      </div>
    </form>
  );
}

export function TemplateManager({ templates, state, fresh, onRename, onRemove, onAddStarter }: TemplateManagerProps) {
  const [editing, setEditing] = useState<QuoteTemplate | null>(null);
  // Once offered (no templates yet), the starters stay until the screen is left: several can be added.
  const [showStarters, setShowStarters] = useState(false);
  if (state === 'ready' && !templates.length && !showStarters) setShowStarters(true);
  if (state === 'unavailable') return null;
  const manage = !!onRename;
  const sorted = [...templates].sort((a, b) => a.name.localeCompare(b.name, 'it'));
  return (
    <section className="catalog__group" aria-labelledby="catalog-templates-title">
      <h2 id="catalog-templates-title">Modelli</h2>
      <p className="catalog__muted">Preventivi salvati come punto di partenza. Li usi da Nuovo preventivo › Da modello.</p>
      {state === 'loading' && <p className="catalog__muted" role="status">Carico i modelli…</p>}
      {state === 'unknown' && <InlineStatus tone="offline">I modelli si vedono quando torni online.</InlineStatus>}
      {state === 'ready' && !fresh && templates.length > 0 && <InlineStatus tone="offline">Sei senza rete: le modifiche partono alla connessione.</InlineStatus>}
      {state === 'ready' && !templates.length && (
        <p className="catalog__muted">Non hai ancora modelli. Nel riepilogo di un preventivo tocca «Salva come modello».</p>
      )}
      {showStarters && onAddStarter && <TemplateStarters taken={templates.map(t => t.name)} onAdd={onAddStarter} />}
      {state === 'ready' && templates.length > 0 && (
        <>
          <ul className="catalog__list">
            {sorted.map(template => {
              const summary = summarizeContent(template.content);
              const meta = [TYPE_LABEL[template.quoteType] ?? 'Lavori', ...summary.rooms, ...summary.works].slice(0, 4).join(' · ');
              const text = <span className="catalog-row__text"><span>{template.name}</span><span className="catalog-row__meta">{meta}</span></span>;
              return (
                <li key={template.id}>
                  {manage
                    ? <button type="button" className="catalog-row" onClick={() => setEditing(template)}>{text}</button>
                    : <div className="catalog-row">{text}</div>}
                </li>
              );
            })}
          </ul>
          {!manage && <p className="catalog__muted">Solo il titolare può rinominare o eliminare i modelli.</p>}
        </>
      )}
      <Dialog open={editing !== null} onClose={() => setEditing(null)} title="Modello" variant="sheet">
        {editing && onRename && <TemplateForm key={editing.id} template={editing} others={templates.filter(other => other.id !== editing.id)}
          onRename={onRename} onRemove={onRemove} onClose={() => setEditing(null)} />}
      </Dialog>
    </section>
  );
}

export default TemplateManager;
