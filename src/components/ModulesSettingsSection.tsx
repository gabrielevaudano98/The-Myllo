import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronRight, Plus, Trash2 } from 'lucide-react';
import { CustomModule, QuoteType } from '../../types';
import { countImages, TEMPLATE_IMAGES_MAX, TEXT_IMAGES_MAX } from '../domain/richText';
import { RichTextEditor } from './RichTextEditor';
import { ConfirmationModal } from './ConfirmationModal';
import { Button, Card, EmptyState, Menu, SegmentedControl, TextField } from '../../components/ui';
import { ALL_QUOTE_TYPES, isDestinationSelected, moduleDestinationLabel, moduleQuoteTypes, placeOf, toggleModuleDestination, withPlace, type ModulePlace } from '../domain/modules';

const PlaceControl = SegmentedControl<ModulePlace>;

interface Props {
  savedModules: CustomModule[];
  onChange: (modules: CustomModule[]) => void;
  onEditingChange?: (editing: boolean) => void;
  disabled?: boolean;
}

const destinations = [
  [ALL_QUOTE_TYPES, 'Tutti i tipi'],
  [QuoteType.INTERNI, 'Interni'],
  [QuoteType.ESTERNI, 'Esterni'],
  [QuoteType.GENERICA, 'Altri lavori'],
] as const;

