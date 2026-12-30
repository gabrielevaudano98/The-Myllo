import React, { useEffect, useRef, useState } from 'react';
import { BackLink } from '../components/BackLink';
import { Button, InlineStatus } from '../../components/ui';
import { ModulesSettingsSection } from '../components/ModulesSettingsSection';
import { ConfirmationModal } from '../components/ConfirmationModal';
import { CompanySettings, type CustomModule } from '../../types';
import type { SaveOutcome, SettingsCommand } from '../domain/settingsSave';
import { useRole } from '../hooks/useRole';
import '../styles/settings.css';

interface Props {
  settings: CompanySettings;
  onSaveSettings: (c: SettingsCommand) => Promise<SaveOutcome>;
  onBack: () => void;
  backLabel?: string;
}

/** «Testi pronti»: every change (text, order, deletion) is saved as it is made. */
export const ModulesSettings: React.FC<Props> = ({ settings, onSaveSettings, onBack, backLabel = 'Impostazioni' }) => {
  const [modules, setModules] = useState(settings.savedModules || []);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [failure, setFailure] = useState('');
  const wanted = useRef(modules);
  const running = useRef(false);
  const { role } = useRole();
  const readOnly = role !== null && role !== 'owner'; // a Collaboratore uses the modules, the Titolare changes them (#55)
  const unsaved = editing || saving || !!failure;
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);

  /** One write at a time, always ending with the latest list. */
  const persist = async () => {
    if (running.current) return;
    running.current = true;
    setSaving(true);
    setFailure('');
    try {
      let written: CustomModule[] | null = null;
      while (written !== wanted.current) {
        const next: CustomModule[] = wanted.current;
        const outcome: SaveOutcome = await onSaveSettings({ type: 'replace-modules', modules: next });
        if (outcome.kind === 'failed') { setFailure(outcome.message); break; }
        written = next;
      }
    } catch { setFailure('Salvataggio non riuscito. Le modifiche sono ancora qui.'); }
    finally { running.current = false; setSaving(false); }
  };
  const change = (next: CustomModule[]) => { wanted.current = next; setModules(next); void persist(); };

  return <div className="settings-page module-page">
    <div className="settings-head">
      <BackLink label={backLabel} onClick={() => { if (unsaved) setConfirmLeave(true); else onBack(); }} />
      <h1>Testi pronti</h1>
      <p className="settings-intro">Descrizioni e clausole che scrivi una volta e riusi nei preventivi. Quelli già fatti non cambiano.</p>
    </div>
    {readOnly && <InlineStatus tone="info">Puoi usare questi testi nei preventivi. Li cambia solo il Titolare dell’impresa.</InlineStatus>}
    {failure && <InlineStatus tone="danger" title="Non salvato" action={<Button variant="outline" loading={saving} onClick={() => void persist()}>Riprova</Button>}>{failure}</InlineStatus>}
    <ModulesSettingsSection savedModules={modules} onChange={change} onEditingChange={setEditing} disabled={readOnly}/>
    <ConfirmationModal isOpen={confirmLeave} title="Uscire senza salvare?"
      message="Le modifiche ai testi non salvate andranno perse." confirmLabel="Esci senza salvare" isDanger
      onCancel={() => setConfirmLeave(false)} onConfirm={() => { setConfirmLeave(false); onBack(); }} />
  </div>;
};
export default ModulesSettings;
