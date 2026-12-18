import { Plus, Trash2 } from 'lucide-react';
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

export function QuoteWorkItems({ workItems, showContext, onAdd, onChange, onRemove }: QuoteWorkItemsProps) {
  return (
    <section className="book quote-panel">
      <div className="quote-panel-header">
        <h2>Lavorazioni</h2>
        <button type="button" className="quiet" onClick={onAdd}><Plus size={18} aria-hidden /> Aggiungi voce</button>
      </div>
      {workItems.length === 0 && <p className="quote-muted">Nessuna lavorazione aggiunta.</p>}
      <div className="quote-work-list">
        {workItems.map(item => (
          <fieldset className="quote-work-item" key={item.id}>
            <legend className="sr-only">{item.name || 'Nuova lavorazione'}</legend>
            {showContext && <label className="quote-work-description">
              Oggetto <input value={item.title || ''} onChange={event => onChange(item.id, { title: event.target.value })} />
            </label>}
            <label className="quote-work-description">
              Descrizione <input value={item.name} onChange={event => onChange(item.id, { name: event.target.value })} />
            </label>
            <label>
              Unità di addebito
              <select value={item.billing} onChange={event => onChange(item.id, { billing: event.target.value as WorkItem['billing'] })}>
                <option value="fixed">Per elemento</option>
                <option value="per_sqm">Al metro quadrato (m²)</option>
                <option value="per_hour">All’ora</option>
              </select>
            </label>
            <label>Prezzo unitario (€)<NumberInput value={item.price || 0} onChange={price => onChange(item.id, { price })} /></label>
            <label>Quantità<NumberInput value={item.qty ?? 1} onChange={qty => onChange(item.id, { qty })} /></label>
            <div className="quote-work-amount">
              <div><small>Importo</small><strong>{money(workLine(item).amountCents / 100)}</strong></div>
              <button type="button" className="quote-icon" aria-label={`Elimina ${item.name || 'lavorazione'}`} onClick={() => onRemove(item.id)}><Trash2 size={18} aria-hidden /></button>
            </div>
          </fieldset>
        ))}
      </div>
    </section>
  );
}
