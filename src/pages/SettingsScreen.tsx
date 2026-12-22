import type { SaveOutcome, SettingsCommand } from '../domain/settingsSave';
import React from 'react';
import type { ThemePreference } from "../utils/theme";
import { CompanySettings } from '../../types';
import { SettingsPage } from '../components/SettingsPage';

interface SettingsScreenProps {
  theme: ThemePreference;
  setTheme: (t: ThemePreference) => void;
  onBack: () => void;
  /** Back destination name; null hides the link (Settings reached from the navigation). */
  backLabel?: string | null;
  settings: CompanySettings;
  onSaveSettings: (c: SettingsCommand) => Promise<SaveOutcome>;
  onOpenModules: () => void;
  onOpenTrash?: () => void;
  onOpenCatalog?: () => void;
  onOpenYourData?: () => void;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({ theme, setTheme, onBack, backLabel, settings, onSaveSettings, onOpenModules, onOpenTrash, onOpenCatalog, onOpenYourData }) => {
  return (
    <div className="mx-auto">
      <SettingsPage theme={theme} setTheme={setTheme} onBack={onBack} backLabel={backLabel} settings={settings} onSaveSettings={onSaveSettings} onOpenModules={onOpenModules} onOpenTrash={onOpenTrash} onOpenCatalog={onOpenCatalog} onOpenYourData={onOpenYourData} />
    </div>
  );
};