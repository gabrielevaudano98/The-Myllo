import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Trash2, FileText, Tag, Edit, Check, X, PlusCircle, Copy, ArrowUp, ArrowDown } from 'lucide-react';
import { QuoteModuleInstance, CustomModule, Quote } from '../types';
import { canMoveInstance, duplicateInstance, moveInstance, planTemplateToggle, removeInstance as withoutInstance, templateInstances, toggleTemplate as toggledTemplate, type MoveDirection } from '../domain/modules';
import { canConfirmDraft, initialModuleEditor, isDraftDirty, moduleEditorReducer, type ModuleEditorAction, type ModuleEditorState } from '../domain/moduleEditor';
import { RichTextEditor } from './RichTextEditor';

export interface ModuleEditingStatus { editing: boolean; dirty: boolean; canSave: boolean }
export interface QuoteWizardStep1Handle {
  /** Confirms the open module; false when it cannot be saved (missing title). */
  save: () => boolean;
  /** Closes the open module restoring its initial value. */
  discard: () => void;
}

interface Props {
  quote: Quote;
  templates: CustomModule[];
  onEditingChange: (status: ModuleEditingStatus) => void;
  onChange: (updates: { customModules?: Quote['customModules']; subject?: string; pdfLanguage?: string }) => void;
}

const createModuleId = () => globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2, 11);

