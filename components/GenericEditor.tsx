import React, { useState } from 'react';
import { WorkItem } from '../types';
import { workLine } from '../src/domain/quote';
import { NumberInput } from './ui/NumberInput';
import { Trash2, Plus } from 'lucide-react';
import { Button } from './Button';
import { ConfirmationModal } from './ConfirmationModal';

interface Props {
  workItems?: WorkItem[];
  setWorkItems: (items: WorkItem[]) => void;
}

export const GenericEditor: React.FC<Props> = ({ workItems = [], setWorkItems }) => {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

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

  const confirmRemove = () => {
    if (confirmDeleteId) {
      removeItem(confirmDeleteId);
      setConfirmDeleteId(null);
    }
  };

  const inputClasses = "w-full p-2 rounded-lg border border-slate-200 dark:border-slate-700 border-l-4 border-l-slate-600 dark:border-l-slate-400 focus:border-brand-500 outline-none text-sm font-semibold";
  const selectClasses = "w-full p-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 border-l-4 border-l-slate-600 dark:border-l-slate-400 text-xs font-bold outline-none uppercase";
  const numberInputClasses = "w-full text-right bg-transparent outline-none font-bold text-sm";

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-100 dark:border-slate-700 flex justify-between items-center bg-slate-50/50 dark:bg-slate-900/40">
          <h3 className="font-bold text-slate-900 dark:text-white uppercase text-sm">VOCI DI LAVORO</h3>
          <Button onClick={addItem} className="text-xs p-2 shadow bg-brand-600 hover:bg-brand-700 uppercase aspect-square flex items-center justify-center">
            <Plus size={16} />
          </Button>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-[800px] text-left border-collapse table-auto">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-900 text-[10px] uppercase font-black text-slate-500 tracking-widest border-b border-slate-300 dark:border-slate-700">
                <th className="px-3 py-3 min-w-[180px] border-r border-slate-100 dark:border-slate-700/50">OGGETTO / CONTESTO</th>
                <th className="px-3 py-3 min-w-[180px] border-r border-slate-100 dark:border-slate-700/50">TIPO LAVORAZIONE</th>
                <th className="px-3 py-3 w-28 border-r border-slate-100 dark:border-slate-700/50">UNITÀ</th>
                <th className="px-3 py-3 w-36 border-r border-slate-100 dark:border-slate-700/50 text-right">PREZZO UNIT.</th>
                <th className="px-3 py-3 w-28 border-r border-slate-100 dark:border-slate-700/50 text-center">QUANTITÀ</th>
                <th className="px-3 py-3 w-36 text-right">IMPORTO</th>
                <th className="px-3 py-3 w-14 text-center">AZIONE</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50">
              {workItems.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-12 text-center text-slate-400 text-sm italic">NESSUNA VOCE INSERITA</td>
                </tr>
              ) : (
                workItems.map(item => {
                  const qty = item.qty ?? 1;
                  const rowTotal = workLine(item).amountCents / 100;

                  return (
                    <tr key={item.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-900/30 transition-colors group">
                      <td className="px-3 py-2 border-r border-slate-100 dark:border-slate-700/50">
                        <input type="text" placeholder="es. Parete del soggiorno" value={item.title || ''} onChange={(e) => updateItem(item.id, { title: e.target.value })} className={inputClasses} />
                      </td>
                      <td className="px-3 py-2 border-r border-slate-100 dark:border-slate-700/50">
                        <input type="text" placeholder="es. Rasatura e finitura" value={item.name} onChange={(e) => updateItem(item.id, { name: e.target.value })} className={inputClasses} />
                      </td>
                      <td className="px-3 py-2 border-r border-slate-100 dark:border-slate-700/50">
                        <select value={item.billing} onChange={(e) => updateItem(item.id, { billing: e.target.value as any })} className={selectClasses}>
                          <option value="fixed">ELEMENTO</option>
                          <option value="per_sqm">MQ</option>
                          <option value="per_hour">ORE</option>
                        </select>
                      </td>
                      <td className="px-3 py-2 border-r border-slate-100 dark:border-slate-700/50 text-right">
                        <div className="inline-flex items-center justify-end w-full space-x-1">
                          <span className="text-slate-400 font-bold text-xs">€</span>
                          <NumberInput value={item.price || 0} onChange={(v) => updateItem(item.id, { price: v })} className={numberInputClasses} />
                        </div>
                      </td>
                      <td className="px-3 py-2 text-center border-r border-slate-100 dark:border-slate-700/50">
                         <NumberInput value={qty} onChange={(v) => updateItem(item.id, { qty: v })} className="w-full text-center bg-transparent outline-none font-bold text-sm" />
                      </td>
                      <td className="px-3 py-2 text-right bg-slate-50/20 dark:bg-slate-900/10">
                        <div className="font-black text-slate-900 dark:text-white text-sm">€ {rowTotal.toFixed(2)}</div>
                      </td>
                      <td className="px-3 py-2 text-center">
                        <button onClick={() => setConfirmDeleteId(item.id)} className="p-2 rounded-md bg-red-600 text-white hover:bg-red-700 transition-colors"><Trash2 size={18} /></button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmationModal
        isOpen={!!confirmDeleteId}
        title="Elimina voce"
        message="Sei sicuro di voler eliminare questa voce?"
        isDanger={true}
        confirmLabel="Elimina"
        onConfirm={confirmRemove}
        onCancel={() => setConfirmDeleteId(null)}
      />
    </div>
  );
};

export default GenericEditor;