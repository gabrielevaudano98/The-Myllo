import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import toast from 'react-hot-toast';
import { Trash2, Check, X, Plus, Copy, ArrowUp, ArrowDown } from 'lucide-react';
import { Button, Card, IconButton, InlineStatus, Menu, TextField } from '../../components/ui';
import { QuoteModuleInstance, CustomModule, Quote } from '../../types';
import { useRole } from '../hooks/useRole';
import { canMoveInstance, duplicateInstance, moveInstance, planTemplateToggle, removeInstance as withoutInstance, templateInstances, toggleTemplate as toggledTemplate, type MoveDirection } from '../domain/modules';
import { canConfirmDraft, initialModuleEditor, isDraftDirty, moduleEditorReducer, type ModuleDraft, type ModuleEditorAction, type ModuleEditorState } from '../domain/moduleEditor';
import { RichTextEditor } from './RichTextEditor';
import { ConfirmationModal } from './ConfirmationModal';
import { showUndoToast } from './UndoToast';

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

const UNDO_ID = 'quote-text-undo';
const UNDO_MS = 8000;
const createModuleId = () => globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2, 11);

const QuoteWizardStep1 = forwardRef<QuoteWizardStep1Handle, Props>(({ quote, templates, resumeDraft, onChange, onEditingChange }, ref) => {
  const { role } = useRole();
  const [editor, setEditor] = useState<ModuleEditorState>(() => {
    const initial = initialModuleEditor(quote.customModules || []);
    return resumeDraft ? moduleEditorReducer(initial, { type: 'resume', draft: resumeDraft }) : initial;
  });
  const editorRef = useRef(editor);
  const [notice, setNotice] = useState('');
  const [pendingRemove, setPendingRemove] = useState<QuoteModuleInstance | null>(null);
  const newButtonRef = useRef<HTMLButtonElement>(null);
  const editButtons = useRef(new Map<string, HTMLButtonElement>());
  const rows = useRef(new Map<string, HTMLLIElement>());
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

  const toggleTemplate = (tmpl: CustomModule, button: HTMLElement) => {
    // «Annulla» would add a second copy of a text put back by hand.
    toast.dismiss(UNDO_ID);
    const items = editorRef.current.items;
    const plan = planTemplateToggle(items, tmpl.id);
    if (plan.kind === 'ambiguous') {
      setNotice(`“${tmpl.title || 'Senza titolo'}” è presente ${plan.count} volte: togli dall’elenco la copia che non ti serve.`);
      return;
    }
    if (plan.kind === 'remove' && plan.instance.edited) {
      setPendingRemove(plan.instance);
      return;
    }
    setNotice('');
    // The text appears above this list: the row just touched stays under the finger.
    const top = button.getBoundingClientRect().top;
    flushSync(() => { dispatch({ type: 'setItems', items: toggledTemplate(items, tmpl, createModuleId()) }); });
    window.scrollBy(0, button.getBoundingClientRect().top - top);
  };

  const addCustomInstance = () => { setNotice(''); dispatch({ type: 'startNew', id: createModuleId() }); };

  const removeInstance = (id: string) => {
    setNotice('');
    dispatch({ type: 'setItems', items: withoutInstance(editorRef.current.items, id) });
  };

  /** From the menu of a text: no question, «Annulla» puts it back where it was. */
  const removeWithUndo = (instance: QuoteModuleInstance) => {
    const index = editorRef.current.items.findIndex(item => item.id === instance.id);
    if (index < 0) return;
    removeInstance(instance.id);
    const next = editorRef.current.items[index] ?? editorRef.current.items[index - 1];
    requestAnimationFrame(() => { if (next) editButtons.current.get(next.id)?.focus(); else newButtonRef.current?.focus(); });
    showUndoToast(UNDO_ID, `Testo «${instance.title || 'Senza titolo'}» rimosso`, () => {
      const items = editorRef.current.items;
      if (items.some(item => item.id === instance.id)) return;
      dispatch({ type: 'setItems', items: [...items.slice(0, index), instance, ...items.slice(index)] });
    }, UNDO_MS);
  };
  // «Annulla» works on the open list: it goes away with it, and while a text is being written.
  useEffect(() => () => toast.dismiss(UNDO_ID), [quote.id]);
  useEffect(() => { if (draft) toast.dismiss(UNDO_ID); }, [draft !== null]);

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
    // Moving the row in the page drops the focus: back to its menu, ready to move it again.
    requestAnimationFrame(() => rows.current.get(id)?.querySelector<HTMLElement>('.ui-menu > button')?.focus());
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
      iconStart={<Plus size={18} aria-hidden />}>Scrivi un testo nuovo</Button>
  );
  const moduleEditor = (heading: string, isNew: boolean) => (
    <div className="quote-module-editor">
      <div className="quote-module-editor__head">
        <p className="quote-module-editor__title">{heading}</p>
        {!isNew && <IconButton label="Chiudi modifica" icon={<X size={18} />} onClick={cancelEditing} />}
      </div>
      <TextField label="Titolo del testo" autoFocus={isNew} value={editingTitle} maxLength={120}
        onChange={event => setEditingTitle(event.target.value)} placeholder="Ad esempio «Garanzia»" />
      <RichTextEditor label="Testo" content={editingContent} onChange={setEditingContent} minHeight="160px" />
      <div className="quote-module-editor__actions">
        <Button variant="ghost" onClick={cancelEditing}>Annulla</Button>
        <Button variant="secondary" onClick={saveEditedInstance} disabled={!editingTitle.trim()} iconStart={<Check size={18} aria-hidden />}>Conferma testo</Button>
      </div>
    </div>
  );

  return (
    <div className="quote-modules">
      <Card title="Testi pronti" headingLevel={3}
        description="Garanzia, pagamenti, tempi: compaiono nel PDF dopo i lavori, in quest’ordine.">
        {notice && <InlineStatus tone="info" className="quote-modules__notice">{notice}</InlineStatus>}
        <p aria-live="polite" className="sr-only">{moveAnnouncement}</p>
        {draft?.isNew && moduleEditor('Testo nuovo, solo per questo preventivo', true)}
        {selected.length > 0 && (
          <ol className="quote-module-list">
            {selected.map((s, idx) => (
              <li key={s.id} className="quote-module" ref={element => { if (element) rows.current.set(s.id, element); else rows.current.delete(s.id); }} data-editing={editingInstanceId === s.id || undefined}>
                {editingInstanceId === s.id ? moduleEditor('Modifica testo', false) : (
                  <>
                    <button type="button" className="quote-module__open" disabled={busy} onClick={() => startEditing(s)}
                      ref={element => { if (element) editButtons.current.set(s.id, element); else editButtons.current.delete(s.id); }}>
                      <span className="quote-module__index" aria-hidden="true">{idx + 1}</span>
                      <span className="quote-module__text">
                        <span className="quote-module__title"><span className="sr-only">Modifica </span>{s.title || 'Senza titolo'}</span>
                        {s.edited && s.templateId && <span className="quote-module__flag">Modificato in questo preventivo</span>}
                        {plainText(s.content) && <span className="quote-module__preview">{plainText(s.content)}</span>}
                      </span>
                    </button>
                    <Menu label={`Altre azioni per ${s.title || 'testo'}`} items={[
                      { id: 'up', label: 'Sposta sopra', icon: <ArrowUp size={18} />, disabled: busy || !canMoveInstance(selected, s.id, 'up'), onSelect: () => move(s.id, 'up') },
                      { id: 'down', label: 'Sposta sotto', icon: <ArrowDown size={18} />, disabled: busy || !canMoveInstance(selected, s.id, 'down'), onSelect: () => move(s.id, 'down') },
                      { id: 'duplicate', label: 'Duplica', icon: <Copy size={18} />, disabled: busy, onSelect: () => duplicate(s.id) },
                      { id: 'remove', label: 'Rimuovi', icon: <Trash2 size={18} />, tone: 'danger', separated: true, disabled: busy, onSelect: () => removeWithUndo(s) },
                    ]} />
                  </>
                )}
              </li>
            ))}
          </ol>
        )}
        {templates.length > 0 && selected.length > 0 && <p className="quote-template-title">I tuoi testi</p>}
        {templates.length === 0 ? <p className="quote-muted">Non hai testi salvati per questo tipo di lavoro. {role === 'member' ? 'Li prepara il Titolare in Impostazioni.' : 'Puoi crearli in Impostazioni, alla voce «Testi pronti».'}</p> : (
          <ul className="quote-template-list">
            {templates.map(t => {
              const copies = templateInstances(selected, t.id).length;
              const isSelected = copies > 0;
              return (
                <li key={t.id}>
                  <button type="button" className="quote-template" onClick={event => toggleTemplate(t, event.currentTarget)} disabled={busy} aria-pressed={isSelected}>
                    <span className="quote-template__check" aria-hidden="true">{isSelected && <Check size={16} strokeWidth={3} />}</span>
                    <span className="quote-template__title">{t.title}</span>{' '}
                    <span className={isSelected ? 'quote-template__state' : 'sr-only'}>{copies > 1 ? `${copies} copie` : isSelected ? 'Nel preventivo' : 'Aggiungi'}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <div className="quote-modules__new">{newButton}</div>
      </Card>
      <ConfirmationModal isOpen={pendingRemove !== null} title={`Rimuovere “${pendingRemove?.title || 'Senza titolo'}”?`}
        message="Hai modificato questo testo: le modifiche si perdono. Quello salvato in Impostazioni non cambia."
        confirmLabel="Rimuovi testo" isDanger onCancel={() => setPendingRemove(null)}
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
