import React, { useState } from 'react';
import { WorkItem } from '../types';
import { QuoteWorkItems } from '../src/components/QuoteWorkItems';
import { NumberInput } from './ui/NumberInput';
import { ConfirmationModal } from './ConfirmationModal';

interface Props {
  externalArea?: number;
  workItems?: WorkItem[];
  setExternalArea: (n: number) => void;
  setWorkItems: (items: WorkItem[]) => void;
}

export const ExternalEditor: React.FC<Props> = ({ externalArea = 0, workItems = [], setExternalArea, setWorkItems }) => {
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);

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

  const updateItem = (id: string, patch: Partial<WorkItem>) => {
    setWorkItems(workItems.map(w => {
      if (w.id !== id) return w;
      const newItem = { ...w, ...patch };
      if (patch.billing === 'per_sqm') newItem.qty = externalArea ?? 1;
      if (typeof newItem.qty !== 'number' || isNaN(newItem.qty) || newItem.qty < 0) newItem.qty = 1;
      return newItem;
    }));
  };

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
      <QuoteWorkItems workItems={workItems} onAdd={addItem} onChange={updateItem} onRemove={setConfirmRemove} />
      <ConfirmationModal isOpen={!!confirmRemove} title="Elimina" message="Eliminare questa voce?" isDanger={true} onConfirm={() => { if (confirmRemove) removeItem(confirmRemove); setConfirmRemove(null); }} onCancel={() => setConfirmRemove(null)} />
    </div>
  );
};

export default ExternalEditor;