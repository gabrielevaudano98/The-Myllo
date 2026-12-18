import React, { useEffect, useState } from 'react';
import { Trash2, FileText, Tag, Edit, Check, X, PlusCircle } from 'lucide-react';
import { QuoteModuleInstance, CustomModule, Quote } from '../types';
import { confirmModule, findTemplateInstance, instantiateTemplate } from '../domain/modules';
import { RichTextEditor } from './RichTextEditor';

interface Props {
  quote: Quote;
  templates: CustomModule[];
  onEditingChange: (editing: boolean) => void;
  onChange: (updates: { customModules?: Quote['customModules']; subject?: string; pdfLanguage?: string }) => void;
}

const createModuleId = () => globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2, 11);

const QuoteWizardStep1: React.FC<Props> = ({ quote, templates, onChange, onEditingChange }) => {
  const [selected, setSelected] = useState<QuoteModuleInstance[]>(
    () => (quote.customModules || []).map((m: QuoteModuleInstance) => ({ ...m }))
  );
  const [localSubject, setLocalSubject] = useState(quote.subject || '');
  const [editingInstanceId, setEditingInstanceId] = useState<string | null>(null);
  const [newDraft, setNewDraft] = useState<QuoteModuleInstance | null>(null);
  const [editingTitle, setEditingTitle] = useState<string>('');
  const [editingContent, setEditingContent] = useState<string>('');

  const editing = editingInstanceId !== null;
  useEffect(() => onEditingChange(editing), [editing, onEditingChange]);

  const [localLanguage, setLocalLanguage] = useState<string>(quote.pdfLanguage || 'it');

  useEffect(() => {
    setSelected((quote.customModules || []).map((m: QuoteModuleInstance) => ({ ...m })));
    setEditingInstanceId(null);
    setNewDraft(null);
    setLocalSubject(quote.subject || '');
    setLocalLanguage(quote.pdfLanguage || 'it');
  }, [quote.id]);

  const emitChange = (items: QuoteModuleInstance[], subject: string, lang: string) => {
    onChange({ customModules: items, subject, pdfLanguage: lang });
  };

  const toggleTemplate = (tmpl: CustomModule) => {
    const exists = findTemplateInstance(selected, tmpl.id);
    if (exists) {
      const newSelected = selected.filter(s => s.id !== exists.id);
      setSelected(newSelected);
      emitChange(newSelected, localSubject, localLanguage);
    } else {
      const instance = instantiateTemplate(tmpl, createModuleId());
      const newSelected = [...selected, instance];
      setSelected(newSelected);
      emitChange(newSelected, localSubject, localLanguage);
    }
  };

  const addCustomInstance = () => {
    const newId = createModuleId();
    const instance: QuoteModuleInstance = {
      id: newId, title: 'Nuovo modulo', content: '<p><br></p>'
    };
    setNewDraft(instance);
    setEditingInstanceId(newId);
    setEditingTitle(instance.title || '');
    setEditingContent(instance.content || '<p><br></p>');
  };

  const removeInstance = (id: string) => {
    const newSelected = selected.filter(s => s.id !== id);
    setSelected(newSelected);
    emitChange(newSelected, localSubject, localLanguage);
    if (editingInstanceId === id) setEditingInstanceId(null);
  };

  const cancelEditing = () => { setEditingInstanceId(null); setNewDraft(null); };

  const startEditing = (m: QuoteModuleInstance) => {
    setEditingInstanceId(m.id);
    setEditingTitle(m.title || '');
    setEditingContent(m.content || '<p><br></p>');
  };

  const saveEditedInstance = () => {
    if (!editingInstanceId) return;
    const draft = { ...(newDraft || selected.find(s => s.id === editingInstanceId)), id: editingInstanceId, title: editingTitle.trim(), content: editingContent };
    if (!draft.title) return;
    const newSelected = confirmModule(selected, draft, !!newDraft);
    setNewDraft(null);
    setSelected(newSelected);
    emitChange(newSelected, localSubject, localLanguage);
    setEditingInstanceId(null);
  };

  return (
    <div className="space-y-6 animate-fade-in pb-10">
      <div className="bg-white dark:bg-slate-800 rounded-3xl p-6 border border-slate-100 dark:border-slate-700 shadow-sm">
        <label className="text-[10px] font-black text-brand-600 uppercase tracking-widest mb-3 flex items-center gap-2">
          <Tag size={12} /> Oggetto del Preventivo
        </label>
        <input
          type="text"
          aria-label="Oggetto del preventivo"
          value={localSubject}
          onChange={(e) => { setLocalSubject(e.target.value); emitChange(selected, e.target.value, localLanguage); }}
          placeholder="Es. Tinteggiatura appartamento..."
          className="w-full bg-slate-50 dark:bg-slate-900/50 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 text-xl font-black outline-none focus:ring-2 focus:ring-brand-500"
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
        {/* Templates list: Fixed header, scrollable content */}
        <div className="md:col-span-4 bg-slate-50 dark:bg-slate-900/50 p-3 rounded-3xl border border-slate-100 dark:border-slate-700 h-fit">
          <div className="flex items-center justify-between mb-3 px-1">
            <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Modelli</h4>
          </div>

          <div className="grid grid-cols-2 md:flex md:flex-col gap-2 md:overflow-y-auto md:max-h-[500px] pb-2">
            <button
              onClick={addCustomInstance} disabled={!!editingInstanceId}
              className="flex-shrink-0 w-full min-h-[3rem] md:h-12 flex flex-col md:flex-row items-center justify-center rounded-xl border-2 border-dashed border-slate-200 dark:border-slate-700 text-slate-400 hover:border-brand-400 transition-all bg-white/50 dark:bg-slate-800/50"
            >
              <PlusCircle size={16} className="mb-0.5 md:mb-0 md:mr-2" />
              <span className="text-xs font-black uppercase">Nuovo modulo</span>
            </button>

            {templates.map(t => {
              const isSelected = !!findTemplateInstance(selected, t.id);
              return (
                <button
                  key={t.id}
                  onClick={() => toggleTemplate(t)} disabled={!!editingInstanceId} aria-pressed={isSelected}
                  className={`flex-shrink-0 min-w-0 md:w-full min-h-[3rem] md:h-auto md:py-3 px-4 rounded-xl transition-all border text-center md:text-left flex flex-col justify-center gap-1 ${isSelected ? 'bg-brand-600 border-brand-600 text-white shadow-md' : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-brand-400'}`}
                >
                  <div className="font-bold text-sm leading-tight whitespace-normal break-words">{t.title}</div>
                  <div className={`text-[8px] md:text-[9px] font-bold uppercase tracking-wider opacity-60 mt-0.5`}>
                    {isSelected ? 'Selezionato' : 'Seleziona'}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected modules / Editor */}
        <div className="md:col-span-8 space-y-4">
           <div className="flex items-center justify-between px-2">
              <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Moduli nel preventivo</h4>
           </div>

           {newDraft && editingInstanceId === newDraft.id && <div className="space-y-3 rounded-2xl border border-brand-500 bg-white dark:bg-slate-800 p-4">
             <p className="font-semibold">Nuovo modulo · bozza</p>
             <p className="text-sm text-slate-500">Conferma per aggiungerlo al preventivo.</p>
             <label className="block text-sm">Titolo
               <input value={editingTitle} onChange={e => setEditingTitle(e.target.value)} className="w-full rounded-xl border p-2" />
             </label>
             <RichTextEditor content={editingContent} onChange={setEditingContent} minHeight="160px" />
             <div className="flex flex-wrap gap-2">
               <button onClick={cancelEditing} className="quiet">Annulla</button>
               <button onClick={saveEditedInstance} disabled={!editingTitle.trim()} className="quiet">Conferma modulo</button>
             </div>
           </div>}
           {selected.length === 0 ? (
             <div className="bg-white dark:bg-slate-800 p-8 rounded-3xl border-2 border-dashed border-slate-200 dark:border-slate-700 flex flex-col items-center justify-center text-center">
                <FileText size={32} className="text-slate-200 dark:text-slate-700 mb-3" />
                <p className="text-slate-400 font-bold uppercase text-[9px] tracking-widest max-w-[180px]">Nessun modulo selezionato.</p>
             </div>
           ) : (
             <div className="space-y-3">
               {selected.map((s, idx) => (
                 <div key={s.id} className={`bg-white dark:bg-slate-800 p-4 rounded-2xl border transition-all ${editingInstanceId === s.id ? 'border-brand-500 shadow-lg' : 'border-slate-100 dark:border-slate-700 shadow-sm'}`}>
                    {editingInstanceId === s.id ? (
                      <div className="space-y-4 animate-fade-in">
                        <div className="flex items-center justify-between">
                           <span className="text-[9px] font-black text-brand-600 uppercase tracking-widest">Modifica Modulo #{idx + 1}</span>
                           <button onClick={cancelEditing} aria-label="Chiudi modifica" className="text-slate-400"><X size={16}/></button>
                        </div>
                        <input
                          aria-label="Titolo modulo" value={editingTitle}
                          onChange={(e) => setEditingTitle(e.target.value)}
                          className="w-full p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border-none font-bold text-sm outline-none focus:ring-2 focus:ring-brand-500/20"
                          placeholder="Titolo modulo..."
                        />
                        <RichTextEditor content={editingContent} onChange={setEditingContent} minHeight="160px" />
                        <div className="flex gap-2">
                           <button onClick={cancelEditing} className="flex-1 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-700 font-bold text-[9px] uppercase text-slate-600 dark:text-slate-300">Annulla</button>
                           <button onClick={saveEditedInstance} disabled={!editingTitle.trim()} className="flex-1 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold text-[9px] uppercase flex items-center justify-center gap-2 shadow-md">
                              <Check size={14} /> Conferma
                           </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 flex-1 min-w-0">
                           <div className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-500 flex items-center justify-center font-black text-[10px] shrink-0">{idx + 1}</div>
                           <div className="flex-1 min-w-0">
                              <h4 className="font-bold text-slate-900 dark:text-white truncate uppercase tracking-tight text-xs">{s.title || 'Senza titolo'}</h4>
                              <div
                                className="text-[10px] text-slate-400 line-clamp-1 mt-0.5 leading-relaxed pointer-events-none opacity-80"
                                >{new DOMParser().parseFromString(s.content, 'text/html').body.textContent}</div>
                           </div>
                        </div>
                        <div className="flex gap-1 shrink-0">
                           <button onClick={() => startEditing(s)} disabled={!!editingInstanceId} aria-label={`Modifica ${s.title || 'modulo'}`} className="p-1.5 text-slate-400 hover:text-brand-600 transition-colors"><Edit size={14}/></button>
                           <button onClick={() => removeInstance(s.id)} disabled={!!editingInstanceId} aria-label={`Rimuovi ${s.title || 'modulo'}`} className="p-1.5 text-slate-300 hover:text-red-500 transition-colors"><Trash2 size={14}/></button>
                        </div>
                      </div>
                    )}
                 </div>
               ))}
             </div>
           )}
        </div>
      </div>
    </div>
  );
};

export default QuoteWizardStep1;
