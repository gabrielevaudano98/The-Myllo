import React, { useEffect, useState } from 'react';
import { BackLink } from '../components/BackLink';
import { Button, InlineStatus } from '../../components/ui';
import { ModulesSettingsSection } from '../components/ModulesSettingsSection';
import { ConfirmationModal } from '../components/ConfirmationModal';
import { CompanySettings } from '../../types';
import { saveFeedback, type SaveOutcome, type SettingsCommand } from '../domain/settingsSave';
import { useRole } from '../hooks/useRole';
import '../styles/settings.css';

interface Props {
  settings: CompanySettings;
  onSaveSettings: (c: SettingsCommand) => Promise<SaveOutcome>;
  onBack: () => void;
}

export const ModulesSettings: React.FC<Props> = ({ settings, onSaveSettings, onBack }) => {
  const [localModules, setLocalModules] = useState(settings.savedModules || []);
  const [savedModules, setSavedModules] = useState(settings.savedModules || []);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);
  const hasChanges = JSON.stringify(localModules) !== JSON.stringify(savedModules);
  const { role } = useRole();
  const readOnly = role !== null && role !== 'owner'; // a Collaboratore uses the modules, the Titolare changes them (#55)
  const locked = saving || editing;
  useEffect(() => {
    if (!hasChanges && !editing && !saving) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasChanges, editing, saving]);
  const handleSave = async () => {
    if (locked || !hasChanges) return;
    setSaving(true);
    setFeedback(null);
    try {
      const outcome = await onSaveSettings({ type: 'replace-modules', modules: localModules });
      if (outcome.kind === 'saved') setSavedModules(localModules);
      const next = saveFeedback(outcome);
      setFeedback(next.tone === 'error' ? { ...next, message: `${next.message} Le modifiche sono ancora qui: puoi riprovare.` } : next);
    } finally { setSaving(false); }
  };
  return <div className="settings-page module-page">
    <BackLink label="Impostazioni" disabled={saving} onClick={() => {
      if (!hasChanges && !editing) onBack();
      else setConfirmLeave(true);
    }} />
    <h1>Testi pronti</h1>
    <ModulesSettingsSection savedModules={localModules} onChange={modules => { setFeedback(null); setLocalModules(modules); }} onEditingChange={setEditing} disabled={saving || readOnly}/>
    {readOnly ? <InlineStatus tone="info">Puoi usare questi testi nei preventivi. Li cambia solo il Titolare dell’impresa.</InlineStatus> : <div className="settings-save">
      <div className="settings-save__status">
        {feedback?.tone === 'error' ? <InlineStatus tone="danger" title="Non salvato">{feedback.message}</InlineStatus>
          : editing ? <InlineStatus tone="warning" quiet>Conferma o annulla il testo prima di salvare.</InlineStatus>
          : hasChanges ? <InlineStatus tone="warning" quiet>Modifiche non salvate</InlineStatus>
          : feedback?.tone === 'success' ? <InlineStatus tone="success" quiet>{feedback.message}</InlineStatus> : null}
      </div>
      <div className="module-actions">
        <Button variant="ghost" disabled={!hasChanges || locked} onClick={() => setLocalModules(savedModules)}>Annulla modifiche</Button>
        <Button loading={saving} disabled={!hasChanges || locked} onClick={() => void handleSave()}>{saving ? 'Salvataggio…' : 'Salva modifiche'}</Button>
      </div>
    </div>}
    <ConfirmationModal isOpen={confirmLeave} title="Uscire senza salvare?"
      message="Le modifiche ai testi non salvate andranno perse." confirmLabel="Esci senza salvare" isDanger
      onCancel={() => setConfirmLeave(false)} onConfirm={() => { setConfirmLeave(false); onBack(); }} />
  </div>;
};
export default ModulesSettings;
