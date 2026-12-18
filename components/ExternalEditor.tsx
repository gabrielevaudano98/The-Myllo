import React, { useEffect, useState } from 'react';
import { WorkItem } from '../types';
import { workLine } from '../src/domain/quote';
import { NumberInput } from './ui/NumberInput';
import { Plus, Trash2, Calculator } from 'lucide-react';
import { Button } from './Button';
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

  useEffect(() => {
    if (!workItems || workItems.length === 0) return;
    const updated = workItems.map(w => w.billing === 'per_sqm' ? { ...w, qty: externalArea || 0 } : w);
    const hasChanged = workItems.some((w, i) => w.qty !== updated[i].qty);
    if (hasChanged) setWorkItems(updated);
  }, [externalArea]);

  const inputClasses = "w-full p-2 rounded-lg border border-slate-200 dark:border-slate-700 border-l-4 border-l-slate-600 dark:border-l-slate-400 focus:border-brand-500 outline-none text-sm font-semibold truncate";
  const selectClasses = "w-full p-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 border-l-4 border-l-slate-600 dark:border-l-slate-400 text-xs font-bold outline-none uppercase";
  const numberInputClasses = "w-full text-right bg-transparent outline-none font-bold text-sm";

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="bg-white dark:bg-slate-800 p-4 rounded-xl border border-slate-100 dark:border-slate-700 shadow-sm">
        <div className="flex items-center gap-3 mb-2">
          <div className="p-1.5 bg-brand-50 dark:bg-brand-500/10 text-brand-600 dark:text-brand-400 rounded"><Calculator size={18} /></div>
          <h3 className="font-bold text-slate-900 dark:text-white uppercase text-sm">PARAMETRI</h3>
        </div>
        <div>
          <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1 block">METRATURA TOTALE (MQ)</label>
          <div className="relative max-w-xs">
            <NumberInput value={externalArea} onChange={setExternalArea} className="w-full p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 border-l-4 border-l-slate-600 dark:border-l-slate-400 text-xl font-black text-brand-600 outline-none focus:ring-2 focus:ring-brand-500" />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 font-bold text-slate-400">MQ</span>
          </div>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow overflow-hidden">
        <div className="p-4 border-b border-slate-100 dark:border-slate-700 flex justify-between items-center bg-slate-50/50 dark:bg-slate-900/50">
          <h3 className="font-bold text-slate-900 dark:text-white uppercase text-sm">LAVORAZIONI</h3>
          <Button onClick={addItem} className="text-xs p-2 shadow bg-brand-600 hover:bg-brand-700 uppercase aspect-square"><Plus size={16} /></Button>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-[700px] text-left border-collapse table-auto">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-900 text-[10px] uppercase font-black text-slate-500 tracking-widest border-b border-slate-300 dark:border-slate-700">
                <th className="px-3 py-3 min-w-[250px] border-r border-slate-100 dark:border-slate-700/50">LAVORAZIONE</th>
                <th className="px-3 py-3 w-28 border-r border-slate-100 dark:border-slate-700/50">UNITÀ</th>
                <th className="px-3 py-3 w-36 border-r border-slate-100 dark:border-slate-700/50 text-right">PREZZO UNIT.</th>
                <th className="px-3 py-3 w-28 border-r border-slate-100 dark:border-slate-700/50 text-center">QUANTITÀ</th>
                <th className="px-3 py-3 w-36 text-right">Importo</th>
                <th className="px-3 py-3 w-14 text-center"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50">
              {workItems.map(item => (
                <tr key={item.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-900/30 transition-colors">
                  <td className="px-3 py-2 border-r border-slate-100 dark:border-slate-700/50">
                    <input type="text" placeholder="DESCRIZIONE..." value={item.name} onChange={(e) => updateItem(item.id, { name: e.target.value })} className={inputClasses} />
                  </td>
                  <td className="px-3 py-2 border-r border-slate-100 dark:border-slate-700/50">
                    <select value={item.billing} onChange={(e) => updateItem(item.id, { billing: e.target.value as any })} className={selectClasses}>
                      <option value="per_sqm">MQ</option>
                      <option value="fixed">UN</option>
                      <option value="per_hour">ORE</option>
                    </select>
                  </td>
                  <td className="px-3 py-2 border-r border-slate-100 dark:border-slate-700/50 text-right">
                    <div className="inline-flex items-center justify-end w-full space-x-1"><span className="text-slate-400 font-bold text-xs">€</span><NumberInput value={item.price || 0} onChange={(v) => updateItem(item.id, { price: v })} className={numberInputClasses} /></div>
                  </td>
                  <td className="px-3 py-2 text-center border-r border-slate-100 dark:border-slate-700/50">
                    <NumberInput value={item.qty ?? 1} onChange={(v) => updateItem(item.id, { qty: v })} className="w-full text-center bg-transparent outline-none font-bold text-sm" />
                  </td>
                  <td className="px-3 py-2 text-right bg-slate-50/20 dark:bg-slate-900/10"><div className="font-black text-slate-900 dark:text-white text-sm">€ {(workLine(item).amountCents / 100).toFixed(2)}</div></td>
                  <td className="px-3 py-2 text-center"><button onClick={() => setConfirmRemove(item.id)} className="p-2 rounded-md bg-red-600 text-white hover:bg-red-700"><Trash2 size={18} /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmationModal isOpen={!!confirmRemove} title="Elimina" message="Eliminare questa voce?" isDanger={true} onConfirm={() => { if (confirmRemove) removeItem(confirmRemove); setConfirmRemove(null); }} onCancel={() => setConfirmRemove(null)} />
    </div>
  );
};

export default ExternalEditor;