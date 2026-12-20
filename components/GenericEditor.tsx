import React from 'react';
import { WorkItem } from '../types';
import { QuoteWorkItems } from '../src/components/QuoteWorkItems';

interface Props {
  workItems?: WorkItem[];
  setWorkItems: (items: WorkItem[]) => void;
}

const newId = () => Math.random().toString(36).slice(2, 11);

/** Generic quote: free work rows. Unit changes are confirmed in QuoteWorkItems; values are kept as typed. */
export const GenericEditor: React.FC<Props> = ({ workItems = [], setWorkItems }) => {
  const addItem = () => setWorkItems([...workItems, { id: newId(), name: '', title: '', price: 0, billing: 'fixed', qty: 1 }]);
  const updateItem = (id: string, patch: Partial<WorkItem>) =>
    setWorkItems(workItems.map(item => (item.id === id ? { ...item, ...patch } : item)));
  const removeItem = (id: string) => setWorkItems(workItems.filter(item => item.id !== id));
  return <QuoteWorkItems workItems={workItems} showContext onAdd={addItem} onChange={updateItem} onRemove={removeItem} />;
};

export default GenericEditor;