const QuoteWizardStep1 = forwardRef<QuoteWizardStep1Handle, Props>(({ quote, templates, onChange, onEditingChange }, ref) => {
  const [editor, setEditor] = useState<ModuleEditorState>(() => initialModuleEditor(quote.customModules || []));
  const editorRef = useRef(editor);
  const [localSubject, setLocalSubject] = useState(quote.subject || '');
  const [localLanguage, setLocalLanguage] = useState<string | undefined>(quote.pdfLanguage || undefined);
  const [notice, setNotice] = useState('');
  const newButtonRef = useRef<HTMLButtonElement>(null);
  const editButtons = useRef(new Map<string, HTMLButtonElement>());
  const moveButtons = useRef(new Map<string, HTMLButtonElement>());
  const [moveAnnouncement, setMoveAnnouncement] = useState('');
  const selected = editor.items;
  const draft = editor.draft;
  const editingInstanceId = draft?.instanceId ?? null;

  const emitChange = (items: QuoteModuleInstance[], subject: string, lang?: string) => {
    onChange({ customModules: items, subject, ...(lang ? { pdfLanguage: lang } : {}) });
  };

  // Synchronous reducer through a ref: a double confirm sees the closed draft and does nothing.
  const dispatch = (action: ModuleEditorAction) => {
    const previous = editorRef.current;
    const next = moduleEditorReducer(previous, action);
    if (next === previous) return previous;
    editorRef.current = next;
    setEditor(next);
    if (action.type !== 'reset' && next.items !== previous.items) emitChange(next.items, localSubject, localLanguage);
    return next;
  };

  const dirty = isDraftDirty(draft);
  const canSave = canConfirmDraft(draft);
  useEffect(() => onEditingChange({ editing: draft !== null, dirty, canSave }), [draft !== null, dirty, canSave, onEditingChange]);
  // Leaving the step unmounts the editor in the same render: report that nothing is open any more.
  const editingChangeRef = useRef(onEditingChange);
  editingChangeRef.current = onEditingChange;
  useEffect(() => () => editingChangeRef.current({ editing: false, dirty: false, canSave: false }), []);

  useImperativeHandle(ref, () => ({
    save: () => dispatch({ type: 'confirm' }).draft === null,
    discard: () => { dispatch({ type: 'cancel' }); },
  }));

  useEffect(() => {
    dispatch({ type: 'reset', items: quote.customModules || [] });
    setNotice('');
    setLocalSubject(quote.subject || '');
    setLocalLanguage(quote.pdfLanguage || undefined);
  }, [quote.id]);

  // Return the focus to the module just confirmed or cancelled.
  useEffect(() => {
    const focus = editor.focus;
    if (!focus) return;
    if (focus === 'new') newButtonRef.current?.focus();
    else editButtons.current.get(focus.instanceId)?.focus();
  }, [editor.focus]);

  const toggleTemplate = (tmpl: CustomModule) => {
    const items = editorRef.current.items;
    const plan = planTemplateToggle(items, tmpl.id);
    if (plan.kind === 'ambiguous') {
      setNotice(`“${tmpl.title || 'Senza titolo'}” è presente ${plan.count} volte: rimuovi dall’elenco la copia da eliminare.`);
      return;
    }
    if (plan.kind === 'remove' && plan.instance.edited &&
        !window.confirm(`Il modulo “${plan.instance.title || 'Senza titolo'}” è stato modificato in questo preventivo. Rimuoverlo?`)) return;
    setNotice('');
    dispatch({ type: 'setItems', items: toggledTemplate(items, tmpl, createModuleId()) });
  };

  const addCustomInstance = () => { setNotice(''); dispatch({ type: 'startNew', id: createModuleId() }); };

  const removeInstance = (id: string) => {
    setNotice('');
    dispatch({ type: 'setItems', items: withoutInstance(editorRef.current.items, id) });
  };

  const duplicate = (id: string) => {
    setNotice('');
    const newId = createModuleId();
    const next = dispatch({ type: 'setItems', items: duplicateInstance(editorRef.current.items, id, newId) });
    if (next.items.some(item => item.id === newId)) requestAnimationFrame(() => editButtons.current.get(newId)?.focus());
  };

  // Manual order of the quote's clauses (#100): changes only the instance order, never the template library.
  const move = (id: string, direction: MoveDirection) => {
    const before = editorRef.current.items;
    if (!canMoveInstance(before, id, direction)) return;
    setNotice('');
    const next = dispatch({ type: 'setItems', items: moveInstance(before, id, direction) });
    const position = next.items.findIndex(item => item.id === id) + 1;
    setMoveAnnouncement(`Spostato in posizione ${position} di ${next.items.length}`);
    // The same button keeps focus; at a boundary the button becomes disabled, so focus goes to the other arrow.
    requestAnimationFrame(() => {
      const same = moveButtons.current.get(`${id}:${direction}`);
      const other = moveButtons.current.get(`${id}:${direction === 'up' ? 'down' : 'up'}`);
      (same && !same.disabled ? same : other)?.focus();
    });
  };

  const cancelEditing = () => { dispatch({ type: 'cancel' }); };
  const startEditing = (m: QuoteModuleInstance) => { setNotice(''); dispatch({ type: 'startEdit', id: m.id }); };
  const saveEditedInstance = () => { dispatch({ type: 'confirm' }); };
  const editingTitle = draft?.title ?? '';
  const editingContent = draft?.content || '<p><br></p>';
  const setEditingTitle = (value: string) => { dispatch({ type: 'title', value }); };
  const setEditingContent = (value: string) => { dispatch({ type: 'content', value }); };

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
              ref={newButtonRef} onClick={addCustomInstance} disabled={!!editingInstanceId}
              className="flex-shrink-0 w-full min-h-[3rem] md:h-12 flex flex-col md:flex-row items-center justify-center rounded-xl border-2 border-dashed border-slate-200 dark:border-slate-700 text-slate-400 hover:border-brand-400 transition-all bg-white/50 dark:bg-slate-800/50"
            >
              <PlusCircle size={16} className="mb-0.5 md:mb-0 md:mr-2" />
              <span className="text-xs font-black uppercase">Nuovo modulo</span>
            </button>

            {templates.map(t => {
              const copies = templateInstances(selected, t.id).length;
              const isSelected = copies > 0;
              return (
                <button
                  key={t.id}
                  onClick={() => toggleTemplate(t)} disabled={!!editingInstanceId} aria-pressed={isSelected}
                  className={`flex-shrink-0 min-w-0 md:w-full min-h-[3rem] md:h-auto md:py-3 px-4 rounded-xl transition-all border text-center md:text-left flex flex-col justify-center gap-1 ${isSelected ? 'bg-brand-600 border-brand-600 text-white shadow-md' : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-brand-400'}`}
                >
                  <div className="font-bold text-sm leading-tight whitespace-normal break-words">{t.title}</div>
                  <div className={`text-[8px] md:text-[9px] font-bold uppercase tracking-wider opacity-60 mt-0.5`}>
                    {copies > 1 ? `${copies} copie` : isSelected ? 'Selezionato' : 'Seleziona'}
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

           {notice && <p role="status" className="text-sm text-slate-500 px-2">{notice}</p>}
           <p aria-live="polite" className="sr-only">{moveAnnouncement}</p>
           {draft?.isNew && <div className="space-y-3 rounded-2xl border border-brand-500 bg-white dark:bg-slate-800 p-4">
             <p className="font-semibold">Nuovo modulo · bozza</p>
             <p className="text-sm text-slate-500">Conferma per aggiungerlo al preventivo.</p>
             <label className="block text-sm">Titolo
               <input autoFocus value={editingTitle} onChange={e => setEditingTitle(e.target.value)} placeholder="Titolo modulo..." className="w-full rounded-xl border p-2" />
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
                              {s.edited && s.templateId && <span className="text-[9px] font-bold uppercase tracking-wider text-brand-600">Modificato nel preventivo</span>}
                              <div
                                className="text-[10px] text-slate-400 line-clamp-1 mt-0.5 leading-relaxed pointer-events-none opacity-80"
                                >{new DOMParser().parseFromString(s.content, 'text/html').body.textContent}</div>
                           </div>
                        </div>
                        <div className="flex gap-1 shrink-0">
                           <button ref={element => { if (element) moveButtons.current.set(`${s.id}:up`, element); else moveButtons.current.delete(`${s.id}:up`); }} onClick={() => move(s.id, 'up')} disabled={!!editingInstanceId || !canMoveInstance(selected, s.id, 'up')} aria-label={`Sposta sopra ${s.title || 'modulo'}`} className="p-1.5 text-slate-400 hover:text-brand-600 transition-colors disabled:opacity-30 disabled:hover:text-slate-400"><ArrowUp size={14}/></button>
                           <button ref={element => { if (element) moveButtons.current.set(`${s.id}:down`, element); else moveButtons.current.delete(`${s.id}:down`); }} onClick={() => move(s.id, 'down')} disabled={!!editingInstanceId || !canMoveInstance(selected, s.id, 'down')} aria-label={`Sposta sotto ${s.title || 'modulo'}`} className="p-1.5 text-slate-400 hover:text-brand-600 transition-colors disabled:opacity-30 disabled:hover:text-slate-400"><ArrowDown size={14}/></button>
                           <button ref={element => { if (element) editButtons.current.set(s.id, element); else editButtons.current.delete(s.id); }} onClick={() => startEditing(s)} disabled={!!editingInstanceId} aria-label={`Modifica ${s.title || 'modulo'}`} className="p-1.5 text-slate-400 hover:text-brand-600 transition-colors"><Edit size={14}/></button>
                           <button onClick={() => duplicate(s.id)} disabled={!!editingInstanceId} aria-label={`Duplica ${s.title || 'modulo'}`} className="p-1.5 text-slate-400 hover:text-brand-600 transition-colors"><Copy size={14}/></button>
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
});

QuoteWizardStep1.displayName = 'QuoteWizardStep1';

export default QuoteWizardStep1;
