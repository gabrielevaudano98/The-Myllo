import { forwardRef, type ReactNode, useEffect, useMemo, useImperativeHandle, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import toast from 'react-hot-toast';
import { Trash2, Check, X, Plus, Copy, ArrowUp, ArrowDown, ArrowDownToLine, ArrowUpToLine } from 'lucide-react';
import { Button, IconButton, InlineStatus, Menu, SegmentedControl, TextField } from '../../components/ui';
import type { ClientInfo, CompanySettings, CustomModule, Quote, QuoteModuleInstance } from '../../types';
import { useRole } from '../hooks/useRole';
import { canMoveInstance, duplicateInstance, moveInstance, placeBefore, placeInstance, placeOf, planTemplateToggle, removeInstance as withoutInstance, templateInstances, toggleTemplate as toggledTemplate, type ModulePlace, type MoveDirection } from '../domain/modules';
import { canConfirmDraft, initialModuleEditor, isDraftDirty, itemsWithDraft, moduleEditorReducer, type ModuleDraft, type ModuleEditorAction, type ModuleEditorState } from '../domain/moduleEditor';
import { countImages, htmlToText, TEXT_IMAGES_MAX } from '../domain/richText';
import { RichTextEditor } from './RichTextEditor';
import { DocumentPaper, type DocumentPart } from './DocumentPaper';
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
  client: ClientInfo;
  settings: CompanySettings;
  templates: CustomModule[];
  /** Module left open when the session ended (#4); read on mount. */
  resumeDraft?: ModuleDraft;
  onEditingChange: (status: ModuleEditingStatus) => void;
  onChange: (updates: { customModules?: Quote['customModules'] }) => void;
  /** A part of the page that is changed elsewhere in the quote. */
  onPart: (part: Exclude<DocumentPart, 'notes'>) => void;
  /** The notes for the customer: they are printed after the last text. */
  notes: ReactNode;
}

const UNDO_ID = 'quote-text-undo';
const UNDO_MS = 8000;
const PlaceControl = SegmentedControl<ModulePlace>;
const PLACES: { id: ModulePlace; title: string; hint: string }[] = [
  { id: 'start', title: 'Prima dei costi', hint: 'Il cliente li legge prima dei lavori e dei prezzi.' },
  { id: 'end', title: 'Alla fine', hint: 'Il cliente li legge dopo il totale, prima di firmare.' },
];
const TOO_MANY_IMAGES = `Un preventivo può avere al massimo ${TEXT_IMAGES_MAX} immagini nei testi: togline una prima di aggiungere questo testo.`;
const createModuleId = () => globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2, 11);

