import React, { useState, useEffect, useRef } from 'react';
import { Button } from './Button';
import { X, Check, Edit, Trash2, FileText, PlusCircle } from 'lucide-react';
import { CustomModule, QuoteModuleInstance, QuoteType } from '../types';
import { insertUnorderedList } from '../src/utils/editor';
import Portal from './Portal';

interface ModulesManagerProps {
  isOpen?: boolean;
  templates: CustomModule[];
  initialModules?: QuoteModuleInstance[];
  onCancel: () => void;
  onConfirm: (modules: QuoteModuleInstance[]) => void;
}

export const ModulesManager: React.FC<ModulesManagerProps> = ({ templates, initialModules = [], onCancel, onConfirm }) => {
  const [selected, setSelected] = useState<QuoteModuleInstance[]>(() => initialModules.map(m => ({ ...m })));
  const [editingTemplate, setEditingTemplate] = useState<CustomModule | null>(null);
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editedTemplates, setEditedTemplates] = useState<Record<string, CustomModule>>({});
  const [confirmRemove, setConfirmRemove] = useState<{ id: string; name?: string } | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);

  useEffect(() => {
    setSelected(initialModules.map(m => ({ ...m })));
  }, [initialModules]);

  const focusEditor = () => {
    setTimeout(() => {
      const el = document.getElementById('module-editor') as HTMLDivElement | null;
      el?.focus();
    }, 50);
  };

  const startCreate = () => {
    setIsEditorOpen(true);
    setEditingTemplate({ id: Math.random().toString(36).substr(2,9), title: '', content: '<p></p>', appliesTo: [] });
    focusEditor();
  };

  const startEdit = (m: CustomModule) => {
    setEditingTemplate({ ...m });
    setIsEditorOpen(true);
    focusEditor();
  };

  const cancelEdit = () => {
    setEditingTemplate(null);
    setIsEditorOpen(false);
  };

  // Helper: emit save event so App can persist & backup changes
  const emitSaveModuleEvent = (module: CustomModule) => {
    try {
      window.dispatchEvent(new CustomEvent('save-module-to-settings', { detail: module }));
    } catch {
      // ignore
    }
  };

  // Emit delete event so App can remove from remote backup
  const emitDeleteModuleEvent = (moduleId: string) => {
    try {
      window.dispatchEvent(new CustomEvent('delete-module-from-settings', { detail: { id: moduleId } }));
    } catch {
      // ignore
    }
  };

  const saveModule = (m: CustomModule) => {
    const updated = { ...m };
    setEditedTemplates(prev => ({ ...prev, [updated.id]: updated }));
    emitSaveModuleEvent(updated);
    setIsEditorOpen(false);
    setEditingTemplate(null);
  };

  const confirmDelete = () => {
    if (!confirmRemove) return;
    setSelected(prev => prev.filter(m => m.id !== confirmRemove.id));
    emitDeleteModuleEvent(confirmRemove.id);
    setConfirmRemove(null);
  };

  // Drag & drop helpers
  const handleDragStart = (e: React.DragEvent, id: string) => {
    setDraggedId(id);
    e.dataTransfer.effectAllowed = 'move';
    e.currentTarget.classList.add('opacity-60');
  };

  const handleDragEnd = (e: React.DragEvent) => {
    setDraggedId(null);
    e.currentTarget.classList.remove('opacity-60');
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };

  const handleDrop = (e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    if (!draggedId || draggedId === targetId) return;
    const fromIndex = templates.findIndex(t => t.id === draggedId);
    const toIndex = templates.findIndex(t => t.id === targetId);
    if (fromIndex < 0 || toIndex < 0) return;
    const arr = [...templates];
    const [item] = arr.splice(fromIndex, 1);
    arr.splice(toIndex, 0, item);
    // Reordering templates here is a UI-only effect; saving order persisted via settings is out of scope here.
    setDraggedId(null);
  };

  const toggleSelect = (tmpl: CustomModule) => {
    const effective = editedTemplates[tmpl.id] || tmpl;
    const exists = selected.some(s => s.title === effective.title && s.content === effective.content);
    if (exists) setSelected(prev => prev.filter(s => !(s.title === effective.title && s.content === effective.content)));
    else setSelected(prev => [...prev, { id: Math.random().toString(36).substr(2,9), title: effective.title, content: effective.content }]);
  };

  const getPreviewText = (html?: string, max = 120) => {
    const content = html || '';
    try {
      if (typeof document !== 'undefined') {
        const tmp = document.createElement('div');
        tmp.innerHTML = content;
        const txt = (tmp.textContent || tmp.innerText || '').trim().replace(/\s+/g, ' ');
        return txt.length > max ? txt.slice(0, max).trim() + '…' : txt;
      } else {
        const stripped = content.replace(/<\/?[^>]+(>|$)/g, "");
        return stripped.length > max ? stripped.slice(0, max).trim() + '…' : stripped;
      }
    } catch {
      return content.slice(0, max);
    }
  };

  return (
    <Portal>
      <div className="fixed inset-0 z-50 flex items-start justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
        <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl w-full max-w-4xl h-[90vh] overflow-hidden flex flex-col">
          <div className="p-4 border-b border-slate-100 dark:border-slate-700 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <FileText size={20} className="text-slate-700 dark:text-slate-200" aria-hidden />
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">Gestisci moduli rapidi</h3>
            </div>

            <div className="flex items-center gap-2">
              <button aria-label="Chiudi" title="Chiudi" onClick={onCancel} className="p-2 rounded-md bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800">
                <X size={16} />
              </button>
              <button aria-label="Conferma selezione" title="Conferma" onClick={() => onConfirm(selected)} className="p-2 rounded-md bg-emerald-600 text-white">
                <Check size={16} />
              </button>
            </div>
          </div>

          <div className="p-4 overflow-y-auto flex-1 space-y-4">
            {/* Templates selector */}
            <div>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <FileText size={16} className="text-slate-600 dark:text-slate-300" aria-hidden />
                  <span className="text-sm font-bold text-slate-700 dark:text-slate-200">Modelli disponibili</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="text-xs text-slate-400">{templates.length} modelli</div>
                  <button aria-label="Crea nuovo template" title="Nuovo" onClick={startCreate} className="p-2 rounded-md bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800">
                    <PlusCircle size={16} />
                  </button>
                </div>
              </div>

              <div className="flex flex-row sm:flex-col gap-2 overflow-x-auto sm:overflow-auto pb-2 no-scrollbar">
                {templates.map(t => {
                  const effective = editedTemplates[t.id] || t;
                  const isSelected = selected.some(s => s.title === effective.title && s.content === effective.content);
                  return (
                    <div key={t.id} className="p-3 rounded-lg border border-slate-100 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 flex items-start gap-3 hover:shadow-md transition-shadow cursor-pointer flex-shrink-0 w-[240px] sm:w-auto">
                      <div className="flex-1 min-w-0">
                        <div className="font-semibold text-slate-800 dark:text-white truncate">{effective.title || 'Senza titolo'}</div>
                        <div className="text-xs text-slate-400 mt-1 line-clamp-2">{getPreviewText(effective.content, 120)}</div>
                        <div className="mt-2 flex gap-2">
                          <button onClick={() => toggleSelect(t)} className={`px-3 py-2 rounded-full text-xs font-bold ${isSelected ? 'bg-brand-600 text-white' : 'bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-600'}`}>
                            {isSelected ? '✓ Selezionato' : '+ Aggiungi'}
                          </button>
                          <button onClick={() => startEdit(t)} className="p-2 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-700" title="Modifica">
                            <Edit size={14} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Selected list with reorder and removal */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <FileText size={16} className="text-slate-600 dark:text-slate-300" aria-hidden />
                  <span className="text-sm font-bold text-slate-700 dark:text-slate-200">Moduli selezionati</span>
                </div>
                <div className="text-xs text-slate-400 hidden sm:block">Trascina per riordinare</div>
              </div>

              <div className="space-y-3">
                {selected.length === 0 && <div className="text-sm text-slate-400">Nessun modulo selezionato. Aggiungi un modello dall’elenco.</div>}

                {selected.map((m) => (
                  <div
                    key={m.id}
                    draggable
                    onDragStart={(e) => handleDragStart(e, m.id)}
                    onDragOver={handleDragOver}
                    onDrop={(e) => handleDrop(e, m.id)}
                    onDragEnd={handleDragEnd}
                    className="p-3 rounded-lg border border-slate-100 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 flex items-start gap-3 hover:shadow-md transition-shadow cursor-grab"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold text-slate-800 dark:text-white truncate">{m.title || 'Senza titolo'}</div>
                      <div className="text-xs text-slate-400 line-clamp-2 mt-1">{getPreviewText(m.content, 140)}</div>
                    </div>
                    <div className="flex gap-2 items-start">
                      <button onClick={() => setConfirmRemove({ id: m.id })} className="p-2 rounded-md text-red-500 hover:text-red-600" title="Rimuovi">
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Editor modal for templates */}
            {isEditorOpen && editingTemplate && (
              <div className="fixed inset-0 z-60 flex items-center justify-center p-4">
                <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl w-full max-w-2xl h-[70vh] overflow-hidden flex flex-col border border-slate-200 dark:border-slate-700">
                  <div className="p-4 border-b border-slate-100 dark:border-slate-700 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <FileText size={16} className="text-slate-700 dark:text-slate-200" />
                      <div className="text-sm font-bold">Editor modulo</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button aria-label="Annulla modifica" onClick={cancelEdit} className="p-2 rounded-md bg-slate-50 dark:bg-slate-900">
                        <X size={14} />
                      </button>
                      <button aria-label="Salva modulo" onClick={() => { saveModule(editingTemplate); }} className="p-2 rounded-md bg-emerald-600 text-white">
                        <Check size={14} />
                      </button>
                    </div>
                  </div>

                  <EditorArea
                    initial={editingTemplate}
                    onClose={cancelEdit}
                    onSave={(updated) => {
                      setEditedTemplates(prev => ({ ...prev, [updated.id]: updated }));
                      setIsEditorOpen(false);
                      setEditingTemplate(null);
                      emitSaveModuleEvent(updated);
                    }}
                  />
                </div>
              </div>
            )}

            {confirmRemove && (
              <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
                <div className="bg-white dark:bg-slate-800 rounded-2xl p-6 max-w-md w-full border border-slate-100 dark:border-slate-700">
                  <h4 className="font-bold text-lg mb-2">Eliminare il modulo?</h4>
                  <p className="text-sm text-slate-500 mb-6">Il modulo verrà tolto dalla selezione.</p>
                  <div className="flex justify-end gap-3">
                    <Button variant="secondary" onClick={() => setConfirmRemove(null)}>Annulla</Button>
                    <Button variant="danger" onClick={confirmDelete}>Elimina modulo</Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </Portal>
  );
};

// EditorArea unchanged (keeps same behavior)
const EditorArea: React.FC<{
  initial: CustomModule | null;
  onClose: () => void;
  onSave: (m: CustomModule) => void;
}> = ({ initial, onClose, onSave }) => {
  const [module, setModule] = useState<CustomModule>(() => initial ? { ...initial } : { id: '', title: '', content: '<p></p>', appliesTo: [] });
  const editorRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (initial) setModule({ ...initial });
  }, [initial]);

  const toggleAppliesTo = (type: QuoteType) => {
    const arr = module.appliesTo || [];
    if (arr.includes(type)) {
      setModule({ ...module, appliesTo: arr.filter(a => a !== type) });
    } else {
      setModule({ ...module, appliesTo: [...arr, type] });
    }
  };

  const insertHeading = (level = 3) => {
    const tag = `H${level}`;
    try {
      const supported = typeof document !== 'undefined' && (document as any).queryCommandSupported && (document as any).queryCommandSupported('formatBlock');
      if (supported) {
        document.execCommand('formatBlock', false, tag);
        if (editorRef.current) setModule(prev => ({ ...prev, content: editorRef.current!.innerHTML }));
        editorRef.current?.focus();
        return;
      }
    } catch {
      // fallback below
    }

    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) {
      const h = document.createElement(`h${level}`);
      h.textContent = 'Titolo';
      editorRef.current?.appendChild(h);
      setModule(prev => ({ ...prev, content: editorRef.current!.innerHTML }));
      editorRef.current?.focus();
      return;
    }

    const range = sel.getRangeAt(0);

    if (range.collapsed) {
      const h = document.createElement(`h${level}`);
      h.innerHTML = '<br>';
      range.insertNode(h);

      const newRange = document.createRange();
      newRange.setStart(h, 0);
      newRange.collapse(true);
      sel.removeAllRanges();
      sel.addRange(newRange);

      editorRef.current?.normalize();
      setModule(prev => ({ ...prev, content: editorRef.current!.innerHTML }));
      editorRef.current?.focus();
      return;
    }

    try {
      const extracted = range.extractContents();
      const h = document.createElement(`h${level}`);
      h.appendChild(extracted);
      range.insertNode(h);

      const newRange = document.createRange();
      newRange.setStartAfter(h);
      newRange.collapse(true);
      sel.removeAllRanges();
      sel.addRange(newRange);

      editorRef.current?.normalize();
      setModule(prev => ({ ...prev, content: editorRef.current!.innerHTML }));
      editorRef.current?.focus();
      return;
    } catch (e) {
      const h = document.createElement(`h${level}`);
      h.textContent = 'Titolo';
      editorRef.current?.appendChild(h);
      setModule(prev => ({ ...prev, content: editorRef.current!.innerHTML }));
      editorRef.current?.focus();
      return;
    }
  };

  useEffect(() => {
    if (initial && editorRef.current) {
      editorRef.current.innerHTML = initial.content || '<p></p>';
    }
  }, [initial]);

  return (
    <div className="flex-1 overflow-auto p-4">
      <div className="flex items-center justify-between mb-4">
        <input 
          value={module.title} 
          onChange={(e) => setModule({ ...module, title: e.target.value })} 
          placeholder="Titolo" 
          className="w-full p-3 rounded border border-slate-200 dark:border-slate-700 border-l-4 border-l-slate-600 dark:border-l-slate-400 bg-white dark:bg-slate-800" 
        />
      </div>

      <div className="mb-3 flex items-center gap-2">
        <div className="text-sm font-semibold text-slate-500">Applicabile a</div>
        <button onClick={() => toggleAppliesTo(QuoteType.INTERNI)} className={`px-2 py-1 rounded text-xs font-semibold ${module.appliesTo?.includes(QuoteType.INTERNI) ? 'bg-slate-900 text-white' : 'bg-slate-50 dark:bg-slate-800'}`}>Interni</button>
        <button onClick={() => toggleAppliesTo(QuoteType.ESTERNI)} className={`px-2 py-1 rounded text-xs font-semibold ${module.appliesTo?.includes(QuoteType.ESTERNI) ? 'bg-slate-900 text-white' : 'bg-slate-50 dark:bg-slate-800'}`}>Esterni</button>
        <button onClick={() => toggleAppliesTo(QuoteType.GENERICA)} className={`px-2 py-1 rounded text-xs font-semibold ${module.appliesTo?.includes(QuoteType.GENERICA) ? 'bg-slate-900 text-white' : 'bg-slate-50 dark:bg-slate-800'}`}>Generico</button>
      </div>

      <div className="bg-slate-50 dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-700 overflow-hidden">
        <div className="p-2 flex items-center gap-2">
          <button onClick={() => document.execCommand('bold')} className="px-2 py-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800">B</button>
          <button onClick={() => document.execCommand('italic')} className="px-2 py-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800">I</button>
          <button onClick={() => document.execCommand('underline')} className="px-2 py-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800">U</button>
          <button onClick={() => insertUnorderedList(editorRef.current)} className="px-2 py-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800">• Elenco</button>
          <button onClick={() => insertHeading(3)} className="px-2 py-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 font-bold">H</button>
        </div>

        <div className="p-3">
          <div
            id="module-editor"
            ref={editorRef}
            contentEditable
            suppressContentEditableWarning
            onInput={() => setModule(prev => ({ ...prev, content: editorRef.current?.innerHTML || prev.content }))}
            className="min-h-[200px] prose prose-sm max-w-full p-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 border-l-4 border-l-slate-600 dark:border-l-slate-400 outline-none"
            dangerouslySetInnerHTML={{ __html: module.content || '<p></p>' }}
          />
        </div>
      </div>

      <div className="mt-3 flex items-center gap-3">
        <button aria-label="Annulla editor" onClick={onClose} className="py-2 px-3 rounded-md bg-slate-50 dark:bg-slate-900">
          <X size={14} />
        </button>
        <button aria-label="Salva modulo" onClick={() => onSave({ ...module, content: editorRef.current?.innerHTML || module.content })} className="py-2 px-3 rounded-md bg-emerald-600 text-white">
          <Check size={14} />
        </button>
      </div>
    </div>
  );
};