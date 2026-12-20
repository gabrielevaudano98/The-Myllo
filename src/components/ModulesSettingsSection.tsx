import React, { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Edit, Plus, Trash2 } from 'lucide-react';
import { CustomModule, QuoteType } from '../../types';
import { RichTextEditor } from './RichTextEditor';
import { ConfirmationModal } from './ConfirmationModal';
import { Button, Card, EmptyState, IconButton, TextField } from '../../components/ui';
import { ALL_QUOTE_TYPES, isDestinationSelected, moduleDestinationLabel, moduleQuoteTypes, toggleModuleDestination } from '../domain/modules';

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
  [QuoteType.GENERICA, 'Generico'],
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
    <Card title={`${savedModules.length} ${savedModules.length === 1 ? 'modello' : 'modelli'}`}
      actions={<Button ref={newButtonRef} onClick={() => open()} disabled={locked} iconStart={<Plus size={18} aria-hidden/>}>Nuovo modulo</Button>}>
      {!savedModules.length && <EmptyState title="Nessun modulo ancora" description="Crea un modello di descrizione da riutilizzare nei preventivi." headingLevel={3}/>}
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
    {draft && <Card aria-label="Editor modulo" title={newModule ? 'Nuovo modulo' : 'Modifica modulo'}>
      <div className="settings-stack">
        <TextField label="Titolo" autoFocus value={draft.title || ''} onChange={event => setDraft({ ...draft, title: event.target.value })}/>
        <div className="settings-stack">
          <h3 className="settings-subtitle">Tipologie di preventivo</h3>
          <p className="settings-muted" id="module-types-help">Scegli “Tutti i tipi” oppure una o più tipologie: il modulo compare solo nei preventivi indicati. I moduli già inseriti nei preventivi non cambiano.</p>
          <div className="module-types" role="group" aria-label="Tipologie" aria-describedby="module-types-help">
            {destinations.map(([choice, label]) => <button key={choice} type="button" aria-pressed={isDestinationSelected(draft.appliesTo, choice)} onClick={() => {
              setDraft({ ...draft, appliesTo: toggleModuleDestination(draft.appliesTo, choice) });
            }}>{label}</button>)}
          </div>
        </div>
        <RichTextEditor key={draft.id} label="Contenuto del modulo" content={draft.content} onChange={content => setDraft(previous => previous ? { ...previous, content } : previous)}/>
        <div className="module-actions">
          <Button variant="outline" onClick={close}>Annulla</Button>
          <Button disabled={!draft.title?.trim()} onClick={confirm}>Conferma modulo</Button>
        </div>
      </div>
    </Card>}
    <ConfirmationModal isOpen={pendingRemove !== null} title={`Eliminare il modello “${pendingRemove?.title || 'Senza titolo'}”?`}
      message="Il modello verrà rimosso dall’elenco quando salvi le modifiche. I preventivi che lo usano non cambieranno."
      confirmLabel="Elimina modello" isDanger onCancel={() => setPendingRemove(null)} onConfirm={confirmRemove} />
  </div>;
};

export default ModulesSettingsSection;