export const ModulesSettingsSection: React.FC<Props> = ({ savedModules, onChange, onEditingChange, disabled }) => {
  const [draft, setDraft] = useState<CustomModule | null>(null);
  const [newModule, setNewModule] = useState(false);
  const [pendingRemove, setPendingRemove] = useState<CustomModule | null>(null);
  const newButtonRef = useRef<HTMLButtonElement>(null);
  const editButtons = useRef(new Map<string, HTMLButtonElement>());
  const locked = Boolean(disabled || draft);
  function open(module?: CustomModule) {
    if (locked) return;
    setNewModule(!module);
    setDraft(module ? { ...module, appliesTo: moduleQuoteTypes(module) } : {
      id: crypto.randomUUID(), title: '', content: '', appliesTo: [],
    });
    onEditingChange?.(true);
  }
  /** Text to focus when the list is back: the one just closed, or the button that opened the editor. */
  const closed = useRef<string | null>(null);
  useEffect(() => {
    if (draft || closed.current === null) return;
    (editButtons.current.get(closed.current) ?? newButtonRef.current)?.focus();
    closed.current = null;
  }, [draft]);
  function close() {
    closed.current = draft?.id ?? '';
    setDraft(null);
    onEditingChange?.(false);
  }
  function confirm() {
    if (!draft?.title?.trim()) return;
    const updated = { ...draft, title: draft.title.trim() };
    onChange(newModule ? [updated, ...savedModules] : savedModules.map(m => m.id === updated.id ? updated : m));
    close();
  }
  function move(index: number, direction: -1 | 1) {
    const next = index + direction;
    if (locked || next < 0 || next >= savedModules.length) return;
    const rows = [...savedModules];
    [rows[index], rows[next]] = [rows[next], rows[index]];
    onChange(rows);
  }
  function confirmRemove() {
    const target = pendingRemove;
    setPendingRemove(null);
    if (!target || locked) return;
    const index = savedModules.findIndex(module => module.id === target.id);
    if (index < 0) return;
    const neighbor = savedModules[index + 1] ?? savedModules[index - 1];
    onChange(savedModules.filter(module => module.id !== target.id));
    // The trigger was deleted; restore focus to the next surviving row or
    // the creation button, not to an arbitrary part of the page.
    requestAnimationFrame(() => (neighbor ? editButtons.current.get(neighbor.id) : newButtonRef.current)?.focus());
  }
  return <div className="settings-stack">
    {!draft && <Card padding="none" className="module-card">
      <div className="module-card__head">
        <h2 className="ui-card__title">{savedModules.length === 1 ? '1 testo' : `${savedModules.length} testi`}</h2>
        {!disabled && <Button ref={newButtonRef} onClick={() => open()} iconStart={<Plus size={18} aria-hidden/>}>Nuovo testo</Button>}
      </div>
      {!savedModules.length && <EmptyState title="Nessun testo ancora" description="Scrivi una volta una descrizione o una clausola e inseriscila nei preventivi." headingLevel={3}/>}
      <ul className="module-list">
        {savedModules.map((module, index) => {
          const name = module.title || 'Senza titolo';
          const text = <span className="module-row__text">
            <span className="module-row__title">{name}</span>
            <span className="settings-muted">{moduleDestinationLabel(module)}</span>
          </span>;
          return <li key={module.id} className="module-row">
            {disabled ? <div className="module-row__open">{text}</div> : <>
              <button type="button" ref={element => { if (element) editButtons.current.set(module.id, element); else editButtons.current.delete(module.id); }}
                className="module-row__open" onClick={() => open(module)}><span className="sr-only">Modifica </span>{text}<ChevronRight size={18} aria-hidden="true"/></button>
              <Menu label={`Altre azioni per ${name}`} items={[
                { id: 'up', label: 'Sposta sopra', icon: <ArrowUp size={18}/>, disabled: index === 0, onSelect: () => move(index, -1) },
                { id: 'down', label: 'Sposta sotto', icon: <ArrowDown size={18}/>, disabled: index === savedModules.length - 1, onSelect: () => move(index, 1) },
                { id: 'remove', label: 'Elimina', icon: <Trash2 size={18}/>, tone: 'danger', separated: true, onSelect: () => setPendingRemove(module) },
              ]}/>
            </>}
          </li>;
        })}
      </ul>
    </Card>}
    {draft && <Card aria-label="Editor del testo" title={newModule ? 'Nuovo testo' : 'Modifica testo'}>
      <div className="settings-stack">
        <TextField label="Titolo" autoFocus value={draft.title || ''} onChange={event => setDraft({ ...draft, title: event.target.value })}/>
        <div className="settings-stack">
          <h3 className="settings-subtitle">Dove usarlo</h3>
          <p className="settings-muted" id="module-types-help">Il testo compare solo nei tipi di preventivo che scegli.</p>
          <div className="module-types" role="group" aria-label="Tipologie" aria-describedby="module-types-help">
            {destinations.map(([choice, label]) => <button key={choice} type="button" aria-pressed={isDestinationSelected(draft.appliesTo, choice)} onClick={() => {
              setDraft({ ...draft, appliesTo: toggleModuleDestination(draft.appliesTo, choice) });
            }}>{label}</button>)}
          </div>
        </div>
        <RichTextEditor key={draft.id} label="Contenuto del testo" content={draft.content}
          maxImages={Math.min(TEXT_IMAGES_MAX, TEMPLATE_IMAGES_MAX - countImages(...savedModules.filter(module => module.id !== draft.id).map(module => module.content)))}
          onChange={content => setDraft(previous => previous ? { ...previous, content } : previous)}/>
        <PlaceControl label="Dove va nel PDF" value={placeOf(draft)} onChange={place => setDraft(withPlace(draft, place))}
          options={[{ value: 'start', label: 'Prima dei costi' }, { value: 'end', label: 'Alla fine' }]} />
        <div className="module-actions">
          <Button variant="outline" onClick={close}>Annulla</Button>
          <Button disabled={!draft.title?.trim()} onClick={confirm}>Salva testo</Button>
        </div>
      </div>
    </Card>}
    <ConfirmationModal isOpen={pendingRemove !== null} title={`Eliminare il testo “${pendingRemove?.title || 'Senza titolo'}”?`}
      message="I preventivi che lo usano non cambiano."
      confirmLabel="Elimina testo" isDanger onCancel={() => setPendingRemove(null)} onConfirm={confirmRemove} />
  </div>;
};

export default ModulesSettingsSection;
