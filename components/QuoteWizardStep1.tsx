import React, { useEffect, useState, useRef } from 'react';
import { Trash2, FileText, Tag, Edit, Check, X } from 'lucide-react';
import { QuoteModuleInstance, CustomModule, Quote } from '../types';
import { insertUnorderedList } from '../src/utils/editor';

interface Props {
  quote: Quote;
  templates: CustomModule[];
  onChange: (updates: { customModules?: Quote['customModules']; subject?: string; pdfLanguage?: string }) => void;
}

const QuoteWizardStep1: React.FC<Props> = ({ quote, templates, onChange }) => {
  const [selected, setSelected] = useState<QuoteModuleInstance[]>(
    () => (quote.customModules || []).map((m: QuoteModuleInstance) => ({ ...m }))
  );
  const [localSubject, setLocalSubject] = useState(quote.subject || '');
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [editingInstanceId, setEditingInstanceId] = useState<string | null>(null);
  const editorRef = useRef<HTMLDivElement | null>(null);

  const initialLang = (quote as any).pdfLanguage || 'it';
  const [localLanguage, setLocalLanguage] = useState<string>(initialLang);

  // New: editable title state for the editing instance
  const [editingTitle, setEditingTitle] = useState<string>('');

  useEffect(() => {
    setSelected((quote.customModules || []).map((m: QuoteModuleInstance) => ({ ...m })));
    setLocalSubject(quote.subject || '');
    setLocalLanguage((quote as any).pdfLanguage || 'it');
  }, [quote.id]);

  const getPreviewText = (html: string | undefined, max = 120) => {
    const content = html || '';
    try {
      if (typeof document !== 'undefined') {
        const tmp = document.createElement('div');
        tmp.innerHTML = content;
        const txt = (tmp.textContent || tmp.innerText || '').trim().replace(/\s+/g, ' ');
        return txt.length > max ? txt.slice(0, max).trim() + '…' : txt;
      }
      return content.replace(/<\/?[^>]+(>|$)/g, "").slice(0, max);
    } catch {
      return (content || '').slice(0, max);
    }
  };

  const emitChange = (items: QuoteModuleInstance[], subject: string, lang?: string) => {
    onChange({ customModules: items, subject, pdfLanguage: lang ?? localLanguage });
  };

  const handleSubjectChange = (val: string) => {
    const s = val.slice(0, 60);
    setLocalSubject(s);
    emitChange(selected, s, localLanguage);
  };

  const handleLanguageChange = (lang: string) => {
    setLocalLanguage(lang);
    emitChange(selected, localSubject, lang);
  };

  const toggleTemplate = (tmpl: CustomModule) => {
    const exists = selected.find(s => s.title === tmpl.title && s.content === tmpl.content);
    if (exists) {
      const newSelected = selected.filter(s => !(s.title === tmpl.title && s.content === tmpl.content));
      setSelected(newSelected);
      emitChange(newSelected, localSubject, localLanguage);
    } else {
      const instance: QuoteModuleInstance = {
        id: Math.random().toString(36).substr(2, 9),
        title: tmpl.title,
        content: tmpl.content
      };
      const newSelected = [...selected, instance];
      setSelected(newSelected);
      emitChange(newSelected, localSubject, localLanguage);
    }
  };

  const removeInstance = (id: string) => {
    const newSelected = selected.filter(s => s.id !== id);
    setSelected(newSelected);
    emitChange(newSelected, localSubject, localLanguage);
    if (editingInstanceId === id) {
      setEditingInstanceId(null);
      setEditingTitle('');
      if (editorRef.current) editorRef.current.innerHTML = '';
    }
  };

  const moveItem = (fromIndex: number, toIndex: number) => {
    const arr = [...selected];
    const [item] = arr.splice(fromIndex, 1);
    arr.splice(toIndex, 0, item);
    setSelected(arr);
    emitChange(arr, localSubject, localLanguage);
  };

  const startEditingInstance = (id: string) => {
    setEditingInstanceId(id);
    const instance = selected.find(s => s.id === id);
    setEditingTitle(instance?.title || '');
    setTimeout(() => {
      if (editorRef.current && instance) {
        editorRef.current.innerHTML = instance.content || '<p></p>';
        editorRef.current.focus();
      }
    }, 50);
  };

  const saveEditedInstance = () => {
    if (!editingInstanceId) return;
    const content = editorRef.current?.innerHTML || '<p></p>';
    const newSelected = selected.map(s => s.id === editingInstanceId ? { ...s, content, title: editingTitle } : s);
    setSelected(newSelected);
    emitChange(newSelected, localSubject, localLanguage);
    setEditingInstanceId(null);
    setEditingTitle('');
    if (editorRef.current) editorRef.current.innerHTML = '';
  };

  const execFormat = (cmd: string) => {
    try {
      document.execCommand(cmd);
    } catch {
      // ignore
    } finally {
      editorRef.current?.focus();
    }
  };

  return (
    <div className="space-y-8 animate-fade-in mb-10">
      <div className="bg-white dark:bg-slate-800 rounded-3xl p-6 border border-slate-100 dark:border-slate-700 shadow-sm">
        <label className="text-[10px] font-black text-brand-600 dark:text-brand-400 uppercase tracking-widest mb-3 flex items-center gap-2">
          <Tag size={12} /> Oggetto del Preventivo
        </label>
        <input
          type="text"
          value={localSubject}
          onChange={(e) => handleSubjectChange(e.target.value)}
          placeholder="Es. Tinteggiatura completa appartamento..."
          className="w-full bg-slate-50 dark:bg-slate-900/50 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 text-xl font-black outline-none focus:ring-2 focus:ring-brand-500 shadow-inner"
        />
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
          <div>
            <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1.5 block">Lingua Documento</label>
            <select
              value={localLanguage}
              onChange={(e) => handleLanguageChange(e.target.value)}
              className="w-full p-3 bg-slate-50 dark:bg-slate-900/50 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-bold outline-none"
            >
              <option value="it">Italiano</option>
              <option value="en">English</option>
              <option value="fr">Français</option>
              <option value="es">Español</option>
              <option value="de">Deutsch</option>
              <option value="pl">Polski</option>
            </select>
          </div>
          <div className="text-[11px] text-slate-400 font-medium leading-relaxed pt-2">
            La scelta della lingua influenzerà le diciture automatiche del PDF (mock).
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
        <div className="md:col-span-4 bg-slate-50 dark:bg-slate-900/50 p-4 rounded-3xl border border-slate-100 dark:border-slate-700 max-h-[60vh] overflow-auto no-scrollbar">
          <div className="flex items-center justify-between mb-4">
            <h4 className="text-xs font-black text-slate-500 uppercase tracking-widest flex items-center gap-2">
              <FileText size={14} /> Template
            </h4>
            <span className="text-[10px] font-bold text-slate-400 bg-white dark:bg-slate-800 px-2 py-0.5 rounded-full">{templates.length}</span>
          </div>

          <div className="flex flex-row md:flex-col gap-3 overflow-x-auto md:overflow-visible pb-2 md:pb-0 no-scrollbar">
            {templates.map(t => {
              const isSelected = selected.some(s => s.title === t.title && s.content === t.content);
              return (
                <button
                  key={t.id}
                  onClick={() => toggleTemplate(t)}
                  className={`w-[220px] md:w-full flex-shrink-0 text-left p-4 rounded-2xl transition-all border ${isSelected ? 'bg-brand-600 border-brand-600 text-white shadow-lg shadow-brand-600/20' : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-brand-300'}`}
                >
                  <div className="font-bold text-xs truncate mb-1">{t.title}</div>
                  <div className={`text-[10px] line-clamp-2 ${isSelected ? 'text-brand-100' : 'text-slate-400'}`}>{getPreviewText(t.content, 80)}</div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="md:col-span-8 bg-white dark:bg-slate-800 p-5 rounded-3xl border border-slate-100 dark:border-slate-700 shadow-sm min-h-[400px]">
           <div className="flex items-center justify-between mb-5 border-b border-slate-50 dark:border-slate-700 pb-4">
              <h4 className="text-xs font-black text-slate-500 uppercase tracking-widest">Selezione Attiva</h4>
           </div>

           {selected.length === 0 ? (
             <div className="flex flex-col items-center justify-center py-20 text-slate-300">
               <div className="w-16 h-16 bg-slate-50 dark:bg-slate-900 rounded-2xl flex items-center justify-center mb-4">
                  <FileText size={32} className="opacity-20" />
               </div>
               <p className="text-xs font-black uppercase tracking-widest text-slate-400">Nessun modulo selezionato</p>
             </div>
           ) : (
             <div className="space-y-4">
               {selected.map((s, idx) => (
                 <div
                   key={s.id}
                   draggable={editingInstanceId !== s.id}
                   onDragStart={(e) => { setDraggedId(s.id); e.dataTransfer.effectAllowed = 'move'; }}
                   onDragOver={(e) => e.preventDefault()}
                   onDrop={() => {
                     if (!draggedId || draggedId === s.id) return;
                     const from = selected.findIndex(m => m.id === draggedId);
                     const to = selected.findIndex(m => m.id === s.id);
                     moveItem(from, to);
                     setDraggedId(null);
                   }}
                   className={`group bg-slate-50 dark:bg-slate-900/50 p-4 rounded-2xl border transition-all ${editingInstanceId === s.id ? 'border-brand-500 shadow-lg ring-4 ring-brand-500/5' : 'border-slate-200 dark:border-slate-700 hover:border-brand-300'}`}
                 >
                   <div className="flex items-start justify-between gap-4">
                     <div className="flex items-start gap-3 min-w-0 flex-1">
                        <div className="w-7 h-7 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-500 flex items-center justify-center text-[11px] font-black shrink-0 mt-0.5">{idx + 1}</div>
                        <div className="min-w-0 flex-1">
                           <div className="font-bold text-sm text-slate-900 dark:text-white truncate">{s.title || 'Senza titolo'}</div>
                           {editingInstanceId !== s.id ? (
                             <div className="text-[11px] text-slate-400 line-clamp-1 mt-1 font-medium">{getPreviewText(s.content, 120)}</div>
                           ) : (
                             <div className="mt-4 space-y-3 animate-fade-in">
                                {/* New editable title */}
                                <input
                                  value={editingTitle}
                                  onChange={(e) => setEditingTitle(e.target.value)}
                                  placeholder="Titolo modulo (opzionale)"
                                  className="w-full p-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 outline-none mb-3"
                                />
                                <div className="flex items-center gap-1 border-b border-slate-200 dark:border-slate-700 pb-2 mb-3">
                                  <button onClick={() => execFormat('bold')} className="p-2 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg text-xs font-black">B</button>
                                  <button onClick={() => execFormat('italic')} className="p-2 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg text-xs italic font-serif">I</button>
                                  <button onClick={() => insertUnorderedList(editorRef.current)} className="p-2 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg text-xs font-bold">• List</button>
                                </div>
                                <div
                                  ref={editorRef}
                                  contentEditable
                                  suppressContentEditableWarning
                                  className="min-h-[150px] max-h-[350px] overflow-y-auto prose prose-sm max-w-full p-4 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 outline-none focus:ring-2 focus:ring-brand-500 shadow-sm"
                                />
                                <div className="flex justify-end gap-2 pt-3">
                                   <button onClick={() => { setEditingInstanceId(null); setEditingTitle(''); }} className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-700 text-[11px] font-black uppercase flex items-center gap-2">
                                      <X size={14}/> Annulla
                                   </button>
                                   <button onClick={saveEditedInstance} className="px-4 py-2 rounded-xl bg-brand-600 text-white text-[11px] font-black uppercase flex items-center gap-2 shadow-lg shadow-brand-500/20">
                                      <Check size={14}/> Salva Modifiche
                                   </button>
                                </div>
                             </div>
                           )}
                        </div>
                     </div>
                     
                     {editingInstanceId !== s.id && (
                       <div className="flex items-center gap-1">
                          <button onClick={() => startEditingInstance(s.id)} className="p-2 rounded-lg text-slate-400 hover:text-brand-600 hover:bg-white dark:hover:bg-slate-800 transition-all" title="Modifica testo">
                            <Edit size={16} />
                          </button>
                          <button onClick={() => removeInstance(s.id)} className="p-2 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 transition-all" title="Rimuovi">
                            <Trash2 size={16} />
                          </button>
                       </div>
                     )}
                   </div>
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