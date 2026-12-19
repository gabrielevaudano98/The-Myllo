import React, { useEffect, useState } from 'react';
import { Trash2, Plus, Check, FileText } from 'lucide-react';
import { CustomModule, QuoteType } from '../types';
import { RichTextEditor } from './RichTextEditor';

interface Props {
  savedModules: CustomModule[];
  onChange: (modules: CustomModule[]) => void;
}

export const ModulesSettingsSection: React.FC<Props> = ({ savedModules, onChange }) => {
  const [modules, setModules] = useState<CustomModule[]>(savedModules || []);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [titleInput, setTitleInput] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);

  const [moduleContent, setModuleContent] = useState<string>('');
  const [appliesToState, setAppliesToState] = useState<QuoteType[]>([]);

  useEffect(() => {
    setModules(savedModules || []);
  }, [savedModules]);

  const startCreate = () => {
    setIsCreating(true);
    setEditingId(null);
    setTitleInput('');
    setAppliesToState([]);
    setModuleContent('<p><br></p>');
  };

  const startEdit = (m: CustomModule) => {
    setEditingId(m.id);
    setIsCreating(false);
    setTitleInput(m.title || '');
    setAppliesToState(m.appliesTo ? [...m.appliesTo] : []);
    setModuleContent(m.content || '<p><br></p>');
  };

  const cancelEdit = () => {
    setEditingId(null);
    setIsCreating(false);
    setTitleInput('');
    setModuleContent('');
  };

  const emitSaveModuleEvent = (module: CustomModule) => {
    window.dispatchEvent(new CustomEvent('save-module-to-settings', { detail: module }));
  };

  const emitDeleteModuleEvent = (moduleId: string) => {
    window.dispatchEvent(new CustomEvent('delete-module-from-settings', { detail: { id: moduleId } }));
  };

  const saveModule = () => {
    if (!titleInput.trim() && !moduleContent.trim()) return;

    if (editingId) {
      const updatedModule: CustomModule = { id: editingId, title: titleInput.trim(), content: moduleContent, appliesTo: appliesToState };
      const updated = modules.map(m => (m.id === editingId ? updatedModule : m));
      setModules(updated);
      onChange(updated);
      emitSaveModuleEvent(updatedModule);
    } else {
      const id = Math.random().toString(36).substr(2, 9);
      const newModule: CustomModule = { id, title: titleInput.trim(), content: moduleContent, appliesTo: appliesToState };
      const updated = [newModule, ...modules];
      setModules(updated);
      onChange(updated);
      emitSaveModuleEvent(newModule);
    }
    cancelEdit();
  };

  const toggleAppliesTo = (type: QuoteType) => {
    setAppliesToState(prev => prev.includes(type) ? prev.filter(p => p !== type) : [...prev, type]);
  };

  const handleDragStart = (e: React.DragEvent, id: string) => {
    setDraggedId(id);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDrop = (e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    if (!draggedId || draggedId === targetId) return;
    const fromIndex = modules.findIndex(m => m.id === draggedId);
    const toIndex = modules.findIndex(m => m.id === targetId);
    const arr = [...modules];
    const [item] = arr.splice(fromIndex, 1);
    arr.splice(toIndex, 0, item);
    setModules(arr);
    onChange(arr);
    setDraggedId(null);
  };

  return (
    <div className="bg-white dark:bg-slate-800 rounded-2xl p-6 shadow-sm border border-slate-100 dark:border-slate-700 space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <FileText size={18} className="text-brand-600" />
          <span className="font-bold text-slate-800 dark:text-white">Moduli Salvati</span>
        </div>
        <button onClick={startCreate} className="w-10 h-10 rounded-full bg-brand-50 dark:bg-brand-500/10 text-brand-600 flex items-center justify-center hover:bg-brand-100 transition-all">
          <Plus size={20} />
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-5 gap-6">
        <div className="md:col-span-2 space-y-2 max-h-[500px] overflow-y-auto no-scrollbar">
          {modules.map((m) => (
            <div
              key={m.id}
              draggable
              onDragStart={(e) => handleDragStart(e, m.id)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => handleDrop(e, m.id)}
              onClick={() => startEdit(m)}
              className={`p-4 rounded-xl border transition-all cursor-pointer group ${editingId === m.id ? 'border-brand-500 bg-brand-50/50 dark:bg-brand-500/10' : 'border-slate-100 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 hover:border-brand-300'}`}
            >
              <div className="flex justify-between items-start gap-2">
                <div className="min-w-0 flex-1">
                  <h4 className="font-bold text-sm text-slate-900 dark:text-white truncate">{m.title || 'Senza titolo'}</h4>
                  <div className="mt-2 flex gap-1 flex-wrap">
                    {m.appliesTo?.map(a => (
                      <span key={a} className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-white dark:bg-slate-800 text-slate-500 border border-slate-100 dark:border-slate-700">{a}</span>
                    ))}
                  </div>
                </div>
                <button onClick={(e) => { e.stopPropagation(); setConfirmDeleteId(m.id); }} className="p-2 text-slate-400 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-all">
                  <Trash2 size={16} />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="md:col-span-3">
          {isCreating || editingId ? (
            <div className="space-y-4 animate-fade-in">
              <input 
                value={titleInput} 
                onChange={(e) => setTitleInput(e.target.value)} 
                placeholder="Titolo modulo..." 
                className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold outline-none focus:ring-2 focus:ring-brand-500/20"
              />
              
              <div className="flex gap-2 pb-2 overflow-x-auto no-scrollbar">
                {[QuoteType.INTERNI, QuoteType.ESTERNI, QuoteType.GENERICA].map(type => (
                  <button 
                    key={type} 
                    onClick={() => toggleAppliesTo(type)}
                    className={`px-3 py-1.5 rounded-full text-[10px] font-black uppercase border transition-all ${appliesToState.includes(type) ? 'bg-slate-900 border-slate-900 text-white' : 'bg-white dark:bg-slate-800 text-slate-400 border-slate-200 dark:border-slate-700'}`}
                  >
                    {type}
                  </button>
                ))}
              </div>

              <RichTextEditor 
                content={moduleContent} 
                onChange={setModuleContent} 
                minHeight="300px"
                label="Contenuto del modulo"
              />

              <div className="flex gap-3 pt-2">
                <button onClick={cancelEdit} className="flex-1 py-3 rounded-xl bg-slate-100 dark:bg-slate-700 font-bold text-sm text-slate-600 dark:text-slate-300">Annulla</button>
                <button onClick={saveModule} className="flex-1 py-3 rounded-xl bg-brand-600 text-white font-bold text-sm shadow-lg shadow-brand-500/20 flex items-center justify-center gap-2">
                  <Check size={18} /> Salva
                </button>
              </div>
            </div>
          ) : (
            <div className="h-full min-h-[300px] flex flex-col items-center justify-center text-center p-8 bg-slate-50 dark:bg-slate-900/30 rounded-3xl border-2 border-dashed border-slate-200 dark:border-slate-700">
               <FileText size={48} className="text-slate-200 dark:text-slate-700 mb-4" />
               <h4 className="font-bold text-slate-400">Seleziona un modulo per modificarlo o creane uno nuovo</h4>
            </div>
          )}
        </div>
      </div>

      {confirmDeleteId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
          <div className="bg-white dark:bg-slate-800 rounded-3xl p-6 max-w-sm w-full shadow-2xl border border-slate-100 dark:border-slate-700">
            <h4 className="font-bold text-lg mb-2">Elimina Modulo</h4>
            <p className="text-sm text-slate-500 mb-6">Sei sicuro di voler eliminare definitivamente questo template?</p>
            <div className="flex gap-3">
              <button onClick={() => setConfirmDeleteId(null)} className="flex-1 py-3 rounded-xl bg-slate-100 dark:bg-slate-700 font-bold text-sm">Annulla</button>
              <button onClick={() => { 
                const updated = modules.filter(m => m.id !== confirmDeleteId);
                setModules(updated);
                onChange(updated);
                emitDeleteModuleEvent(confirmDeleteId!);
                setConfirmDeleteId(null);
              }} className="flex-1 py-3 rounded-xl bg-red-600 text-white font-bold text-sm">Elimina</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ModulesSettingsSection;