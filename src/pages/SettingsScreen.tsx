import type { SaveOutcome, SettingsCommand } from '../domain/settingsSave';
import React from 'react';
import { CompanySettings } from '../../types';
import { SettingsPage } from '../../components/SettingsPage';

interface SettingsScreenProps {
  theme: 'light' | 'dark';
  setTheme: (t: 'light' | 'dark') => void;
  onBack: () => void;
  settings: CompanySettings;
  onSaveSettings: (c: SettingsCommand) => Promise<SaveOutcome>;
  onOpenModules: () => void;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({ theme, setTheme, onBack, settings, onSaveSettings, onOpenModules }) => {
  return (
    <div className="max-w-7xl mx-auto">
      <SettingsPage theme={theme} setTheme={setTheme} onBack={onBack} settings={settings} onSaveSettings={onSaveSettings} onOpenModules={onOpenModules} />
    </div>
  );
};