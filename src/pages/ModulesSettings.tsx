import React, { useEffect, useState } from 'react';
import { ArrowLeft, Check } from 'lucide-react';
import { Button } from '../../components/Button';
import { ModulesSettingsSection } from '../../components/ModulesSettingsSection';
import { CompanySettings } from '../../types';
import { saveFeedback, type SaveOutcome, type SettingsCommand } from '../domain/settingsSave';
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
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);
  const hasChanges = JSON.stringify(localModules) !== JSON.stringify(savedModules);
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
    <button className="settings-back" type="button" disabled={saving} onClick={() => {
      if ((!hasChanges && !editing) || window.confirm('Uscire senza salvare le modifiche ai moduli?')) onBack();
    }}><ArrowLeft size={18} aria-hidden/> Impostazioni</button>
    <h1>Moduli riutilizzabili</h1>
    <ModulesSettingsSection savedModules={localModules} onChange={modules => { setFeedback(null); setLocalModules(modules); }} onEditingChange={setEditing} disabled={saving}/>
    <div className="settings-save">
      {feedback?.tone === 'error' && <div role="alert">{feedback.message}</div>}
      <div role="status">{editing ? 'Conferma o annulla il modulo prima di salvare.' : hasChanges ? 'Modifiche da salvare' : feedback?.tone === 'success' ? feedback.message : ''}</div>
      <div className="module-actions">
        <Button variant="outline" disabled={!hasChanges || locked} onClick={() => setLocalModules(savedModules)}>Annulla modifiche</Button>
        <Button disabled={!hasChanges || locked} onClick={() => void handleSave()}><Check size={18} aria-hidden/>{saving ? 'Salvataggio…' : 'Salva modifiche'}</Button>
      </div>
    </div>
  </div>;
};
export default ModulesSettings;
