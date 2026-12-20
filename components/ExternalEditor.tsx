import React, { useState } from 'react';
import { WorkItem } from '../types';
import { QuoteWorkItems } from '../src/components/QuoteWorkItems';
import { NumberInput } from './ui/NumberInput';
import { decideItemUpdate, qtyError } from '../src/domain/workItemUnit';

interface Props {
  externalArea?: number;
  workItems?: WorkItem[];
  setExternalArea: (n: number) => void;
  setWorkItems: (items: WorkItem[]) => void;
}

export const ExternalEditor: React.FC<Props> = ({ externalArea = 0, workItems = [], setExternalArea, setWorkItems }) => {
  const addItem = () => {
    const id = Math.random().toString(36).substr(2,9);
    setWorkItems([...workItems, { 
      id, 
      name: '', 
      price: 0, 
      billing: 'per_sqm', 
      qty: externalArea ?? 1 
    }]);
  };

  const [pending, setPending] = useState<{ id: string; item: WorkItem; from: number; to: number } | null>(null);

  const replaceItem = (item: WorkItem) => setWorkItems(workItems.map(w => (w.id === item.id ? item : w)));

  const updateItem = (id: string, patch: Partial<WorkItem>) => {
    const current = workItems.find(w => w.id === id);
    if (!current) return;
    const decision = decideItemUpdate(current, patch, externalArea ?? 0);
    if (decision.action === 'confirm') setPending({ id, item: decision.item, from: decision.from, to: decision.to });
    else replaceItem(decision.item);
  };

  const invalidItems = workItems.map((w, i) => ({ w, i, error: qtyError(w) })).filter(x => x.error);

  const removeItem = (id: string) => {
    setWorkItems(workItems.filter(w => w.id !== id));
  };

  return (
    <div className="quote-stack">
      <section className="book quote-panel">
        <h2>Superficie esterna</h2>
        <label className="quote-area">
          Superficie totale (m²)
          <NumberInput value={externalArea} onChange={setExternalArea} />
        </label>
      </section>
      {invalidItems.map(({ w, i, error }) => <p key={w.id} role="alert" className="quote-muted">Voce {i + 1}: {error}</p>)}
      {pending && <div role="alertdialog" aria-labelledby="unit-confirm-title" aria-describedby="unit-confirm-msg" className="book quote-panel">
        <h2 id="unit-confirm-title">Cambiare unità?</h2>
        <p id="unit-confirm-msg">Passando al metro quadrato la quantità cambierà da {pending.from} a {pending.to} (superficie esterna). Vuoi sostituirla?</p>
        <div className="quote-work-actions">
          <button type="button" className="quote-work-done" autoFocus onClick={() => setPending(null)}>Annulla</button>
          <button type="button" className="quote-work-delete" onClick={() => { replaceItem(pending.item); setPending(null); }}>Sostituisci quantità</button>
        </div>
      </div>}
      <QuoteWorkItems workItems={workItems} onAdd={addItem} onChange={updateItem} onRemove={removeItem} />
    </div>
  );
};

export default ExternalEditor;