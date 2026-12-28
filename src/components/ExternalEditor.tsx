import React, { useId, useState } from 'react';
import { Calculator, Plus, Trash2 } from 'lucide-react';
import { WorkItem } from '../../types';
import { QuoteWorkItems } from './QuoteWorkItems';
import type { RowCatalog } from '../hooks/useQuoteCatalog';
import { NumberField } from '../../components/ui/NumberInput';
import { Button, IconButton, TextField } from '../../components/ui';
import { EMPTY_FACADE, facadesTotal, type FacadeField, type FacadeInput } from '../domain/facadeArea';
import { EXTERNAL_WORKS } from '../domain/commonWorks';
import { formatMeasure } from '../domain/roomMeasurements';
import '../styles/measure.css';

interface Props {
  externalArea?: number;
  workItems?: WorkItem[];
  setExternalArea: (n: number) => void;
  setWorkItems: (items: WorkItem[]) => void;
  catalog?: RowCatalog | null;
  /** Row shown already open. */
  initialOpenId?: string | null;
  tools?: React.ReactNode;
}

const newId = () => Math.random().toString(36).slice(2, 11);

const FACADE_FIELDS: { field: FacadeField; label: string; unit: string }[] = [
  { field: 'base', label: 'Base', unit: 'm' },
  { field: 'height', label: 'Altezza', unit: 'm' },
  { field: 'openings', label: 'Aperture', unit: 'm²' },
];

/** Base × height less openings, façade by façade. The rows stay here: only the total is stored. */
function FacadeCalculator({ rows, setRows, onUse }: { rows: FacadeInput[]; setRows: (rows: FacadeInput[]) => void; onUse: (total: number) => void }) {
  const { results, total, ready } = facadesTotal(rows);
  return (
    <div className="facades">
      <p className="work-panel__hint">Base e altezza in metri, porte e finestre (aperture) in m².</p>
      <ol className="facades__list">
        {rows.map((row, index) => {
          const result = results[index];
          return <li key={index} className="facade" role="group" aria-label={`Facciata ${index + 1}`}>
            <div className="facade__head">
              <span className="facade__name">Facciata {index + 1}</span>
              <span className="facade__area">{result.kind === 'valid' ? formatMeasure(result.area, 'm²') : result.kind === 'incomplete' ? 'Da completare' : ''}</span>
              {rows.length > 1 && <IconButton label={`Rimuovi facciata ${index + 1}`} icon={<Trash2 size={18} />}
                onClick={() => setRows(rows.filter((_, i) => i !== index))} />}
            </div>
            <div className="facade__fields">
              {FACADE_FIELDS.map(({ field, label, unit }) => <TextField key={field} label={<>{label}<span className="sr-only"> ({unit})</span></>} inputMode="decimal" autoComplete="off"
                value={row[field]} error={result.errors[field]}
                onChange={event => setRows(rows.map((item, i) => i === index ? { ...item, [field]: event.target.value } : item))} />)}
            </div>
          </li>;
        })}
      </ol>
      <Button variant="ghost" iconStart={<Plus size={18} />} onClick={() => setRows([...rows, { ...EMPTY_FACADE }])}>Aggiungi facciata</Button>
      <p className="facades__total" role="status"><span>Totale facciate</span><strong>{formatMeasure(total, 'm²')}</strong></p>
      <p className="work-panel__hint">Nel preventivo resta solo il totale: le misure delle facciate non vengono salvate.</p>
      <Button variant="primary" disabled={!ready} onClick={() => onUse(total)}>{ready ? `Usa ${formatMeasure(total, 'm²')}` : 'Usa il totale'}</Button>
    </div>
  );
}

/**
 * Exterior quote (#43): one measured surface and work rows. A per-m² row follows the
 * surface while its quantity equals it; unit changes are confirmed in QuoteWorkItems.
 */
export const ExternalEditor: React.FC<Props> = ({ externalArea = 0, workItems = [], setExternalArea, setWorkItems, catalog, initialOpenId, tools }) => {
  const addItem = () => {
    setWorkItems([...workItems, { id: newId(), name: '', price: 0, billing: 'per_sqm', qty: externalArea > 0 ? externalArea : 1 }]);
  };
  const updateItem = (id: string, patch: Partial<WorkItem>) =>
    setWorkItems(workItems.map(item => (item.id === id ? { ...item, ...patch } : item)));
  const removeItem = (id: string) => setWorkItems(workItems.filter(item => item.id !== id));
  const calculatorId = useId();
  const [calculating, setCalculating] = useState(false);
  const [facades, setFacades] = useState<FacadeInput[]>([{ ...EMPTY_FACADE }]);

  return (
    <div className="quote-stack">
      <section className="measure-ui work-panel work-area" aria-labelledby="external-area-title">
        <h2 id="external-area-title" className="work-panel__title">Superficie</h2>
        <NumberField label="Superficie totale (m²)" unit="m²" value={externalArea} onChange={setExternalArea}
          hint="Senza porte e finestre" fieldClassName="work-area__field" />
        <Button variant="outline" iconStart={<Calculator size={18} />} aria-expanded={calculating} aria-controls={calculatorId}
          className="work-area__calc" onClick={() => setCalculating(value => !value)}>Calcola dalle misure</Button>
        <div id={calculatorId} hidden={!calculating}>
          {calculating && <FacadeCalculator rows={facades} setRows={setFacades} onUse={total => { setExternalArea(total); setCalculating(false); }} />}
        </div>
      </section>
      <QuoteWorkItems workItems={workItems} area={externalArea} onAdd={addItem} onChange={updateItem} onRemove={removeItem}
        catalog={catalog} initialOpenId={initialOpenId} tools={tools} suggestions={EXTERNAL_WORKS} onAddRow={row => setWorkItems([...workItems, { ...row, id: newId() }])} />
    </div>
  );
};

export default ExternalEditor;
