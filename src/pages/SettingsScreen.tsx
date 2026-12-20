import type { SaveOutcome, SettingsCommand } from '../domain/settingsSave';
import React from 'react';
import type { ThemePreference } from "../utils/theme";
import { CompanySettings } from '../../types';
import { SettingsPage } from '../../components/SettingsPage';

interface SettingsScreenProps {
  theme: ThemePreference;
  setTheme: (t: ThemePreference) => void;
  onBack: () => void;
  settings: CompanySettings;
  onSaveSettings: (c: SettingsCommand) => Promise<SaveOutcome>;
  onOpenModules: () => void;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({ theme, setTheme, onBack, settings, onSaveSettings, onOpenModules }) => {
  return (
    <div className="mx-auto">
      <SettingsPage theme={theme} setTheme={setTheme} onBack={onBack} settings={settings} onSaveSettings={onSaveSettings} onOpenModules={onOpenModules} />
    </div>
  );
};