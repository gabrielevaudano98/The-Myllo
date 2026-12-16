import React, { useState, useCallback } from 'react';
import { ArrowLeft, CheckCircle2, X } from 'lucide-react';
import { Button } from '../../components/Button';
import { ModulesSettingsSection } from '../../components/ModulesSettingsSection';
import { CompanySettings } from '../../types';

interface Props {
  settings: CompanySettings;
  onSaveSettings: (s: CompanySettings) => void;
  onBack: () => void;
}

export const ModulesSettings: React.FC<Props> = ({ settings, onSaveSettings, onBack }) => {
  const [localModules, setLocalModules] = useState(settings.savedModules || []);
  const [hasChanges, setHasChanges] = useState(false);

  const handleChange = useCallback((mods: CompanySettings['savedModules']) => {
    setLocalModules(mods || []);
    setHasChanges(true);
  }, []);

  const handleSave = async () => {
    const updated: CompanySettings = { ...settings, savedModules: localModules };
    await onSaveSettings(updated);
    setHasChanges(false);
  };

  const handleCancel = () => {
    setLocalModules(settings.savedModules || []);
    setHasChanges(false);
  };

  return (
    <div className="max-w-5xl mx-auto animate-slide-in space-y-6 pb-20">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-4">
          <button
            onClick={onBack}
            aria-label="Indietro"
            className="flex items-center gap-3 px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-sm hover:shadow-md transition-shadow text-slate-700 dark:text-slate-200"
          >
            <ArrowLeft size={18} />
            <span className="hidden sm:inline font-semibold">Indietro</span>
          </button>

          <div>
            <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Gestione Moduli</h2>
            <p className="text-slate-500 dark:text-slate-400 text-sm mt-1">Moduli riutilizzabili</p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {/* Icon-only Cancel */}
          <Button
            variant="secondary"
            onClick={handleCancel}
            className="w-10 h-10 p-0 flex items-center justify-center rounded-xl"
            aria-label="Annulla modifiche"
            title="Annulla"
          >
            <X size={16} />
          </Button>

          {/* Icon-only Save */}
          <Button
            onClick={handleSave}
            className={`w-10 h-10 p-0 flex items-center justify-center rounded-xl ${!hasChanges ? 'opacity-60 cursor-not-allowed' : ''}`}
            disabled={!hasChanges}
            aria-label="Salva modifiche"
            title="Salva"
          >
            <CheckCircle2 size={16} />
          </Button>
        </div>
      </div>

      {/* Removed the "Moduli Salvati" header block as requested */}

      {/* Preserve ModulesSettingsSection as the real module-management container */}
      <ModulesSettingsSection savedModules={localModules} onChange={handleChange} />
    </div>
  );
};

export default ModulesSettings;