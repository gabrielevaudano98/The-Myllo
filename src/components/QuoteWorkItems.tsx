import { useId, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, Plus, Trash2 } from 'lucide-react';
import type { WorkItem } from '../../types';
import { NumberInput } from '../../components/ui/NumberInput';
import { money, workLine } from '../domain/quote';

interface QuoteWorkItemsProps {
  workItems: WorkItem[];
  showContext?: boolean;
  onAdd: () => void;
  onChange: (id: string, patch: Partial<WorkItem>) => void;
  onRemove: (id: string) => void;
}

const quantity = new Intl.NumberFormat('it-IT', { maximumSignificantDigits: 21 });
const unitLabel: Record<WorkItem['billing'], string> = {
  fixed: 'Elemento', per_sqm: 'm²', per_hour: 'Ora',
};

export function QuoteWorkItems({ workItems, showContext, onAdd, onChange, onRemove }: QuoteWorkItemsProps) {
  const panelId = useId();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const summaries = useRef(new Map<string, HTMLButtonElement>());
  const descriptions = useRef(new Map<string, HTMLInputElement>());
  const addSnapshot = useRef<Set<string> | null>(null);
  const focusNewId = useRef<string | null>(null);
  const focusAfterRemove = useRef<{ id: string; index: number } | null>(null);
  const deleteTrigger = useRef<HTMLButtonElement | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);

  // Only an explicit Add opens/focuses a new row; a refresh must not steal focus.
  useLayoutEffect(() => {
    if (addSnapshot.current) {
      const previous = addSnapshot.current;
      const added = workItems.find(item => !previous.has(item.id));
      addSnapshot.current = null;
      if (added) {
        focusNewId.current = added.id;
        setExpandedId(added.id);
      }
    }
    const removed = focusAfterRemove.current;
    if (removed && !workItems.some(item => item.id === removed.id)) {
      focusAfterRemove.current = null;
      const next = workItems[removed.index] ?? workItems[removed.index - 1];
      if (next) summaries.current.get(next.id)?.focus();
      else addButton.current?.focus();
    }
  }, [workItems]);

  useLayoutEffect(() => {
    if (focusNewId.current && focusNewId.current === expandedId) {
      descriptions.current.get(focusNewId.current)?.focus();
      focusNewId.current = null;
    }
  }, [expandedId]);

  useLayoutEffect(() => {
    if (pendingDelete && dialog.current && !dialog.current.open) {
      dialog.current.showModal();
      cancelButton.current?.focus();
    }
  }, [pendingDelete]);

  const collapse = (id: string) => {
    // Restore focus before hiding fields, including when using the footer action.
    summaries.current.get(id)?.focus();
    setExpandedId(current => current === id ? null : current);
  };

  const cancelRemove = () => {
    dialog.current?.close();
    setPendingDelete(null);
    deleteTrigger.current?.focus();
    deleteTrigger.current = null;
  };

  const confirmRemove = () => {
    const index = workItems.findIndex(item => item.id === pendingDelete);
    if (index < 0) { cancelRemove(); return; }
    const id = workItems[index].id;
    focusAfterRemove.current = { id, index };
    dialog.current?.close();
    setPendingDelete(null);
    deleteTrigger.current = null;
    setExpandedId(current => current === id ? null : current);
    onRemove(id);
  };
  const deleting = workItems.find(item => item.id === pendingDelete);

  return (
    <section className="book quote-panel quote-work-panel">
      <div className="quote-panel-header">
        <h2>Lavorazioni</h2>
        <button ref={addButton} type="button" className="quiet" onClick={() => {
          addSnapshot.current = new Set(workItems.map(item => item.id));
          onAdd();
        }}><Plus size={18} aria-hidden /> Aggiungi voce</button>
      </div>
      {workItems.length === 0 && <p className="quote-muted">Nessuna lavorazione aggiunta.</p>}
      {workItems.length > 0 && <div className="quote-work-columns" aria-hidden="true">
        <span>Lavorazione</span><span>Quantità</span><span>Unità</span><span>Prezzo unitario</span><span>Importo</span><span />
      </div>}
      <div className="quote-work-list">
        {workItems.map((item, index) => {
          const open = expandedId === item.id;
          const name = item.name?.trim() || 'Nuova lavorazione';
          const context = showContext ? item.title?.trim() : undefined;
          const rowId = `${panelId}-row-${item.id}`;
          const rowName = `voce ${index + 1}`;
          const amount = money(workLine(item).amountCents / 100);
          return <div className="quote-work-item" key={item.id}>
            <button type="button" className="quote-work-toggle" id={`${rowId}-summary`}
              aria-label={`${open ? 'Comprimi' : 'Modifica'} ${rowName}: ${name}, importo ${amount}`}
              aria-expanded={open} aria-controls={`${rowId}-details`}
              ref={node => { if (node) summaries.current.set(item.id, node); else summaries.current.delete(item.id); }}
              onClick={() => open ? collapse(item.id) : setExpandedId(item.id)}>
              <span className="quote-work-name"><strong>{name}</strong>{context && <small>{context}</small>}</span>
              <span className="quote-work-comparison quote-work-quantity">{quantity.format(item.qty ?? 1)}</span>
              <span className="quote-work-comparison">{unitLabel[item.billing]}</span>
              <span className="quote-work-comparison quote-work-price">{money(item.price || 0)}</span>
              <strong className="quote-work-total">{amount}</strong>
              <ChevronDown size={18} className="quote-work-chevron" aria-hidden />
            </button>
            <fieldset className="quote-work-details" id={`${rowId}-details`} hidden={!open}>
              <legend className="sr-only">{rowName}: {name}</legend>
              <div className="quote-work-fields">
                {showContext && <label className="quote-work-description">
                  Oggetto <span className="sr-only">{rowName}</span>
                  <input value={item.title || ''} onChange={event => onChange(item.id, { title: event.target.value })} />
                </label>}
                <label className="quote-work-description">
                  Descrizione <span className="sr-only">{rowName}</span>
                  <input value={item.name || ''} ref={node => { if (node) descriptions.current.set(item.id, node); else descriptions.current.delete(item.id); }}
                    onChange={event => onChange(item.id, { name: event.target.value })} />
                </label>
                <label className="quote-work-unit">
                  Unità di addebito <span className="sr-only">{rowName}</span>
                  <select value={item.billing} onChange={event => onChange(item.id, { billing: event.target.value as WorkItem['billing'] })}>
                    <option value="fixed">Per elemento</option>
                    <option value="per_sqm">Al metro quadrato (m²)</option>
                    <option value="per_hour">All’ora</option>
                  </select>
                </label>
                <label>Prezzo unitario (€) <span className="sr-only">{rowName}</span>
                  <NumberInput value={item.price || 0} onChange={price => onChange(item.id, { price })} />
                </label>
                <label>Quantità <span className="sr-only">{rowName}</span>
                  <NumberInput value={item.qty ?? 1} onChange={qty => onChange(item.id, { qty })} />
                </label>
              </div>
              <div className="quote-work-actions">
                <button type="button" className="quote-work-delete" aria-label={`Elimina ${name}, ${rowName}`} onClick={event => {
                  deleteTrigger.current = event.currentTarget;
                  setPendingDelete(item.id);
                }}><Trash2 size={17} aria-hidden /> Elimina</button>
                <button type="button" className="quote-work-done" onClick={() => collapse(item.id)}>Chiudi dettagli</button>
              </div>
            </fieldset>
          </div>;
        })}
      </div>
      <dialog ref={dialog} className="quote-work-confirm" aria-labelledby={`${panelId}-delete-title`} aria-describedby={`${panelId}-delete-message`}
        onCancel={event => { event.preventDefault(); cancelRemove(); }}>
        <h2 id={`${panelId}-delete-title`}>Elimina lavorazione?</h2>
        <p id={`${panelId}-delete-message`}>La voce «{deleting?.name?.trim() || 'Nuova lavorazione'}» sarà rimossa dal preventivo.</p>
        <div className="quote-work-actions">
          <button ref={cancelButton} type="button" className="quote-work-done" onClick={cancelRemove}>Annulla</button>
          <button type="button" className="quote-work-delete" onClick={confirmRemove}>Elimina</button>
        </div>
      </dialog>
    </section>
  );
}
