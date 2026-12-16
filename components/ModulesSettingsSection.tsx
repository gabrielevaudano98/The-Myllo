import React, { useEffect, useRef, useState } from 'react';
import { Trash2, Edit, Plus, X, Check, FileText } from 'lucide-react';
import { CustomModule, QuoteType } from '../types';
import { insertUnorderedList } from '../src/utils/editor';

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
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const editorRef = useRef<HTMLDivElement | null>(null);

  const [moduleContent, setModuleContent] = useState<string>('');
  const [appliesToState, setAppliesToState] = useState<QuoteType[]>([]);

  useEffect(() => {
    setModules(savedModules || []);
  }, [savedModules]);

  const showStatus = (msg: string) => {
    setStatusMessage(msg);
    window.setTimeout(() => setStatusMessage(null), 2500);
  };

  const focusEditor = () => {
    setTimeout(() => {
      editorRef.current?.focus();
      const el = editorRef.current;
      if (el) {
        const range = document.createRange();
        range.selectNodeContents(el);
        range.collapse(false);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
      }
    }, 50);
  };

  const loadIntoEditor = (html: string) => {
    setModuleContent(html || '<p></p>');
    if (editorRef.current) editorRef.current.innerHTML = html || '<p></p>';
  };

  const startCreate = () => {
    setIsCreating(true);
    setEditingId(null);
    setTitleInput('');
    setAppliesToState([]);
    loadIntoEditor('<p></p>');
    focusEditor();
  };

  const startEdit = (m: CustomModule) => {
    setEditingId(m.id);
    setIsCreating(false);
    setTitleInput(m.title || '');
    setAppliesToState(m.appliesTo ? [...m.appliesTo] : []);
    loadIntoEditor(m.content || '<p></p>');
    focusEditor();
  };

  const cancelEdit = () => {
    setEditingId(null);
    setIsCreating(false);
    setTitleInput('');
    setAppliesToState([]);
    setModuleContent('');
    if (editorRef.current) editorRef.current.innerHTML = '';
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

  const saveModule = () => {
    const content = editorRef.current?.innerHTML || moduleContent || '<p></p>';
    const trimmed = (content || '').replace(/^\s+|\s+$/g, '');
    if (!titleInput.trim() && (!trimmed || trimmed === '<p></p>')) {
      showStatus('Niente da salvare');
      return;
    }

    if (editingId) {
      const updatedModule: CustomModule = { id: editingId, title: titleInput.trim(), content, appliesTo: appliesToState };
      const updated = modules.map(m => (m.id === editingId ? updatedModule : m));
      setModules(updated);
      onChange(updated);
      emitSaveModuleEvent(updatedModule);
      showStatus('Modulo aggiornato e inviato al backup');
    } else {
      const id = Math.random().toString(36).substr(2, 9);
      const newModule: CustomModule = { id, title: titleInput.trim(), content, appliesTo: appliesToState };
      const updated = [newModule, ...modules];
      setModules(updated);
      onChange(updated);
      emitSaveModuleEvent(newModule);
      showStatus('Modulo creato e inviato al backup');
    }

    cancelEdit();
  };

  const requestDelete = (id: string) => {
    setConfirmDeleteId(id);
  };

  const confirmDelete = () => {
    if (!confirmDeleteId) return;
    const updated = modules.filter(m => m.id !== confirmDeleteId);
    setModules(updated);
    onChange(updated);
    emitDeleteModuleEvent(confirmDeleteId);
    setConfirmDeleteId(null);
    showStatus('Modulo rimosso e richiesta di eliminazione inviata al backup');
  };

  const cancelDelete = () => setConfirmDeleteId(null);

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
    const fromIndex = modules.findIndex(m => m.id === draggedId);
    const toIndex = modules.findIndex(m => m.id === targetId);
    if (fromIndex < 0 || toIndex < 0) return;
    const arr = [...modules];
    const [item] = arr.splice(fromIndex, 1);
    arr.splice(toIndex, 0, item);
    setModules(arr);
    onChange(arr);
    showStatus('Ordine aggiornato');
  };

  const toggleAppliesTo = (type: QuoteType) => {
    setAppliesToState(prev => {
      if (prev.includes(type)) return prev.filter(p => p !== type);
      return [...prev, type];
    });
  };

  const execFormat = (cmd: 'bold' | 'italic' | 'underline') => {
    try {
      document.execCommand(cmd);
    } catch {
      // ignore
    } finally {
      setModuleContent(editorRef.current?.innerHTML || '');
      focusEditor();
    }
  };

  const handleInsertList = () => {
    insertUnorderedList(editorRef.current);
    setModuleContent(editorRef.current?.innerHTML || '');
    focusEditor();
  };

  const insertHeading = (level = 3) => {
    const tag = `H${level}`;
    try {
      const supported = typeof document !== 'undefined' && (document as any).queryCommandSupported && (document as any).queryCommandSupported('formatBlock');
      if (supported) {
        document.execCommand('formatBlock', false, tag);
        setModuleContent(editorRef.current?.innerHTML || '');
        focusEditor();
        return;
      }
    } catch {
      // fallback
    }

    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) {
      const h = document.createElement(`h${level}`);
      h.textContent = 'Titolo';
      editorRef.current?.appendChild(h);
      setModuleContent(editorRef.current?.innerHTML || '');
      focusEditor();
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
      setModuleContent(editorRef.current?.innerHTML || '');
      focusEditor();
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
      setModuleContent(editorRef.current?.innerHTML || '');
      focusEditor();
      return;
    } catch (e) {
      const h = document.createElement(`h${level}`);
      h.textContent = 'Titolo';
      editorRef.current?.appendChild(h);
      setModuleContent(editorRef.current?.innerHTML || '');
      focusEditor();
      return;
    }
  };

  const onEditorInput = () => {
    setModuleContent(editorRef.current?.innerHTML || '');
  };

  return (
    <div className="bg-white dark:bg-slate-800 rounded-2xl p-6 shadow-sm border border-slate-100 dark:border-slate-700 space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <FileText size={18} className="text-brand-600 dark:text-brand-400" />
          <span className="sr-only">Moduli Salvati</span>
        </div>
        <div className="flex items-center gap-3">
          <div className="text-xs text-slate-400">{modules.length} template</div>
          {/* Icon-only button for creating a new module */}
          <button aria-label="Crea nuovo modulo" onClick={startCreate} className="w-10 h-10 p-0 rounded-md bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center">
            <Plus size={16} />
          </button>
        </div>
      </div>

      {/* Make the saved-modules column wider by changing to a 4-column grid on md and giving left col 2 spans */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        {/* Left: templates list - now wider (md:col-span-2) and simplified to only show titles for quick scanning */}
        <div className="md:col-span-2 max-h-[560px] overflow-auto no-scrollbar">
          <div className="flex flex-row md:flex-col gap-2 md:space-y-2 overflow-x-auto md:overflow-auto pb-2 md:pb-0">
            {modules.length === 0 ? (
              <div className="text-sm text-slate-400 p-4 rounded-lg bg-slate-50 dark:bg-slate-900">Nessun modulo creato</div>
            ) : (
              modules.map((m) => (
                <div
                  key={m.id}
                  draggable
                  onDragStart={(e) => handleDragStart(e, m.id)}
                  onDragOver={handleDragOver}
                  onDrop={(e) => handleDrop(e, m.id)}
                  onDragEnd={handleDragEnd}
                  onClick={() => startEdit(m)}
                  className="p-3 rounded-lg border border-slate-100 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:shadow-md transition-shadow cursor-pointer flex items-center gap-3 hover:bg-white dark:hover:bg-slate-800/90"
                >
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold text-slate-800 dark:text-white truncate">{m.title || 'Senza titolo'}</div>
                    {/* description intentionally removed here to keep the scroller compact */}
                    <div className="mt-2 flex gap-2">
                      {(m.appliesTo || []).map(a => (
                        <div key={String(a)} className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 uppercase font-semibold">{a}</div>
                      ))}
                    </div>
                  </div>
                  <div className="flex gap-2 items-start">
                    <button
                      onClick={(e) => { e.stopPropagation(); startEdit(m); }}
                      className="p-2 rounded-md text-slate-500 hover:text-slate-700"
                      title="Modifica"
                      aria-label="Modifica modulo"
                    >
                      <Edit size={16} />
                    </button>
                    <button
                      onClick={(e) => { e.stopPropagation(); requestDelete(m.id); }}
                      className="p-2 rounded-md text-red-500 hover:text-red-600"
                      title="Elimina"
                      aria-label="Elimina modulo"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Right: editor area (md:col-span-2) enlarged so content is readable */}
        <div className="md:col-span-2 rounded-xl border border-slate-100 dark:border-slate-700 bg-white dark:bg-slate-900 p-4">
          {(isCreating || editingId) ? (
            <>
              <div className="flex items-center justify-between mb-3">
                <div>
                  <div className="text-xs font-bold text-slate-700 dark:text-slate-200">Editor Modulo</div>
                </div>
                <div className="text-xs text-slate-400">{statusMessage ?? ''}</div>
              </div>

              <input
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                placeholder="Titolo modulo (opzionale)"
                className="w-full p-3 rounded border border-slate-200 dark:border-slate-700 border-l-4 border-l-slate-600 dark:border-l-slate-400 bg-slate-50 dark:bg-slate-800 mb-3 outline-none"
              />

              <div className="mb-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar max-w-full flex-nowrap">
                  <div className="text-[11px] font-semibold text-slate-500 mr-2">APPLICABILE A</div>
                  <div className="flex items-center gap-2">
                    <button onClick={() => toggleAppliesTo(QuoteType.INTERNI)} className={`px-3 py-1.5 rounded-full text-xs font-semibold ${appliesToState.includes(QuoteType.INTERNI) ? 'bg-slate-900 text-white' : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`}>INTERNI</button>
                    <button onClick={() => toggleAppliesTo(QuoteType.ESTERNI)} className={`px-3 py-1.5 rounded-full text-xs font-semibold ${appliesToState.includes(QuoteType.ESTERNI) ? 'bg-slate-900 text-white' : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`}>ESTERNI</button>
                    <button onClick={() => toggleAppliesTo(QuoteType.GENERICA)} className={`px-3 py-1.5 rounded-full text-xs font-semibold ${appliesToState.includes(QuoteType.GENERICA) ? 'bg-slate-900 text-white' : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`}>GENERICA</button>
                  </div>
                </div>
              </div>

              <div className="bg-slate-50 dark:bg-slate-900 rounded-md border border-slate-200 dark:border-slate-700 overflow-hidden">
                <div className="p-2 flex items-center gap-2 border-b">
                  <button title="Grassetto (Cmd/Ctrl+B)" onClick={() => execFormat('bold' as any)} className="px-2 py-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800">B</button>
                  <button title="Corsivo (Cmd/Ctrl+I)" onClick={() => execFormat('italic' as any)} className="px-2 py-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800">I</button>
                  <button title="Sottolineato (Cmd/Ctrl+U)" onClick={() => execFormat('underline' as any)} className="px-2 py-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800">U</button>
                  <button title="Elenco puntato" onClick={handleInsertList} className="px-2 py-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800">• LIST</button>
                  <button title="Intestazione H3" onClick={() => insertHeading(3)} className="px-2 py-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 font-bold">H</button>
                </div>

                <div className="p-3">
                  <div
                    ref={editorRef}
                    contentEditable
                    suppressContentEditableWarning
                    onInput={onEditorInput}
                    className="min-h-[340px] prose prose-base max-w-full p-4 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none overflow-auto"
                    aria-label="Editor modulo"
                  />
                </div>
              </div>

              <div className="mt-3 flex items-center gap-3">
                <button aria-label="Annulla modifica" onClick={cancelEdit} className="py-2 px-3 rounded-md bg-slate-50 dark:bg-slate-900"><X size={14} /></button>
                <button aria-label="Salva modulo" onClick={saveModule} className="py-2 px-3 rounded-md bg-emerald-600 text-white"><Check size={14} /></button>
              </div>
            </>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-500">
              <div className="text-lg font-semibold text-slate-700 dark:text-slate-200 mb-2">Seleziona un modulo o creane uno nuovo</div>
              <p className="text-sm mb-4">L'editor apparirà qui quando modificherai o creerai un modulo. Usa H per inserire un H3 e • LIST per elenchi puntati.</p>
              <button aria-label="Crea nuovo modulo" onClick={startCreate} className="w-10 h-10 p-0 rounded-md bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center">
                <Plus size={16} />
              </button>
            </div>
          )}
        </div>
      </div>

      {confirmDeleteId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
          <div className="bg-white dark:bg-slate-800 rounded-2xl p-6 max-w-md w-full border border-slate-100 dark:border-slate-700">
            <h4 className="font-bold text-lg mb-2">Conferma eliminazione</h4>
            <p className="text-sm text-slate-500 mb-6">Sei sicuro di voler eliminare questo modulo? L'azione rimuoverà definitivamente il template dall'elenco.</p>
            <div className="flex justify-end gap-3">
              <button aria-label="Annulla eliminazione" onClick={cancelDelete} className="py-2 px-3 rounded-md bg-slate-50 dark:bg-slate-900"><X size={14} /></button>
              <button aria-label="Conferma eliminazione" onClick={confirmDelete} className="py-2 px-3 rounded-md bg-red-600 text-white"><Trash2 size={14} /></button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ModulesSettingsSection;