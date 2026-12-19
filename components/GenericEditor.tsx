import React from 'react';
import { WorkItem } from '../types';
import { QuoteWorkItems } from '../src/components/QuoteWorkItems';

interface Props {
  workItems?: WorkItem[];
  setWorkItems: (items: WorkItem[]) => void;
}

export const GenericEditor: React.FC<Props> = ({ workItems = [], setWorkItems }) => {
  const addItem = () => {
    const id = Math.random().toString(36).substr(2, 9);
    setWorkItems([...workItems, {
      id,
      name: '',
      title: '',
      price: 0,
      billing: 'fixed',
      qty: 1
    }]);
  };

  const updateItem = (id: string, patch: Partial<WorkItem>) => {
    setWorkItems(workItems.map(w => {
      if (w.id !== id) return w;
      const newItem = { ...w, ...patch };
      
      if (patch.billing) {
        newItem.qty = 1;
      }

      if (typeof newItem.qty !== 'number' || isNaN(newItem.qty) || newItem.qty < 0) {
        newItem.qty = 1;
      }

      return newItem;
    }));
  };

  const removeItem = (id: string) => {
    setWorkItems(workItems.filter(w => w.id !== id));
  };

  return <QuoteWorkItems workItems={workItems} showContext onAdd={addItem} onChange={updateItem} onRemove={removeItem} />;
};

export default GenericEditor;