const QuoteWizardStep1 = forwardRef<QuoteWizardStep1Handle, Props>(({ quote, client, settings, templates, resumeDraft, onChange, onEditingChange, onPart, notes }, ref) => {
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

  const usedImages = countImages(quote.notesHtml, ...selected.map(item => item.content));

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
    if (plan.kind === 'add' && usedImages + countImages(tmpl.content) > TEXT_IMAGES_MAX) { setNotice(TOO_MANY_IMAGES); return; }
    setNotice('');
    // The text appears above this list: the row just touched stays under the finger.
    const top = button.getBoundingClientRect().top;
    flushSync(() => { dispatch({ type: 'setItems', items: toggledTemplate(items, tmpl, createModuleId()) }); });
    window.scrollBy(0, button.getBoundingClientRect().top - top);
  };

  const addCustomInstance = (to: ModulePlace = 'start') => { setNotice(''); dispatch({ type: 'startNew', id: createModuleId(), place: to }); };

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
    if (usedImages + countImages(editorRef.current.items.find(item => item.id === id)?.content) > TEXT_IMAGES_MAX) { setNotice(TOO_MANY_IMAGES); return; }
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
    const list = next.items.filter(item => placeOf(item) === placeOf(next.items.find(other => other.id === id)!));
    setMoveAnnouncement(`Spostato in posizione ${list.findIndex(item => item.id === id) + 1} di ${list.length}`);
    // Moving the row in the page drops the focus: back to its menu, ready to move it again.
    requestAnimationFrame(() => rows.current.get(id)?.querySelector<HTMLElement>('.ui-menu > button')?.focus());
  };

  /** From one list to the other: the focus follows the text. */
  const place = (id: string, to: ModulePlace) => {
    setNotice('');
    dispatch({ type: 'setItems', items: placeInstance(editorRef.current.items, id, to) });
    setMoveAnnouncement(to === 'end' ? 'Spostato alla fine del PDF' : 'Spostato prima dei costi');
    requestAnimationFrame(() => rows.current.get(id)?.querySelector<HTMLElement>('.ui-menu > button')?.focus());
  };

  /** Dropped on the page: in front of another text, or at the end of one of the two lists. */
  const drop = (id: string, to: ModulePlace, before: string | null) => {
    const items = editorRef.current.items;
    const next = placeBefore(items, id, to, before);
    if (next === items) return;
    setNotice('');
    dispatch({ type: 'setItems', items: next });
    setMoveAnnouncement(to === 'end' ? 'Spostato alla fine del PDF' : 'Spostato prima dei costi');
  };

  // Opened from the page or from the list: the field to write in comes into view.
  const editorBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!draft) return;
    const box = editorBox.current;
    if (!box || box.contains(document.activeElement)) return;
    box.focus({ preventScroll: true });
    const top = box.getBoundingClientRect().top;
    if (top < 0 || top > window.innerHeight / 2) box.scrollIntoView({ block: 'start' });
  }, [editingInstanceId]);
  const shownItems = useMemo(() => itemsWithDraft(editor), [editor]);
  const shownQuote = useMemo(() => ({ ...quote, customModules: shownItems }), [quote, shownItems]);
  const openPart = (part: DocumentPart) => {
    if (part !== 'notes') { onPart(part); return; }
    const field = document.getElementById('quote-notes');
    field?.scrollIntoView({ block: 'center' });
    field?.focus({ preventScroll: true });
  };

  const cancelEditing = () => { dispatch({ type: 'cancel' }); };
  const startEditing = (m: QuoteModuleInstance) => { setNotice(''); dispatch({ type: 'startEdit', id: m.id }); };
  const saveEditedInstance = () => { dispatch({ type: 'confirm' }); };
  const editingTitle = draft?.title ?? '';
  const editingContent = draft?.content || '<p><br></p>';
  const setEditingTitle = (value: string) => { dispatch({ type: 'title', value }); };
  const setEditingContent = (value: string) => { dispatch({ type: 'content', value }); };

  const plainText = (html: string) => htmlToText(html).replace(/\s+/g, ' ');
  const newButton = (
    <Button ref={newButtonRef} variant="outline" onClick={() => addCustomInstance()}
      iconStart={<Plus size={18} aria-hidden />}>Scrivi un testo nuovo</Button>
  );
  const moduleEditor = (heading: string, isNew: boolean) => (
    <div ref={editorBox} tabIndex={-1} className="quote-module-editor" role="group" aria-label={heading}>
      <div className="quote-module-editor__head">
        <p className="quote-module-editor__title">{heading}</p>
        {!isNew && <IconButton label="Chiudi modifica" icon={<X size={18} />} onClick={cancelEditing} />}
      </div>
      <TextField label="Titolo del testo" autoFocus={isNew} value={editingTitle} maxLength={120}
        onChange={event => setEditingTitle(event.target.value)} placeholder="Ad esempio «Garanzia»" />
      <RichTextEditor label="Testo" content={editingContent} onChange={setEditingContent} minHeight="160px"
        maxImages={TEXT_IMAGES_MAX - usedImages + countImages(selected.find(item => item.id === draft?.instanceId)?.content)} />
      <PlaceControl label="Dove va nel PDF" value={draft?.place ?? 'start'} onChange={value => { dispatch({ type: 'place', value }); }}
        options={PLACES.map(({ id, title }) => ({ value: id, label: title }))} />
      <div className="quote-module-editor__actions">
        <Button variant="ghost" onClick={cancelEditing}>Annulla</Button>
        <Button variant="secondary" onClick={saveEditedInstance} disabled={!editingTitle.trim()} iconStart={<Check size={18} aria-hidden />}>Conferma testo</Button>
      </div>
    </div>
  );

  return (
    <div className="quote-modules doc-editor" data-editing={draft ? '' : undefined}>
      <DocumentPaper quote={shownQuote} client={client} settings={settings} items={shownItems} editing={editingInstanceId} onPart={openPart}
        onEdit={id => { const item = editorRef.current.items.find(entry => entry.id === id); if (item) startEditing(item); }} onMove={drop} onAdd={addCustomInstance} />
      <div className="doc-side">
      <section className="doc-panel ui-card" aria-label="Testi del documento">
        <p aria-live="polite" className="sr-only">{moveAnnouncement}</p>
        {draft ? moduleEditor(draft.isNew ? 'Testo nuovo, solo per questo preventivo' : 'Modifica testo', draft.isNew) : <>
          <div className="doc-panel__head">
            <h3>Testi del documento</h3>
            <p className="quote-muted">Tocca un testo sul foglio per cambiarlo, trascinalo per spostarlo. Qui sono nello stesso ordine.</p>
          </div>
          {notice && <InlineStatus tone="info">{notice}</InlineStatus>}
          <div className="quote-modules__new">{newButton}</div>
          <div className="quote-texts__lists">
            {PLACES.map(zone => {
              const texts = selected.filter(item => placeOf(item) === zone.id);
              return <section key={zone.id} className="quote-texts__zone" aria-labelledby={`quote-texts-${zone.id}`}>
                <h4 id={`quote-texts-${zone.id}`}>{zone.title}</h4>
                <p className="quote-muted">{zone.hint}</p>
                {texts.length === 0 ? <p className="quote-texts__empty">Nessun testo qui</p> : <ol className="quote-module-list">
                  {texts.map((s, idx) => (
                    <li key={s.id} className="quote-module" ref={element => { if (element) rows.current.set(s.id, element); else rows.current.delete(s.id); }}>
                          <button type="button" className="quote-module__open" onClick={() => startEditing(s)}
                            ref={element => { if (element) editButtons.current.set(s.id, element); else editButtons.current.delete(s.id); }}>
                            <span className="quote-module__index" aria-hidden="true">{idx + 1}</span>
                            <span className="quote-module__text">
                              <span className="sr-only">Modifica </span><span className="quote-module__title">{s.title || 'Senza titolo'}</span>
                              {s.edited && s.templateId && <span className="quote-module__flag">Modificato in questo preventivo</span>}
                              {plainText(s.content) && <span className="quote-module__preview">{plainText(s.content)}</span>}
                            </span>
                          </button>
                          <Menu label={`Altre azioni per ${s.title || 'testo'}`} items={[
                            { id: 'place', label: zone.id === 'end' ? 'Metti prima dei costi' : 'Metti alla fine', icon: zone.id === 'end' ? <ArrowUpToLine size={18} /> : <ArrowDownToLine size={18} />, onSelect: () => place(s.id, zone.id === 'end' ? 'start' : 'end') },
                            { id: 'up', label: 'Sposta sopra', icon: <ArrowUp size={18} />, disabled: !canMoveInstance(selected, s.id, 'up'), onSelect: () => move(s.id, 'up') },
                            { id: 'down', label: 'Sposta sotto', icon: <ArrowDown size={18} />, disabled: !canMoveInstance(selected, s.id, 'down'), onSelect: () => move(s.id, 'down') },
                            { id: 'duplicate', label: 'Duplica', icon: <Copy size={18} />, onSelect: () => duplicate(s.id) },
                            { id: 'remove', label: 'Rimuovi', icon: <Trash2 size={18} />, tone: 'danger', separated: true, onSelect: () => removeWithUndo(s) },
                          ]} />
                    </li>
                  ))}
                </ol>}
                {zone.id === 'start' && <p className="doc-panel__costs">Lavori, prezzi e totale</p>}
              </section>;
            })}
          </div>
        {templates.length > 0 && <p className="quote-template-title">Aggiungi un testo pronto</p>}
        {templates.length === 0 ? <p className="quote-muted">Non hai testi salvati per questo tipo di lavoro. {role === 'member' ? 'Li prepara il Titolare in Impostazioni.' : 'Puoi crearli in Impostazioni, alla voce «Testi pronti».'}</p> : (
          <ul className="quote-template-list">
            {templates.map(t => {
              const copies = templateInstances(selected, t.id).length;
              const isSelected = copies > 0;
              return (
                <li key={t.id}>
                  <button type="button" className="quote-template" onClick={event => toggleTemplate(t, event.currentTarget)} aria-pressed={isSelected}>
                    <span className="quote-template__check" aria-hidden="true">{isSelected && <Check size={16} strokeWidth={3} />}</span>
                    <span className="quote-template__title">{t.title}</span>{' '}
                    <span className={isSelected ? 'quote-template__state' : 'sr-only'}>{copies > 1 ? `${copies} copie` : isSelected ? 'Nel preventivo' : 'Aggiungi'}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        </>}
      </section>
      {!draft && notes}
      </div>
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
