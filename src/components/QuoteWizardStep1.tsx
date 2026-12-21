import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Trash2, Pencil, Check, X, Plus, Copy, ArrowUp, ArrowDown } from 'lucide-react';
import { Button, Card, EmptyState, IconButton, InlineStatus, TextField } from '../../components/ui';
import { QuoteModuleInstance, CustomModule, Quote } from '../../types';
import { canMoveInstance, duplicateInstance, moveInstance, planTemplateToggle, removeInstance as withoutInstance, templateInstances, toggleTemplate as toggledTemplate, type MoveDirection } from '../domain/modules';
import { canConfirmDraft, initialModuleEditor, isDraftDirty, moduleEditorReducer, type ModuleDraft, type ModuleEditorAction, type ModuleEditorState } from '../domain/moduleEditor';
import { RichTextEditor } from './RichTextEditor';
import { ConfirmationModal } from './ConfirmationModal';

export interface ModuleEditingStatus { editing: boolean; dirty: boolean; canSave: boolean }
export interface QuoteWizardStep1Handle {
  /** Confirms the open module; false when it cannot be saved (missing title). */
  save: () => boolean;
  /** Closes the open module restoring its initial value. */
  discard: () => void;
  /** The open module with unconfirmed changes, if any. */
  draft: () => ModuleDraft | null;
}

interface Props {
  quote: Quote;
  templates: CustomModule[];
  /** Module left open when the session ended (#4); read on mount. */
  resumeDraft?: ModuleDraft;
  onEditingChange: (status: ModuleEditingStatus) => void;
  onChange: (updates: { customModules?: Quote['customModules'] }) => void;
}

const createModuleId = () => globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2, 11);

