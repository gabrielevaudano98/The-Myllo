import React, { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Edit, Plus, Trash2 } from 'lucide-react';
import { CustomModule, QuoteType } from '../../types';
import { countImages, TEMPLATE_IMAGES_MAX, TEXT_IMAGES_MAX } from '../domain/richText';
import { RichTextEditor } from './RichTextEditor';
import { ConfirmationModal } from './ConfirmationModal';
import { Button, Card, EmptyState, IconButton, SegmentedControl, TextField } from '../../components/ui';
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
  function close() {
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
    <Card title={`${savedModules.length} ${savedModules.length === 1 ? 'testo' : 'testi'}`}
      actions={<Button ref={newButtonRef} onClick={() => open()} disabled={locked} iconStart={<Plus size={18} aria-hidden/>}>Nuovo testo</Button>}>
      {!savedModules.length && <EmptyState title="Nessun testo ancora" description="Scrivi una volta una descrizione o una clausola e inseriscila nei preventivi." headingLevel={3}/>}
      <div className="module-list">
        {savedModules.map((module, index) => <div key={module.id} className="module-row">
          <div className="min-w-0">
            <h3>{module.title || 'Senza titolo'}</h3>
            <p className="settings-muted">{moduleDestinationLabel(module)}</p>
          </div>
          <div className="module-actions">
            <IconButton variant="ghost" icon={<ArrowUp size={18}/>} label={`Sposta su ${module.title}`} disabled={locked || index === 0} onClick={() => move(index, -1)}/>
            <IconButton variant="ghost" icon={<ArrowDown size={18}/>} label={`Sposta giù ${module.title}`} disabled={locked || index === savedModules.length - 1} onClick={() => move(index, 1)}/>
            <IconButton ref={element => { if (element) editButtons.current.set(module.id, element); else editButtons.current.delete(module.id); }} variant="outline" icon={<Edit size={18}/>} label={`Modifica ${module.title}`} disabled={locked} onClick={() => open(module)}/>
            <IconButton variant="danger" icon={<Trash2 size={18}/>} label={`Elimina ${module.title}`} disabled={locked} onClick={() => { if (!locked) setPendingRemove(module); }}/>
          </div>
        </div>)}
      </div>
    </Card>
    {draft && <Card aria-label="Editor del testo" title={newModule ? 'Nuovo testo' : 'Modifica testo'}>
      <div className="settings-stack">
        <TextField label="Titolo" autoFocus value={draft.title || ''} onChange={event => setDraft({ ...draft, title: event.target.value })}/>
        <div className="settings-stack">
          <h3 className="settings-subtitle">Dove usarlo</h3>
          <p className="settings-muted" id="module-types-help">Il testo compare solo nei tipi di preventivo che scegli. Quelli già inseriti non cambiano.</p>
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
          <Button disabled={!draft.title?.trim()} onClick={confirm}>Conferma testo</Button>
        </div>
      </div>
    </Card>}
    <ConfirmationModal isOpen={pendingRemove !== null} title={`Eliminare il testo “${pendingRemove?.title || 'Senza titolo'}”?`}
      message="Sparisce dall’elenco quando salvi le modifiche. I preventivi che lo usano non cambiano."
      confirmLabel="Elimina testo" isDanger onCancel={() => setPendingRemove(null)} onConfirm={confirmRemove} />
  </div>;
};

export default ModulesSettingsSection;
