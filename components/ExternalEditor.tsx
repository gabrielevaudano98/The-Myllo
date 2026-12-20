import React from 'react';
import { WorkItem } from '../types';
import { QuoteWorkItems } from '../src/components/QuoteWorkItems';
import { NumberField } from './ui/NumberInput';
import '../src/styles/measure.css';

interface Props {
  externalArea?: number;
  workItems?: WorkItem[];
  setExternalArea: (n: number) => void;
  setWorkItems: (items: WorkItem[]) => void;
}

const newId = () => Math.random().toString(36).slice(2, 11);

/**
 * Exterior quote (#43): one measured surface and work rows. A per-m² row follows the
 * surface while its quantity equals it; unit changes are confirmed in QuoteWorkItems.
 */
export const ExternalEditor: React.FC<Props> = ({ externalArea = 0, workItems = [], setExternalArea, setWorkItems }) => {
  const addItem = () => {
    setWorkItems([...workItems, { id: newId(), name: '', price: 0, billing: 'per_sqm', qty: externalArea > 0 ? externalArea : 1 }]);
  };
  const updateItem = (id: string, patch: Partial<WorkItem>) =>
    setWorkItems(workItems.map(item => (item.id === id ? { ...item, ...patch } : item)));
  const removeItem = (id: string) => setWorkItems(workItems.filter(item => item.id !== id));

  return (
    <div className="quote-stack">
      <section className="measure-ui work-panel work-area" aria-labelledby="external-area-title">
        <h2 id="external-area-title" className="work-panel__title">Superficie esterna</h2>
        <NumberField label="Superficie totale (m²)" unit="m²" value={externalArea} onChange={setExternalArea}
          hint="Facciate al netto delle aperture: le voci a m² collegate si aggiornano" fieldClassName="work-area__field" />
      </section>
      <QuoteWorkItems workItems={workItems} area={externalArea} onAdd={addItem} onChange={updateItem} onRemove={removeItem} />
    </div>
  );
};

export default ExternalEditor;