const QuoteWizardStep1 = forwardRef<QuoteWizardStep1Handle, Props>(({ quote, templates, resumeDraft, onChange, onEditingChange }, ref) => {
  const [editor, setEditor] = useState<ModuleEditorState>(() => {
    const initial = initialModuleEditor(quote.customModules || []);
    return resumeDraft ? moduleEditorReducer(initial, { type: 'resume', draft: resumeDraft }) : initial;
  });
  const editorRef = useRef(editor);
  const [notice, setNotice] = useState('');
  const [pendingRemove, setPendingRemove] = useState<QuoteModuleInstance | null>(null);
  const newButtonRef = useRef<HTMLButtonElement>(null);
  const editButtons = useRef(new Map<string, HTMLButtonElement>());
  const moveButtons = useRef(new Map<string, HTMLButtonElement>());
  const [moveAnnouncement, setMoveAnnouncement] = useState('');
  const selected = editor.items;
  const draft = editor.draft;
  const editingInstanceId = draft?.instanceId ?? null;

  // Only the module list: subject and language belong to other steps and are never echoed back from here.
  const emitChange = (items: QuoteModuleInstance[]) => { onChange({ customModules: items }); };

  // Synchronous reducer through a ref: a double confirm sees the closed draft and does nothing.
  const dispatch = (action: ModuleEditorAction) => {
    const previous = editorRef.current;
    const next = moduleEditorReducer(previous, action);
    if (next === previous) return previous;
    editorRef.current = next;
    setEditor(next);
    if (action.type !== 'reset' && next.items !== previous.items) emitChange(next.items);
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
    draft: () => isDraftDirty(editorRef.current.draft) ? editorRef.current.draft : null,
  }));

  const loadedQuoteId = useRef(quote.id);
  useEffect(() => {
    if (loadedQuoteId.current === quote.id) return;
    loadedQuoteId.current = quote.id;
    dispatch({ type: 'reset', items: quote.customModules || [] });
    setNotice('');
    setPendingRemove(null);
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
    if (plan.kind === 'remove' && plan.instance.edited) {
      setPendingRemove(plan.instance);
      return;
    }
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

  const plainText = (html: string) => new DOMParser().parseFromString(html, 'text/html').body.textContent?.trim() ?? '';
  const busy = Boolean(editingInstanceId);
  const newButton = (
    <Button ref={newButtonRef} variant="outline" onClick={addCustomInstance} disabled={busy}
      iconStart={<Plus size={18} aria-hidden />}>Nuovo modulo</Button>
  );
  const moduleEditor = (heading: string, isNew: boolean) => (
    <div className="quote-module-editor">
      <div className="quote-module-editor__head">
        <p className="quote-module-editor__title">{heading}</p>
        {!isNew && <IconButton label="Chiudi modifica" icon={<X size={18} />} onClick={cancelEditing} />}
      </div>
      {isNew && <p className="quote-muted">Conferma per aggiungerlo al preventivo. Il modello salvato non cambia.</p>}
      <TextField label={isNew ? 'Titolo' : 'Titolo modulo'} autoFocus={isNew} value={editingTitle} maxLength={120}
        onChange={event => setEditingTitle(event.target.value)} placeholder="Ad esempio «Garanzia»" />
      <RichTextEditor content={editingContent} onChange={setEditingContent} minHeight="160px" />
      <div className="quote-module-editor__actions">
        <Button variant="ghost" onClick={cancelEditing}>Annulla</Button>
        <Button variant="secondary" onClick={saveEditedInstance} disabled={!editingTitle.trim()} iconStart={<Check size={18} aria-hidden />}>Conferma modulo</Button>
      </div>
    </div>
  );

  return (
    <div className="quote-stack quote-modules">
      <Card title="Moduli nel preventivo" headingLevel={3}
        description="Compaiono nel PDF dopo i lavori, in quest’ordine."
        actions={selected.length > 0 || draft?.isNew ? newButton : undefined}>
        {notice && <InlineStatus tone="info" className="quote-modules__notice">{notice}</InlineStatus>}
        <p aria-live="polite" className="sr-only">{moveAnnouncement}</p>
        {draft?.isNew && moduleEditor('Nuovo modulo · bozza', true)}
        {selected.length === 0 ? (
          !draft?.isNew && <EmptyState headingLevel={3} className="quote-modules__empty" title="Nessun modulo nel preventivo"
            description="Scegli un modello qui sotto oppure scrivi un testo solo per questo preventivo." action={newButton} />
        ) : (
          <ol className="quote-module-list">
            {selected.map((s, idx) => (
              <li key={s.id} className="quote-module" data-editing={editingInstanceId === s.id || undefined}>
                {editingInstanceId === s.id ? moduleEditor(`Modifica modulo ${idx + 1}`, false) : (
                  <>
                    <span className="quote-module__index" aria-hidden="true">{idx + 1}</span>
                    <div className="quote-module__text">
                      <p className="quote-module__title">{s.title || 'Senza titolo'}</p>
                      {s.edited && s.templateId && <p className="quote-module__flag">Modificato in questo preventivo</p>}
                      {plainText(s.content) && <p className="quote-module__preview">{plainText(s.content)}</p>}
                    </div>
                    <div className="quote-module__actions">
                      <IconButton ref={element => { if (element) moveButtons.current.set(`${s.id}:up`, element); else moveButtons.current.delete(`${s.id}:up`); }}
                        onClick={() => move(s.id, 'up')} disabled={busy || !canMoveInstance(selected, s.id, 'up')} label={`Sposta sopra ${s.title || 'modulo'}`} icon={<ArrowUp size={18} />} />
                      <IconButton ref={element => { if (element) moveButtons.current.set(`${s.id}:down`, element); else moveButtons.current.delete(`${s.id}:down`); }}
                        onClick={() => move(s.id, 'down')} disabled={busy || !canMoveInstance(selected, s.id, 'down')} label={`Sposta sotto ${s.title || 'modulo'}`} icon={<ArrowDown size={18} />} />
                      <IconButton ref={element => { if (element) editButtons.current.set(s.id, element); else editButtons.current.delete(s.id); }}
                        onClick={() => startEditing(s)} disabled={busy} label={`Modifica ${s.title || 'modulo'}`} icon={<Pencil size={18} />} />
                      <IconButton onClick={() => duplicate(s.id)} disabled={busy} label={`Duplica ${s.title || 'modulo'}`} icon={<Copy size={18} />} />
                      <IconButton variant="danger" onClick={() => removeInstance(s.id)} disabled={busy} label={`Rimuovi ${s.title || 'modulo'}`} icon={<Trash2 size={18} />} />
                    </div>
                  </>
                )}
              </li>
            ))}
          </ol>
        )}
      </Card>

      <Card title="Modelli salvati" headingLevel={3}
        description={templates.length ? 'Tocca un modello per aggiungerlo o toglierlo. I modelli si gestiscono in Impostazioni.' : undefined}>
        {templates.length === 0 ? <p className="quote-muted">Nessun modello per questo tipo di preventivo. Puoi crearne in Impostazioni › Moduli.</p> : (
          <ul className="quote-template-list">
            {templates.map(t => {
              const copies = templateInstances(selected, t.id).length;
              const isSelected = copies > 0;
              return (
                <li key={t.id}>
                  <button type="button" className="quote-template" onClick={() => toggleTemplate(t)} disabled={busy} aria-pressed={isSelected}>
                    <span className="quote-template__check" aria-hidden="true">{isSelected && <Check size={16} strokeWidth={3} />}</span>
                    <span className="quote-template__title">{t.title}</span>{' '}
                    <span className="quote-template__state">{copies > 1 ? `${copies} copie` : isSelected ? 'Selezionato' : 'Seleziona'}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <ConfirmationModal isOpen={pendingRemove !== null} title={`Rimuovere “${pendingRemove?.title || 'Senza titolo'}”?`}
        message="Le modifiche a questo modulo verranno rimosse dal preventivo. Il modello salvato resta invariato."
        confirmLabel="Rimuovi modulo" isDanger onCancel={() => setPendingRemove(null)}
        onConfirm={() => {
          // Confirm exactly the displayed instance, never toggle a template
          // after the dialog's async pause (a double click must not re-add it).
          if (pendingRemove && editorRef.current.items.some(item => item.id === pendingRemove.id))
            removeInstance(pendingRemove.id);
          setPendingRemove(null);
        }} />
    </div>
  );
});

QuoteWizardStep1.displayName = 'QuoteWizardStep1';

export default QuoteWizardStep1;
